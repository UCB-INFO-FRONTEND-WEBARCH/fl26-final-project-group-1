// Timed challenge: visit checkpoints in order, then sit in the finish seat.
// The run is a pure state machine driven by worker telemetry, so the UI, tests and storage share one definition.
import { IS_HEPHAESTUS, WORLD_ID } from './world.js';

export const FALL_PENALTY_S = 5;
export const CHECKPOINT_RADIUS = 0.75; // m, horizontal distance from the checkpoint centre
export const HISTORY_LIMIT = 10;
export const STORAGE_KEY = 'centoria.challenge.v1';

// Checkpoints sit on open, plannable floor (tests/challenge.test.js checks every leg with the route planner).
export const COURSE = IS_HEPHAESTUS ? {
  id: `${WORLD_ID}-lounge-run`,
  name: 'Lounge run',
  description: 'Visit three spots across the ground floor, then sit on the north KIVIK sofa.',
  checkpoints: [
    { id: 'window', label: 'Window corner', position: [8, 4], floor: 0 },
    { id: 'nook', label: 'Reading nook', position: [12, 0], floor: 0 },
    { id: 'west', label: 'West lounge', position: [-8, 0], floor: 0 },
  ],
  finish_seat: 'sofa_north',
} : {
  id: `${WORLD_ID}-living-loop`,
  name: 'Living loop',
  description: 'Visit three spots on the ground floor, then sit in the living-room armchair.',
  checkpoints: [
    { id: 'north', label: 'North hall', position: [-1, 4], floor: 0 },
    { id: 'east', label: 'East room', position: [3, -3], floor: 0 },
    { id: 'west', label: 'West corner', position: [-6, 2], floor: 0 },
  ],
  finish_seat: 'living_armchair',
};

export const IDLE_RUN = Object.freeze({ status: 'idle' });

/** Arm a run. It starts on the first telemetry after the requested reset puts the robot back at the spawn. */
export function arm_run(telemetry, course = COURSE) {
  return { status: 'arming', course_id: course.id, last_time: telemetry.time };
}

function start(telemetry, course) {
  return {
    status: 'running',
    course_id: course.id,
    next: 0,
    splits: [],
    start_time: telemetry.time,
    last_time: telemetry.time,
    start_distance: telemetry.distance,
    start_falls: telemetry.falls,
    start_teleports: telemetry.teleports,
    elapsed: 0,
    falls: 0,
    distance: 0,
  };
}

/** The next run state for one telemetry sample. Returns the same object when nothing changed. */
export function advance_run(run, telemetry, course = COURSE) {
  if (run.status === 'arming') {
    // The requested reset zeroes simulation time, so a drop in time marks the robot back at the spawn.
    if (telemetry.time < run.last_time || (run.last_time === 0 && telemetry.time > 0)) return start(telemetry, course);
    return telemetry.time === run.last_time ? run : { ...run, last_time: telemetry.time };
  }
  if (run.status !== 'running') return run;
  if (telemetry.time < run.last_time) return { ...run, status: 'aborted', reason: 'The robot was reset.' };
  if (telemetry.teleports > run.start_teleports) return { ...run, status: 'aborted', reason: 'Teleporting ends the run.' };
  // The worker stops stepping once physics diverges, so the clock would freeze until a reset.
  if (telemetry.fallen) return { ...run, status: 'aborted', reason: 'The simulation became unstable.' };

  const elapsed = telemetry.time - run.start_time;
  const falls = Math.max(0, telemetry.falls - run.start_falls);
  const distance = Math.max(0, telemetry.distance - run.start_distance);
  let { next, splits } = run;
  const checkpoint = course.checkpoints[next];
  if (checkpoint && telemetry.floor === checkpoint.floor &&
    Math.hypot(telemetry.position[0] - checkpoint.position[0], telemetry.position[1] - checkpoint.position[1]) <= CHECKPOINT_RADIUS) {
    next += 1;
    splits = [...splits, elapsed];
  }
  const finished = next >= course.checkpoints.length && telemetry.mode === 'seated' &&
    telemetry.seat?.active?.id === course.finish_seat;
  if (!finished && next === run.next && falls === run.falls && telemetry.time === run.last_time) return run;
  const updated = { ...run, next, splits, elapsed, falls, distance, last_time: telemetry.time };
  return finished ? { ...updated, status: 'finished', score: score(elapsed, falls) } : updated;
}

export function score(elapsed, falls) {
  return elapsed + falls * FALL_PENALTY_S;
}

/** The objective the HUD shows for a running challenge. */
export function objective(run, course = COURSE) {
  if (run.status !== 'running') return null;
  const checkpoint = course.checkpoints[run.next];
  return checkpoint
    ? { kind: 'checkpoint', index: run.next, label: checkpoint.label, checkpoint }
    : { kind: 'seat', index: course.checkpoints.length, label: 'Sit down to finish', seat: course.finish_seat };
}

/** What a screen reader hears: only step changes and falls, never the distance readout. */
export function announcement(run, course = COURSE) {
  if (run.status === 'arming') return 'Resetting to the start.';
  if (run.status !== 'running') return '';
  const steps = course.checkpoints.length + 1;
  const checkpoint = course.checkpoints[run.next];
  const step = checkpoint
    ? `Step ${run.next + 1} of ${steps}: ${checkpoint.label}.`
    : `Step ${steps} of ${steps}: sit in the finish seat.`;
  return run.falls ? `${step} ${run.falls} fall${run.falls > 1 ? 's' : ''}, plus ${run.falls * FALL_PENALTY_S} seconds.` : step;
}

export function format_time(seconds) {
  if (!Number.isFinite(seconds)) return '—';
  const hundredths = Math.round(seconds * 100);
  const minutes = Math.floor(hundredths / 6000);
  return `${minutes}:${((hundredths - minutes * 6000) / 100).toFixed(2).padStart(5, '0')}`;
}

function empty_records() { return {}; }

/** Read saved results. Storage can be missing or throw (private windows, blocked site data). */
export function load_records(storage = globalThis.localStorage) {
  try {
    const value = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : empty_records();
  } catch {
    return empty_records();
  }
}

/** Record a finished run. Returns the updated course record and whether it set a personal best. */
export function save_result(run, { storage = globalThis.localStorage, now = Date.now(), course = COURSE } = {}) {
  const records = load_records(storage);
  const previous = records[course.id] ?? { best: null, history: [] };
  const result = {
    score: run.score,
    elapsed: run.elapsed,
    falls: run.falls,
    distance: run.distance,
    splits: run.splits,
    finished_at: new Date(now).toISOString(),
  };
  const personal_best = !previous.best || result.score < previous.best.score;
  const record = {
    best: personal_best ? result : previous.best,
    history: [result, ...(Array.isArray(previous.history) ? previous.history : [])].slice(0, HISTORY_LIMIT),
  };
  try { storage?.setItem(STORAGE_KEY, JSON.stringify({ ...records, [course.id]: record })); }
  catch { /* The result still shows; it just is not remembered. */ }
  return { result, record, personal_best, previous_best: previous.best };
}

export function clear_records(course = COURSE, storage = globalThis.localStorage) {
  const records = load_records(storage);
  delete records[course.id];
  try { storage?.setItem(STORAGE_KEY, JSON.stringify(records)); } catch { /* ignore */ }
}
