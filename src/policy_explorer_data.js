// Pure helpers for the How-it-works policy explorer: Hugging Face Hub queries, paging and model cleanup.

const HUB_MODELS_API = 'https://huggingface.co/api/models';
const MODEL_ID = /^[\w.-]+\/[\w.-]+$/;

export const PAGE_SIZE = 9;
export const CATEGORIES = [
  { id: 'reinforcement-learning', label: 'Reinforcement learning' },
  { id: 'robotics', label: 'Robotics' },
];
export const SORTS = [
  { id: 'downloads', label: 'Most downloaded', param: 'downloads' },
  { id: 'likes', label: 'Most liked', param: 'likes' },
  { id: 'updated', label: 'Recently updated', param: 'lastModified' },
];
export const TOPICS = ['humanoid', 'locomotion', 'manipulation', 'quadruped'];
export const DEFAULT_PREFS = { query: 'humanoid', category: 'reinforcement-learning', sort: 'downloads' };

/** The Hub search URL for a set of explorer preferences; unknown categories or sorts fall back to the defaults. */
export function build_search_url(prefs) {
  const category = CATEGORIES.find(item => item.id === prefs?.category) ?? CATEGORIES[0];
  const sort = SORTS.find(item => item.id === prefs?.sort) ?? SORTS[0];
  const query = typeof prefs?.query === 'string' ? prefs.query.trim() : '';
  const params = new URLSearchParams();
  if (query) params.set('search', query);
  params.set('filter', category.id);
  params.set('sort', sort.param);
  params.set('direction', '-1');
  params.set('limit', String(PAGE_SIZE));
  params.set('full', 'true');
  return `${HUB_MODELS_API}?${params}`;
}

function is_hub_models_url(url) {
  return typeof url === 'string' && (url === HUB_MODELS_API || url.startsWith(`${HUB_MODELS_API}?`));
}

/** The rel="next" URL from a Hub Link header, only when it points back at the Hub models API. */
export function parse_next_link(header) {
  if (typeof header !== 'string') return null;
  for (const part of header.split(',')) {
    const match = part.match(/<([^>]*)>\s*;\s*rel="next"/);
    if (match && is_hub_models_url(match[1])) return match[1];
  }
  return null;
}

/** Keeps the fields the explorer shows from a Hub model list, dropping entries with unsafe ids. */
export function normalize_models(results) {
  if (!Array.isArray(results)) throw new Error('Invalid Hugging Face model list');
  return results.filter(model => typeof model?.id === 'string' && MODEL_ID.test(model.id)).map(model => {
    const [owner, name] = model.id.split('/');
    return {
      id: model.id,
      owner,
      name,
      author: typeof model.author === 'string' && model.author ? model.author : owner,
      last_modified: typeof model.lastModified === 'string' ? model.lastModified : null,
      downloads: Number.isFinite(model.downloads) ? model.downloads : 0,
      likes: Number.isFinite(model.likes) ? model.likes : 0,
      library: typeof model.library_name === 'string' && model.library_name ? model.library_name : null,
      file_count: Array.isArray(model.siblings) ? model.siblings.length : null,
    };
  });
}

export const STORAGE_KEY = 'centoria.policy-explorer.v1';

/** window.localStorage, or null when the browser blocks site data (reading it then throws SecurityError). */
function default_storage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
export const CACHE_TTL_MS = 3600000;
export const MAX_CACHE_ENTRIES = 20;

function read_store(storage) {
  try {
    const value = JSON.parse(storage.getItem(STORAGE_KEY));
    if (!value || typeof value !== 'object') return { prefs: {}, responses: {} };
    return {
      prefs: value.prefs && typeof value.prefs === 'object' ? value.prefs : {},
      responses: value.responses && typeof value.responses === 'object' ? value.responses : {},
    };
  } catch {
    return { prefs: {}, responses: {} };
  }
}

function write_store(storage, store) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Private mode or a full quota: the explorer still works, it just forgets.
  }
}

/** The saved explorer preferences, with any missing or invalid field replaced by its default. */
export function load_prefs(storage = default_storage()) {
  const { prefs } = read_store(storage);
  return {
    query: typeof prefs.query === 'string' ? prefs.query : DEFAULT_PREFS.query,
    category: CATEGORIES.some(item => item.id === prefs.category) ? prefs.category : DEFAULT_PREFS.category,
    sort: SORTS.some(item => item.id === prefs.sort) ? prefs.sort : DEFAULT_PREFS.sort,
  };
}

export function save_prefs(prefs, storage = default_storage()) {
  const store = read_store(storage);
  write_store(storage, { ...store, prefs: { query: prefs.query, category: prefs.category, sort: prefs.sort } });
}

function is_cached_model(model) {
  return typeof model?.id === 'string' && MODEL_ID.test(model.id) && model.id === `${model.owner}/${model.name}`
    && typeof model.author === 'string' && Number.isFinite(model.downloads) && Number.isFinite(model.likes)
    && (model.last_modified === null || typeof model.last_modified === 'string')
    && (model.library === null || typeof model.library === 'string')
    && (model.file_count === null || Number.isFinite(model.file_count));
}

/** A cached Hub page for a URL, marked fresh for one hour; stale pages are still returned for offline use. */
export function read_cache(url, { storage = default_storage(), now = Date.now() } = {}) {
  const entry = read_store(storage).responses[url];
  if (!entry || !Number.isFinite(entry.saved_at) || !Array.isArray(entry.models)) return null;
  return {
    models: entry.models.filter(is_cached_model),
    next: is_hub_models_url(entry.next) ? entry.next : null,
    saved_at: entry.saved_at,
    fresh: now - entry.saved_at < CACHE_TTL_MS,
  };
}

export function write_cache(url, { models, next }, { storage = default_storage(), now = Date.now() } = {}) {
  const store = read_store(storage);
  const responses = { ...store.responses, [url]: { saved_at: now, models, next } };
  const newest = Object.entries(responses)
    .sort(([, a], [, b]) => (b?.saved_at ?? 0) - (a?.saved_at ?? 0))
    .slice(0, MAX_CACHE_ENTRIES);
  write_store(storage, { ...store, responses: Object.fromEntries(newest) });
}

const REQUEST_TIMEOUT_MS = 10000;

/**
 * One page of Hub models: a fresh cached copy, else the network, else (when the request fails) a stale cached copy.
 * An abort of the caller's own signal always rejects so superseded searches never render.
 */
export async function load_policy_page(url, { fetch_impl = globalThis.fetch, storage = default_storage(),
  now = Date.now(), signal } = {}) {
  const cached = read_cache(url, { storage, now });
  if (cached?.fresh) return { models: cached.models, next: cached.next, source: 'cache', saved_at: cached.saved_at };
  try {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const response = await fetch_impl(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!response?.ok) throw new Error(`Hugging Face: ${response?.status}`);
    const models = normalize_models(await response.json());
    const next = parse_next_link(response.headers.get('link'));
    write_cache(url, { models, next }, { storage, now });
    return { models, next, source: 'network', saved_at: now };
  } catch (error) {
    if (signal?.aborted || !cached) throw error;
    return { models: cached.models, next: cached.next, source: 'stale', saved_at: cached.saved_at };
  }
}
