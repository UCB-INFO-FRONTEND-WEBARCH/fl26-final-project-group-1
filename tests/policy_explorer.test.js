import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFS, build_search_url, parse_next_link, normalize_models } from '../src/policy_explorer_data.js';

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
