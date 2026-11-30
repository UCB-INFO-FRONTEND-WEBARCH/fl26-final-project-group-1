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

/** The rel="next" URL from a Hub Link header, only when it points back at the Hub models API. */
export function parse_next_link(header) {
  if (typeof header !== 'string') return null;
  for (const part of header.split(',')) {
    const match = part.match(/<([^>]*)>\s*;\s*rel="next"/);
    if (match && (match[1] === HUB_MODELS_API || match[1].startsWith(`${HUB_MODELS_API}?`))) return match[1];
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
