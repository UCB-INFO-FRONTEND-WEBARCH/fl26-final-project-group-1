import test from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4, Vector3 } from 'three';
import { RobotMotion } from '../src/robot_motion.js';

function pose(x, yaw = 0) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return new Float32Array([x, 0, 0, c, -s, 0, s, c, 0, 0, 0, 1]);
}

test('draws a rigid midpoint between received poses after the display delay', () => {
  const mesh = { matrix: new Matrix4() };
  const motion = new RobotMotion([mesh]);
  const start = pose(0), end = pose(2, Math.PI / 2);
  motion.push(start, 100);
  motion.push(end, 120);
  motion.draw(150); // The pose at 110 ms is halfway between the measured samples.
  const head = new Vector3(1, 0, 0).transformDirection(mesh.matrix);
  assert.ok(Math.abs(mesh.matrix.elements[12] - 1) < 1e-6);
  assert.ok(head.distanceTo(new Vector3(Math.SQRT1_2, Math.SQRT1_2, 0)) < 1e-6);
  assert.equal(mesh.matrixWorldNeedsUpdate, true);
  assert.equal(motion.interpolated_frames, 1);
  assert.deepEqual(start, pose(0));
  assert.deepEqual(end, pose(2, Math.PI / 2));
});

test('uses the latest measurement when frames are late and drops pre-teleport poses on clear', () => {
  const mesh = { matrix: new Matrix4() };
  const motion = new RobotMotion([mesh]);
  for (let i = 0; i < 7; i++) motion.push(pose(i), 100 + i * 20);
  motion.draw(210);
  assert.equal(mesh.matrix.elements[12], 3.5);
  motion.draw(400);
  assert.equal(mesh.matrix.elements[12], 6);
  motion.clear();
  motion.push(pose(20), 420);
  motion.draw(420);
  assert.equal(mesh.matrix.elements[12], 20);
});
