// Shared by the demo and Hephaestus test runs: every leg of the active challenge course must be plannable.
import assert from 'node:assert/strict';
import { COURSE, CHECKPOINT_RADIUS } from '../src/challenge.js';
import { make_navigation_maps } from '../src/path_planner.js';
import { SPAWN } from '../src/scene_layout.js';
import { SEATS, from_seat } from '../src/seat.js';

export function check_course_reachable() {
  const maps = make_navigation_maps();
  const seat = SEATS.find(item => item.id === COURSE.finish_seat);
  assert.ok(seat, `finish seat ${COURSE.finish_seat} exists`);
  const staging = from_seat(seat, 0.9, 0);
  const stops = [
    { label: 'spawn', position: SPAWN.slice(0, 2), floor: 0 },
    ...COURSE.checkpoints,
    { label: 'finish seat staging', position: staging, floor: seat.floor },
  ];
  for (const stop of stops) assert.ok(maps[stop.floor].free(stop.position), `${stop.label} is open floor`);
  for (let index = 1; index < stops.length; index++) {
    const [from, to] = [stops[index - 1], stops[index]];
    assert.equal(from.floor, to.floor, 'course legs stay on one floor');
    assert.ok(maps[to.floor].plan(from.position, to.position), `${from.label} → ${to.label} has a route`);
  }
  // The spawn must not already count as the first checkpoint.
  const first = COURSE.checkpoints[0].position;
  assert.ok(Math.hypot(SPAWN[0] - first[0], SPAWN[1] - first[1]) > CHECKPOINT_RADIUS * 2);
}
