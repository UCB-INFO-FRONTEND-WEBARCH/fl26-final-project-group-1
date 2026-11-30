import React, { useEffect, useRef, useState } from 'react';
import { Icon } from './icons.jsx';
import {
  CATEGORIES, SORTS, TOPICS, build_search_url, load_policy_page, load_prefs, save_prefs,
} from './policy_explorer_data.js';

const HUB = 'https://huggingface.co';
const SEARCH_DELAY_MS = 400;
const POLICY_DATE = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
const SAVED_TIME = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });
const COUNT = new Intl.NumberFormat('en', { notation: 'compact' });

function is_abort(error) {
  return error?.name === 'AbortError';
}

function ModelCard({ model }) {
  const href = `${HUB}/${encodeURIComponent(model.owner)}/${encodeURIComponent(model.name)}`;
  const updated = Date.parse(model.last_modified);
  return <li>
    <a href={href} target="_blank" rel="noreferrer">{model.name} <Icon name="external" size={12} /></a>
    <p>{model.author}</p>
    {Number.isFinite(updated) && <p>Updated <time dateTime={model.last_modified}>{POLICY_DATE.format(updated)}</time></p>}
    <p className="ex-policy-meta">
      <span aria-label={`${model.downloads} downloads`}>↓ {COUNT.format(model.downloads)}</span>
      <span aria-label={`${model.likes} likes`}>♥ {COUNT.format(model.likes)}</span>
      {model.library && <span className="ex-policy-library">{model.library}</span>}
    </p>
    {model.file_count !== null && <a className="ex-policy-files" href={`${href}/tree/main`} target="_blank" rel="noreferrer">
      Browse files ({model.file_count})
    </a>}
  </li>;
}

/** Search, filter, sort and page through public Hugging Face models; preferences and results persist in localStorage. */
export function HubPolicyBrowser() {
  const [prefs, set_prefs] = useState(load_prefs);
  const [draft_query, set_draft_query] = useState(prefs.query);
  const [attempt, set_attempt] = useState(0);
  const [page, set_page] = useState({ status: 'loading', models: [], next: null, source: null, saved_at: null });
  const [loading_more, set_loading_more] = useState(false);
  const active_url = useRef(null);
  const more_controller = useRef(null);

  useEffect(() => { save_prefs(prefs); }, [prefs]);

  useEffect(() => {
    if (draft_query === prefs.query) return undefined;
    const timer = setTimeout(() => set_prefs(previous => ({ ...previous, query: draft_query })), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft_query, prefs.query]);

  useEffect(() => {
    const url = build_search_url(prefs);
    const controller = new AbortController();
    active_url.current = url;
    more_controller.current?.abort();
    set_loading_more(false);
    set_page(previous => ({ ...previous, status: 'loading' }));
    load_policy_page(url, { signal: controller.signal }).then(result => {
      if (active_url.current === url) set_page({ status: 'ready', ...result });
    }, error => {
      if (!is_abort(error) && active_url.current === url) {
        set_page({ status: 'error', models: [], next: null, source: null, saved_at: null });
      }
    });
    return () => controller.abort();
  }, [prefs, attempt]);

  function update(changes) {
    set_prefs(previous => ({ ...previous, ...changes }));
  }

  function choose_topic(topic) {
    set_draft_query(topic);
    update({ query: topic });
  }

  async function load_more() {
    const url = active_url.current;
    const controller = new AbortController();
    more_controller.current = controller;
    set_loading_more(true);
    try {
      const result = await load_policy_page(page.next, { signal: controller.signal });
      if (active_url.current !== url) return;
      set_page(previous => ({ ...previous, models: [...previous.models, ...result.models], next: result.next,
        more_failed: false }));
    } catch (error) {
      if (!is_abort(error) && active_url.current === url) set_page(previous => ({ ...previous, more_failed: true }));
    } finally {
      if (active_url.current === url) set_loading_more(false);
    }
  }

  const query = prefs.query.trim();
  let status = null;
  if (page.status === 'error') status = 'The policy explorer could not reach Hugging Face.';
  else if (page.status === 'loading') status = 'Loading policies from Hugging Face…';
  else if (page.status === 'ready' && page.models.length === 0) status = 'No matching policies found.';
  else if (page.source === 'stale') status = `You're offline. Showing results saved ${SAVED_TIME.format(page.saved_at)}.`;
  else if (page.status === 'ready' && !query) status = 'Showing every model in this category.';

  return <div className="ex-hub-browser">
    <div className="ex-hub-controls">
      <label className="ex-hub-search">
        <span>Search models</span>
        <input type="search" value={draft_query} placeholder="humanoid" onChange={event => set_draft_query(event.target.value)} />
      </label>
      <fieldset className="ex-hub-category">
        <legend>Category</legend>
        {CATEGORIES.map(category => <label key={category.id}>
          <input type="radio" name="ex-hub-category" value={category.id} checked={prefs.category === category.id}
            onChange={() => update({ category: category.id })} /> {category.label}
        </label>)}
      </fieldset>
      <label className="ex-hub-sort">
        <span>Sort by</span>
        <select value={prefs.sort} onChange={event => update({ sort: event.target.value })}>
          {SORTS.map(sort => <option key={sort.id} value={sort.id}>{sort.label}</option>)}
        </select>
      </label>
    </div>
    <div className="ex-hub-topics" role="group" aria-label="Quick topics">
      {TOPICS.map(topic => <button key={topic} type="button" aria-pressed={draft_query.trim() === topic}
        onClick={() => choose_topic(topic)}>{topic}</button>)}
    </div>
    <p role="status" aria-live="polite" className="ex-policy-status">{status}</p>
    {page.status === 'error' ? <div className="ex-policy-status">
      <button className="secondary-button" type="button" onClick={() => set_attempt(previous => previous + 1)}>Retry</button>
    </div> : page.models.length > 0 && <ul className={`ex-policy-grid${page.status === 'loading' ? ' is-loading' : ''}`}>
      {page.models.map(model => <ModelCard key={model.id} model={model} />)}
    </ul>}
    {page.status === 'ready' && page.next && <div className="ex-hub-more">
      {page.more_failed && <p role="status" className="ex-policy-status">Couldn't load more. Try again.</p>}
      <button className="secondary-button" type="button" onClick={load_more} disabled={loading_more}>
        {loading_more ? 'Loading…' : 'Load more'}
      </button>
    </div>}
  </div>;
}
