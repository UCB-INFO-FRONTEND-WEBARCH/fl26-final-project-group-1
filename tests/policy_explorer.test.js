import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PREFS, STORAGE_KEY, build_search_url, parse_next_link, normalize_models,
  load_prefs, save_prefs, read_cache, write_cache, load_policy_page,
} from '../src/policy_explorer_data.js';

function memory_storage() {
  const items = new Map();
  return {
    getItem: key => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => { items.set(key, String(value)); },
    removeItem: key => { items.delete(key); },
  };
}

function fake_response(body, link = null) {
  return { ok: true, status: 200, headers: new Headers(link ? { link } : {}), json: async () => body };
}

function throwing_storage() {
  const fail = () => { throw new Error('storage disabled'); };
  return { getItem: fail, setItem: fail, removeItem: fail };
}

test('builds the default Hub query', () => {
  const url = new URL(build_search_url(DEFAULT_PREFS));
  assert.equal(url.origin + url.pathname, 'https://huggingface.co/api/models');
  assert.equal(url.searchParams.get('search'), 'humanoid');
  assert.equal(url.searchParams.get('filter'), 'reinforcement-learning');
  assert.equal(url.searchParams.get('sort'), 'downloads');
  assert.equal(url.searchParams.get('direction'), '-1');
  assert.equal(url.searchParams.get('limit'), '9');
  assert.equal(url.searchParams.get('full'), 'true');
});

test('maps sort ids and trims or omits the search', () => {
  const url = new URL(build_search_url({ query: '  ', category: 'robotics', sort: 'updated' }));
  assert.equal(url.searchParams.has('search'), false);
  assert.equal(url.searchParams.get('filter'), 'robotics');
  assert.equal(url.searchParams.get('sort'), 'lastModified');
  assert.equal(new URL(build_search_url({ ...DEFAULT_PREFS, query: ' quadruped ' })).searchParams.get('search'), 'quadruped');
});

test('unknown category or sort falls back to defaults', () => {
  const url = new URL(build_search_url({ query: 'x', category: 'evil', sort: 'nope' }));
  assert.equal(url.searchParams.get('filter'), 'reinforcement-learning');
  assert.equal(url.searchParams.get('sort'), 'downloads');
});

test('reads only Hub next links', () => {
  const next = 'https://huggingface.co/api/models?limit=9&cursor=abc';
  assert.equal(parse_next_link(`<${next}>; rel="next"`), next);
  assert.equal(parse_next_link(null), null);
  assert.equal(parse_next_link('<https://evil.example/api/models>; rel="next"'), null);
  assert.equal(parse_next_link('<https://huggingface.co.evil.example/api/models>; rel="next"'), null);
  assert.equal(parse_next_link(`<${next}>; rel="prev"`), null);
});

test('normalises models and drops invalid ids', () => {
  const models = normalize_models([
    { id: 'sb3/sac-Humanoid-v3', author: 'sb3', lastModified: '2024-01-02T00:00:00Z', downloads: 103, likes: 2,
      library_name: 'stable-baselines3', siblings: [{}, {}] },
    { id: 'no-slash' }, { id: '../x/y' }, null,
  ]);
  assert.deepEqual(models, [{ id: 'sb3/sac-Humanoid-v3', owner: 'sb3', name: 'sac-Humanoid-v3', author: 'sb3',
    last_modified: '2024-01-02T00:00:00Z', downloads: 103, likes: 2, library: 'stable-baselines3', file_count: 2 }]);
  assert.deepEqual(normalize_models([{ id: 'a/b' }]), [{ id: 'a/b', owner: 'a', name: 'b', author: 'a',
    last_modified: null, downloads: 0, likes: 0, library: null, file_count: null }]);
  assert.throws(() => normalize_models({}));
});

test('prefs round-trip and reject bad data', () => {
  const s = memory_storage();
  assert.deepEqual(load_prefs(s), DEFAULT_PREFS);
  save_prefs({ query: 'quadruped', category: 'robotics', sort: 'likes' }, s);
  assert.deepEqual(load_prefs(s), { query: 'quadruped', category: 'robotics', sort: 'likes' });
  s.setItem(STORAGE_KEY, '{not json');
  assert.deepEqual(load_prefs(s), DEFAULT_PREFS);
  s.setItem(STORAGE_KEY, JSON.stringify({ prefs: { query: 5, category: 'evil', sort: 'likes' } }));
  assert.deepEqual(load_prefs(s), { ...DEFAULT_PREFS, sort: 'likes' });
  s.setItem(STORAGE_KEY, 'null');
  assert.deepEqual(load_prefs(s), DEFAULT_PREFS);
});

test('an empty saved search stays empty', () => {
  const s = memory_storage();
  save_prefs({ ...DEFAULT_PREFS, query: '' }, s);
  assert.equal(load_prefs(s).query, '');
});

test('cache is fresh for one hour, then stale but still returned', () => {
  const s = memory_storage();
  write_cache('u', { models: [], next: null }, { storage: s, now: 0 });
  assert.equal(read_cache('u', { storage: s, now: 3599999 }).fresh, true);
  assert.equal(read_cache('u', { storage: s, now: 3600001 }).fresh, false);
  assert.equal(read_cache('u', { storage: s, now: 3600001 }).saved_at, 0);
  assert.equal(read_cache('other', { storage: s, now: 0 }), null);
});

