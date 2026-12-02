import React, { useEffect, useRef, useState } from 'react';
import { COURSE, FALL_PENALTY_S, announcement, format_time, objective } from './challenge.js';
import { SEATS } from './seat.js';
import { FLOOR_HEIGHT } from './building.js';
import { Icon } from './icons.jsx';

const FINISH_SEAT = SEATS.find(seat => seat.id === COURSE.finish_seat);
const STEPS = [...COURSE.checkpoints.map(checkpoint => checkpoint.label), `Sit on the ${FINISH_SEAT?.label ?? 'seat'}`];

/** Scene and minimap markers for the current run: the next checkpoint is active, later ones pending. */
export function challenge_markers(run) {
  if (!['arming', 'running'].includes(run.status)) return [];
  const next = run.status === 'running' ? run.next : 0;
  const markers = COURSE.checkpoints.slice(next).map((checkpoint, index) => ({
    position: checkpoint.position, floor: checkpoint.floor, number: next + index + 1,
    state: index === 0 && run.status === 'running' ? 'active' : 'pending',
  }));
  if (next >= COURSE.checkpoints.length && FINISH_SEAT) markers.push({ position: FINISH_SEAT.front, floor: FINISH_SEAT.floor,
    z: FINISH_SEAT.floor_z ?? FINISH_SEAT.floor * FLOOR_HEIGHT, number: STEPS.length, state: 'finish' });
  return markers;
}

/** Keep keyboard focus inside a modal panel and start it on its primary action. */
function useDialogFocus(ref, on_close) {
  useEffect(() => {
    const panel = ref.current;
    const previous = document.activeElement;
    if (document.pointerLockElement) document.exitPointerLock();
    panel?.querySelector('[data-autofocus]')?.focus({ preventScroll: true });
    const keys = event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); on_close(); return; }
      if (event.key !== 'Tab') return;
      const buttons = [...panel.querySelectorAll('button:not(:disabled)')];
      if (!buttons.length) return;
      if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons.at(-1).focus(); }
      else if (!event.shiftKey && document.activeElement === buttons.at(-1)) { event.preventDefault(); buttons[0].focus(); }
    };
    panel?.addEventListener('keydown', keys);
    return () => { panel?.removeEventListener('keydown', keys); previous?.focus?.({ preventScroll: true }); };
  }, []);
}

