import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COURSE, IDLE_RUN, FALL_PENALTY_S, HISTORY_LIMIT, STORAGE_KEY,
  arm_run, advance_run, objective, announcement, format_time, load_records, save_result, clear_records,
} from '../src/challenge.js';
import { SPAWN } from '../src/scene_layout.js';
import { check_course_reachable } from './course_reachability.js';

const sample = (overrides = {}) => ({
  time: 0, distance: 0, falls: 0, teleports: 0, floor: 0, mode: 'walk',
  position: [...SPAWN], seat: { active: null }, ...overrides,
});

function memory_storage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), data };
}

/** Drive a run through every checkpoint and the finish seat. */
function complete(run, { falls = 0, end = 40 } = {}) {
  COURSE.checkpoints.forEach((checkpoint, index) => {
    run = advance_run(run, sample({ time: 10 * (index + 1), distance: 5 * (index + 1), falls,
      position: [...checkpoint.position, SPAWN[2]] }));
  });
  return advance_run(run, sample({ time: end, distance: 30, falls, mode: 'seated',
    seat: { active: { id: COURSE.finish_seat } } }));
}

test('the demo challenge course is open floor with a route for every leg', check_course_reachable);

test('a run waits for the reset, then starts from zero time', () => {
  let run = arm_run(sample({ time: 42 }));
  assert.equal(run.status, 'arming');
  run = advance_run(run, sample({ time: 42.02 }));
  assert.equal(run.status, 'arming', 'no reset seen yet');
  assert.equal(advance_run(arm_run(sample({ time: 0.3 })), sample({ time: 0.32 })).status, 'arming',
    'an early session still waits for its reset');
  run = advance_run(run, sample({ time: 0.02, falls: 0 }));
  assert.equal(run.status, 'running');
  assert.equal(run.start_time, 0.02);
  assert.equal(objective(run).kind, 'checkpoint');
  assert.equal(objective(run).label, COURSE.checkpoints[0].label);
});

test('checkpoints count only in order and on the right floor', () => {
  let run = advance_run(arm_run(sample({ time: 9 })), sample({ time: 0 }));
  const [first, second] = COURSE.checkpoints;
  run = advance_run(run, sample({ time: 3, position: [...second.position, 0.7] }));
  assert.equal(run.next, 0, 'skipping ahead does not count');
  run = advance_run(run, sample({ time: 4, floor: 1, position: [...first.position, 0.7] }));
  assert.equal(run.next, 0, 'a different floor does not count');
  run = advance_run(run, sample({ time: 5, position: [first.position[0] + 0.5, first.position[1], 0.7] }));
  assert.equal(run.next, 1);
  assert.deepEqual(run.splits, [5]);
});

test('sitting finishes the run only after every checkpoint, in the course seat', () => {
  let run = advance_run(arm_run(sample({ time: 9 })), sample({ time: 0 }));
  const seated = sample({ time: 2, mode: 'seated', seat: { active: { id: COURSE.finish_seat } } });
  assert.equal(advance_run(run, seated).status, 'running');
  run = complete(run, { falls: 2 });
  assert.equal(run.status, 'finished');
  assert.equal(run.elapsed, 40);
  assert.equal(run.falls, 2);
  assert.equal(run.score, 40 + 2 * FALL_PENALTY_S);
  assert.equal(run.splits.length, COURSE.checkpoints.length);
  assert.equal(objective(run), null);
});

test('a reset, a teleport or unstable physics aborts the run', () => {
  const running = advance_run(advance_run(arm_run(sample({ time: 9 })), sample({ time: 0 })), sample({ time: 6 }));
  assert.equal(advance_run(running, sample({ time: 0.1 })).status, 'aborted');
  const teleported = advance_run(running, sample({ time: 7, teleports: 1 }));
  assert.equal(teleported.status, 'aborted');
  assert.match(teleported.reason, /Teleport/);
  const diverged = advance_run(running, sample({ time: 7, fallen: true }));
  assert.equal(diverged.status, 'aborted');
  assert.match(diverged.reason, /unstable/);
  assert.equal(advance_run(IDLE_RUN, sample()), IDLE_RUN);
});

test('results keep a personal best and a bounded history', () => {
  const storage = memory_storage();
  const start = () => advance_run(arm_run(sample({ time: 9 })), sample({ time: 0 }));
  const first = save_result(complete(start(), { end: 50 }), { storage, now: 0 });
  assert.equal(first.personal_best, true);
  const slower = save_result(complete(start(), { end: 60 }), { storage, now: 1 });
  assert.equal(slower.personal_best, false);
  assert.equal(slower.record.best.score, 50);
  const faster = save_result(complete(start(), { end: 45 }), { storage, now: 2 });
  assert.equal(faster.personal_best, true);
  assert.equal(faster.previous_best.score, 50);
  for (let index = 0; index < HISTORY_LIMIT + 3; index++) save_result(complete(start()), { storage, now: 3 + index });
  const record = load_records(storage)[COURSE.id];
  assert.equal(record.history.length, HISTORY_LIMIT);
  assert.equal(record.best.score, 40);
  clear_records(COURSE, storage);
  assert.equal(load_records(storage)[COURSE.id], undefined);
});

test('unreadable or failing storage never breaks a result', () => {
  assert.deepEqual(load_records(memory_storage({ [STORAGE_KEY]: '{not json' })), {});
  assert.deepEqual(load_records(memory_storage({ [STORAGE_KEY]: '[1,2]' })), {});
  assert.deepEqual(load_records(undefined), {});
  const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const run = complete(advance_run(arm_run(sample({ time: 9 })), sample({ time: 0 })));
  assert.equal(save_result(run, { storage: throwing }).personal_best, true);
});

test('times format as minutes, seconds and hundredths', () => {
  assert.equal(format_time(0), '0:00.00');
  assert.equal(format_time(65.256), '1:05.26');
  assert.equal(format_time(59.999), '1:00.00');
  assert.equal(format_time(NaN), '—');
});

test('announcements change only with the step or a fall, not with movement', () => {
  const total = COURSE.checkpoints.length + 1;
  assert.equal(announcement(IDLE_RUN), '');
  const armed = arm_run(sample({ time: 9 }));
  assert.match(announcement(armed), /Resetting/);
  const running = advance_run(armed, sample({ time: 0 }));
  const first = announcement(running);
  assert.equal(first, `Step 1 of ${total}: ${COURSE.checkpoints[0].label}.`);
  const moved = advance_run(running, sample({ time: 3, distance: 2, position: [SPAWN[0] + 0.3, SPAWN[1], SPAWN[2]] }));
  assert.equal(announcement(moved), first);
  assert.match(announcement({ ...moved, falls: 2 }), /2 falls, plus 10 seconds\.$/);
  assert.match(announcement({ ...moved, next: COURSE.checkpoints.length }), /finish seat/);
});