test('cache keeps the 20 newest entries', () => {
  const s = memory_storage();
  for (let i = 0; i < 21; i++) write_cache(`u${i}`, { models: [], next: null }, { storage: s, now: i });
  assert.equal(read_cache('u0', { storage: s, now: 21 }), null);
  assert.notEqual(read_cache('u1', { storage: s, now: 21 }), null);
  assert.notEqual(read_cache('u20', { storage: s, now: 21 }), null);
});

test('saving prefs keeps the cache and vice versa', () => {
  const s = memory_storage();
  write_cache('u', { models: [], next: null }, { storage: s, now: 0 });
  save_prefs({ ...DEFAULT_PREFS, sort: 'likes' }, s);
  assert.notEqual(read_cache('u', { storage: s, now: 0 }), null);
  write_cache('v', { models: [], next: null }, { storage: s, now: 0 });
  assert.equal(load_prefs(s).sort, 'likes');
});

test('malformed cache entries are ignored', () => {
  const s = memory_storage();
  s.setItem(STORAGE_KEY, JSON.stringify({ responses: { u: { saved_at: 'x', models: 'no' } } }));
  assert.equal(read_cache('u', { storage: s, now: 0 }), null);
});

test('throwing storage never throws', () => {
  const s = throwing_storage();
  assert.deepEqual(load_prefs(s), DEFAULT_PREFS);
  assert.doesNotThrow(() => save_prefs(DEFAULT_PREFS, s));
  assert.equal(read_cache('u', { storage: s, now: 0 }), null);
  assert.doesNotThrow(() => write_cache('u', { models: [], next: null }, { storage: s, now: 0 }));
  assert.deepEqual(load_prefs(undefined), DEFAULT_PREFS);
});

test('fresh cache skips the network', async () => {
  const s = memory_storage();
  write_cache('u', { models: [], next: null }, { storage: s, now: 0 });
  let calls = 0;
  const page = await load_policy_page('u', { storage: s, now: 10, fetch_impl: async () => { calls++; } });
  assert.equal(page.source, 'cache');
  assert.equal(page.saved_at, 0);
  assert.equal(calls, 0);
});

test('network result is normalised, cached and carries the next link', async () => {
  const s = memory_storage();
  const next = 'https://huggingface.co/api/models?cursor=c';
  const page = await load_policy_page('u', { storage: s, now: 5,
    fetch_impl: async () => fake_response([{ id: 'a/b' }, { id: 'bad' }], `<${next}>; rel="next"`) });
  assert.equal(page.source, 'network');
  assert.equal(page.next, next);
  assert.equal(page.saved_at, 5);
  assert.deepEqual(page.models.map(model => model.id), ['a/b']);
  assert.equal(read_cache('u', { storage: s, now: 6 }).next, next);
});

test('stale cache is refreshed from the network', async () => {
  const s = memory_storage();
  write_cache('u', { models: [], next: null }, { storage: s, now: 0 });
  const page = await load_policy_page('u', { storage: s, now: 7200000, fetch_impl: async () => fake_response([{ id: 'a/b' }]) });
  assert.equal(page.source, 'network');
  assert.equal(page.models.length, 1);
});

test('failed request falls back to stale cache, else throws', async () => {
  const s = memory_storage();
  write_cache('u', { models: [], next: null }, { storage: s, now: 0 });
  const failing = async () => ({ ok: false, status: 503 });
  assert.equal((await load_policy_page('u', { storage: s, now: 7200000, fetch_impl: failing })).source, 'stale');
  await assert.rejects(load_policy_page('x', { storage: s, now: 0, fetch_impl: failing }));
  const offline = async () => { throw new TypeError('Failed to fetch'); };
  assert.equal((await load_policy_page('u', { storage: s, now: 7200000, fetch_impl: offline })).source, 'stale');
});

test('caller abort rethrows even with stale cache', async () => {
  const s = memory_storage();
  write_cache('u', { models: [], next: null }, { storage: s, now: 0 });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(load_policy_page('u', { storage: s, now: 7200000, signal: controller.signal,
    fetch_impl: async (_url, { signal }) => { signal.throwIfAborted(); } }), { name: 'AbortError' });
});

test('works without storage', async () => {
  const page = await load_policy_page('u', { storage: throwing_storage(), now: 0, fetch_impl: async () => fake_response([{ id: 'a/b' }]) });
  assert.equal(page.source, 'network');
});

test('blocked localStorage (throwing getter) never throws', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true,
    get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } });
  try {
    assert.deepEqual(load_prefs(), DEFAULT_PREFS);
    assert.doesNotThrow(() => save_prefs(DEFAULT_PREFS));
    assert.equal(read_cache('u'), null);
    assert.doesNotThrow(() => write_cache('u', { models: [], next: null }));
    const page = await load_policy_page('u', { fetch_impl: async () => fake_response([{ id: 'a/b' }]) });
    assert.equal(page.source, 'network');
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});

test('cached models and next links are re-validated', () => {
  const s = memory_storage();
  const good = { id: 'a/b', owner: 'a', name: 'b', author: 'a', last_modified: null, downloads: 1, likes: 0,
    library: null, file_count: null };
  s.setItem(STORAGE_KEY, JSON.stringify({ responses: { u: { saved_at: 0, next: 'https://evil.example/x',
    models: [null, { id: 5 }, { id: '../x/y', owner: '..', name: 'y' }, { ...good, owner: 'z' }, good] } } }));
  const cached = read_cache('u', { storage: s, now: 0 });
  assert.deepEqual(cached.models, [good]);
  assert.equal(cached.next, null);
});