function History({ record }) {
  if (!record?.history?.length) return <p className="challenge-empty">No finished runs yet in this browser.</p>;
  return <ol className="challenge-history" aria-label="Recent runs">
    {record.history.slice(0, 5).map(entry => <li key={entry.finished_at} data-best={entry.finished_at === record.best?.finished_at}>
      <strong>{format_time(entry.score)}</strong>
      <span>{entry.falls ? `${entry.falls} fall${entry.falls > 1 ? 's' : ''}` : 'Clean'}</span>
      <time dateTime={entry.finished_at}>{new Date(entry.finished_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</time>
    </li>)}
  </ol>;
}

export function ChallengeIntro({ record, on_start, on_close, on_clear }) {
  const ref = useRef(null);
  const [confirm_clear, set_confirm_clear] = useState(false);
  useDialogFocus(ref, on_close);
  function clear() {
    if (!confirm_clear) { set_confirm_clear(true); return; }
    set_confirm_clear(false);
    on_clear();
    // The button disappears with the history, so keep focus inside the dialog.
    ref.current?.querySelector('[data-autofocus]')?.focus({ preventScroll: true });
  }
  return <div className="challenge-modal-backdrop" onClick={on_close}>
    <section ref={ref} className="challenge-modal" role="dialog" aria-modal="true" aria-labelledby="challenge-title"
      onClick={event => event.stopPropagation()}>
      <div className="challenge-eyebrow"><Icon name="flag" size={15} /> Challenge</div>
      <h2 id="challenge-title">{COURSE.name}</h2>
      <p>{COURSE.description}</p>
      <ol className="challenge-steps">{STEPS.map(step => <li key={step}>{step}</li>)}</ol>
      <p className="challenge-rules">The robot resets to the start. The timer uses simulation time, so it stops while paused.
        Each fall adds {FALL_PENALTY_S} s. Resetting or teleporting ends the run.</p>
      <div className="challenge-best">
        <span>Personal best</span>
        <strong>{record?.best ? format_time(record.best.score) : '—'}</strong>
      </div>
      <History record={record} />
      <div className="challenge-actions">
        {record?.history?.length > 0 && <button className="challenge-link" onClick={clear} onBlur={() => set_confirm_clear(false)}
          data-confirm={confirm_clear || undefined}>{confirm_clear ? 'Click again to delete all runs' : 'Clear history'}</button>}
        <button className="challenge-secondary" onClick={on_close}>Not now</button>
        <button className="challenge-primary" data-autofocus onClick={on_start}><Icon name="play" size={15} /> Start run</button>
      </div>
    </section>
  </div>;
}

export function ChallengeCard({ run, telemetry, best, on_restart, on_quit }) {
  const goal = objective(run);
  const step = run.status === 'running' ? run.next : 0;
  const target = goal?.kind === 'checkpoint' ? goal.checkpoint.position : goal?.kind === 'seat' ? FINISH_SEAT?.front : null;
  const away = target ? Math.hypot(telemetry.position[0] - target[0], telemetry.position[1] - target[1]) : null;
  return <section className="challenge-card" aria-label={`${COURSE.name} challenge`}>
    <div className="challenge-card-head">
      <span><Icon name="flag" size={13} /> {COURSE.name}</span>
      <output className="challenge-clock" aria-label="Elapsed time">{format_time(run.status === 'running' ? run.elapsed : 0)}</output>
    </div>
    <div className="challenge-progress" aria-hidden="true">
      {STEPS.map((label, index) => <i key={label} data-state={index < step ? 'done' : index === step ? 'current' : 'todo'} />)}
    </div>
    <p className="challenge-sr-only" role="status" aria-live="polite">{announcement(run)}</p>
    <p className="challenge-objective" aria-hidden="true">
      {run.status === 'arming' ? 'Resetting to the start…'
        : <><b>{Math.min(step + 1, STEPS.length)}/{STEPS.length}</b> {goal?.kind === 'seat' ? STEPS.at(-1) : goal?.label}
          {away !== null && <span>{away.toFixed(1)} m</span>}</>}
    </p>
    <div className="challenge-card-foot">
      <span>{run.falls ? `+${run.falls * FALL_PENALTY_S} s · ${run.falls} fall${run.falls > 1 ? 's' : ''}` : `Best ${best ? format_time(best.score) : '—'}`}</span>
      <button onClick={on_restart} aria-label="Restart challenge"><Icon name="reset" size={13} /></button>
      <button onClick={on_quit} aria-label="Quit challenge"><Icon name="close" size={13} /></button>
    </div>
  </section>;
}

export function ChallengeResults({ outcome, on_again, on_close }) {
  const ref = useRef(null);
  useDialogFocus(ref, on_close);
  const { result, record, personal_best, previous_best } = outcome;
  const delta = previous_best ? result.score - previous_best.score : null;
  return <div className="challenge-modal-backdrop" onClick={on_close}>
    <section ref={ref} className="challenge-modal challenge-results" role="dialog" aria-modal="true"
      aria-labelledby="challenge-result-title" onClick={event => event.stopPropagation()}>
      <div className="challenge-eyebrow"><Icon name="flag" size={15} /> {COURSE.name} complete</div>
      <h2 id="challenge-result-title" className="challenge-score">{format_time(result.score)}</h2>
      <p className={`challenge-verdict ${personal_best ? 'is-best' : ''}`}>
        {personal_best ? (previous_best ? `New personal best, ${format_time(-delta)} faster` : 'First finish: personal best set')
          : `${format_time(delta)} behind your best of ${format_time(previous_best.score)}`}
      </p>
      <dl className="challenge-stats">
        <div><dt>Time</dt><dd>{format_time(result.elapsed)}</dd></div>
        <div><dt>Falls</dt><dd>{result.falls} <small>+{result.falls * FALL_PENALTY_S} s</small></dd></div>
        <div><dt>Distance</dt><dd>{result.distance.toFixed(1)} <small>m</small></dd></div>
      </dl>
      <ol className="challenge-splits" aria-label="Checkpoint splits">
        {COURSE.checkpoints.map((checkpoint, index) => <li key={checkpoint.id}>
          <span>{checkpoint.label}</span><strong>{format_time(result.splits[index])}</strong></li>)}
        <li><span>{STEPS.at(-1)}</span><strong>{format_time(result.elapsed)}</strong></li>
      </ol>
      <History record={record} />
      <div className="challenge-actions">
        <button className="challenge-secondary" onClick={on_close}>Keep exploring</button>
        <button className="challenge-primary" data-autofocus onClick={on_again}><Icon name="reset" size={15} /> Run again</button>
      </div>
    </section>
  </div>;
}
