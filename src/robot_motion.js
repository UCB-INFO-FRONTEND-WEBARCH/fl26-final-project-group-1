import { Matrix4, Quaternion, Vector3 } from 'three';

const POSE_DELAY_MS = 40;
const SAMPLE_COUNT = 5;

/** Interpolate measured mesh poses on the renderer's clock. */
export class RobotMotion {
  constructor(meshes) {
    this.meshes = meshes;
    this.samples = Array.from({ length: SAMPLE_COUNT }, () => ({
      time: 0,
      poses: meshes.map(() => ({ position: new Vector3(), rotation: new Quaternion() })),
    }));
    this.matrix = new Matrix4();
    this.position = new Vector3();
    this.rotation = new Quaternion();
    this.scale = new Vector3(1, 1, 1);
    this.interpolated_frames = 0;
    this.clear();
  }

  clear() {
    this.first = 0;
    this.count = 0;
  }

  push(transforms, time) {
    // Decode now, before the worker's transferable buffer is returned.
    const index = (this.first + this.count) % SAMPLE_COUNT;
    if (this.count === SAMPLE_COUNT) this.first = (this.first + 1) % SAMPLE_COUNT;
    else this.count++;
    const sample = this.samples[index];
    sample.time = time;
    for (const [mesh, pose] of sample.poses.entries()) {
      const i = mesh * 12;
      pose.position.fromArray(transforms, i);
      this.matrix.set(
        transforms[i + 3], transforms[i + 4], transforms[i + 5], 0,
        transforms[i + 6], transforms[i + 7], transforms[i + 8], 0,
        transforms[i + 9], transforms[i + 10], transforms[i + 11], 0,
        0, 0, 0, 1,
      );
      pose.rotation.setFromRotationMatrix(this.matrix).normalize();
    }
  }

  draw(time) {
    if (!this.count) return;
    const target = time - POSE_DELAY_MS;
    let a = this.samples[this.first], b = a;
    for (let i = 1; i < this.count && target > b.time; i++) {
      a = b;
      b = this.samples[(this.first + i) % SAMPLE_COUNT];
    }
    // Render the closest available pose if a frame is late or still missing.
    const alpha = a === b || b.time <= a.time ? 0 : Math.min(1, (target - a.time) / (b.time - a.time));
    if (alpha > 0 && alpha < 1) this.interpolated_frames++;
    for (const [index, mesh] of this.meshes.entries()) {
      const prior = a.poses[index], next = b.poses[index];
      this.position.copy(prior.position).lerp(next.position, alpha);
      this.rotation.copy(prior.rotation).slerp(next.rotation, alpha);
      mesh.matrix.compose(this.position, this.rotation, this.scale);
      mesh.matrixWorldNeedsUpdate = true;
    }
  }
}
