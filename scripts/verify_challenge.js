// Drive the real MuJoCo + ONNX simulation through the active challenge course, as a visitor clicking each
// checkpoint and then the finish seat would, and feed every telemetry sample through the challenge state machine.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import load_mujoco from '@mujoco/mujoco';
import { make_scene_xml } from '../src/scene_layout.js';
import { load_robot_files } from '../src/robot_assets.js';
import { Simulation } from '../src/simulation.js';
import { PHYSICS_DT } from '../src/locomotion.js';
import { make_navigation_maps } from '../src/path_planner.js';
import { COURSE, arm_run, advance_run, format_time } from '../src/challenge.js';
import { WORLD_ID } from '../src/world.js';
import { load_policies, release_policies, seeded_random } from './load_policies.js';

const mujoco = await load_mujoco({ locateFile: () => fileURLToPath(new URL('../node_modules/@mujoco/mujoco/mujoco.wasm', import.meta.url)) });
await load_robot_files(mujoco, path => readFile(new URL(`../public/assets/lite_pro/${path}`, import.meta.url)));
mujoco.FS.writeFile('/robot/challenge.xml', make_scene_xml());
const model = mujoco.MjModel.from_xml_path('/robot/challenge.xml');
const policies = await load_policies();
const simulation = new Simulation(mujoco, model, policies, make_navigation_maps(), seeded_random(7));

let run = arm_run({ time: 1 });
const sample = () => { run = advance_run(run, simulation.telemetry()); };
async function until(done, seconds, label) {
  const start = simulation.step_count;
  while ((simulation.step_count - start) * PHYSICS_DT < seconds) {
    await simulation.advance(4);
    sample();
    if (done()) return;
  }
  assert.fail(`${WORLD_ID}: timed out ${label} (${simulation.navigation.state.status}, ${simulation.mode}, ${simulation.seat_message ?? ''})`);
}

simulation.reset();
sample();
assert.equal(run.status, 'running', 'the reset starts the run');
for (const [index, checkpoint] of COURSE.checkpoints.entries()) {
  simulation.navigation.set_goal(simulation.state.qpos, [...checkpoint.position, checkpoint.floor], simulation.step_count * PHYSICS_DT);
  await until(() => run.next > index, 90, `reaching ${checkpoint.label}`);
  console.log(`PASS ${WORLD_ID} checkpoint ${index + 1} ${checkpoint.label} at ${format_time(run.splits[index])}`);
}
assert.ok(simulation.request_sit(COURSE.finish_seat), `${WORLD_ID}: the finish seat refused the sit request`);
await until(() => run.status === 'finished', 90, 'sitting in the finish seat');
console.log(`PASS ${WORLD_ID} finished in ${format_time(run.elapsed)} (${run.falls} falls, ${run.distance.toFixed(1)} m), score ${format_time(run.score)}`);
simulation.dispose();
await release_policies(policies);
