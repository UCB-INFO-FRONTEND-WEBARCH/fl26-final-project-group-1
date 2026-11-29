// The "take a rest" qual demo page, /?demo=rest[&seed=N][&record]: the playground scene with the game HUD replaced by
// the prompt panel. `record` steps the simulation one video frame at a time through window.rest_demo, for
// scripts/record_demo_rest.js. See demo_rest.js for the scripted levels.
import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import '@fontsource-variable/inter';
import '@fontsource/geist-mono/400.css';
import '@fontsource/geist-mono/500.css';
import { THEME_EVENT } from './theme.js';
import { REST_DEMO, SUBTASKS } from './demo_rest.js';
import { SEATS, seat_pose } from './seat.js';
import './demo_rest.css';

const FPS = 30;
const PROMPT = 'Take a rest.';
const ACCENT = '#a9b4e8';
const GROUND = '#121417';
const INTRO = REST_DEMO.intro_s; // s, the robot steps in place before the prompt panel appears
const TYPE = [INTRO + 0.1, INTRO + 0.9]; // s, the prompt types out
const REPLY = [1, 1.25, 1.5, 1.75].map(time => INTRO + time); // s, the S2 header and its three sub-tasks appear
// The 3/4 camera looks over the robot toward the sofa from the south-east, and closes in as the robot arrives.
const CAMERA = { azimuth: -0.75, elevation: 0.5, far: 6.3, near: 4.3, seat_weight: 0.4, smooth_s: 0.9 };
// Once seated, a front view like a photo taken in front of the sofa: the camera `above_seat` m above the seat surface,
// facing the robot square on and looking down by `pitch` rad, the robot `height` of the frame tall and centred at `x`
// (normalized device coordinates: 27% of the width from the left). The camera gets there in `frames` video frames and
// holds it for `hold` more.
const FRONT = { above_seat: 0.25, pitch: 0.05, height: 0.75, x: 2 * 0.27 - 1,
  frames: Math.round(REST_DEMO.front_s * FPS), hold: Math.round(REST_DEMO.hold_s * FPS) };
const STAGES = { route: 0, align: 1, sit_down: 2, seated: 2 };

const ease = (from, to, value) => THREE.MathUtils.clamp((value - from) / (to - from), 0, 1);

/** The part of `path` still ahead of `position`: from the nearest point on it to the end. */
function ahead(path, position) {
  let best = { distance: Infinity, index: 0, point: path[0] };
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]], dx = b[0] - a[0], dy = b[1] - a[1];
    const t = THREE.MathUtils.clamp(((position[0] - a[0]) * dx + (position[1] - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const point = [a[0] + t * dx, a[1] + t * dy, a[2] + t * (b[2] - a[2])];
    const distance = Math.hypot(point[0] - position[0], point[1] - position[1]);
    if (distance < best.distance) best = { distance, index: i, point };
  }
  return [best.point, ...path.slice(best.index)];
}

function set_matrix(mesh, t) {
  mesh.matrix.set(t[3], t[4], t[5], t[0], t[6], t[7], t[8], t[1], t[9], t[10], t[11], t[2], 0, 0, 0, 1);
  mesh.matrixWorldNeedsUpdate = true;
}

/** The plan S1 hands S0, drawn in the scene: a dashed route, and a translucent robot at the planned pose. */
class PlanOverlay {
  constructor(view) {
    this.route = new Line2(new LineGeometry(), new LineMaterial({ color: ACCENT, linewidth: 4, dashed: true,
      dashSize: 0.14, gapSize: 0.09, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    this.route.renderOrder = 10001;
    this.route.frustumCulled = false;
    this.route.visible = false;
    view.scene.add(this.route);
    // A depth-only pass first, so the colour pass draws only the ghost's nearest surface: an accent rim that fades
    // toward the middle of each part, so the robot behind or inside it stays visible.
    const depth = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
    this.material = new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color(ACCENT) }, opacity: { value: 1 } },
      vertexShader: `varying vec3 view_normal; varying vec3 view_direction;
        void main() {
          vec4 position_view = modelViewMatrix * vec4(position, 1.0);
          view_normal = normalMatrix * normal;
          view_direction = -position_view.xyz;
          gl_Position = projectionMatrix * position_view;
        }`,
      fragmentShader: `uniform vec3 color; uniform float opacity; varying vec3 view_normal; varying vec3 view_direction;
        void main() {
          float rim = 1.0 - abs(dot(normalize(view_normal), normalize(view_direction)));
          gl_FragColor = vec4(color, opacity * (0.18 + 0.75 * pow(rim, 1.6)));
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, depthFunc: THREE.LessEqualDepth, toneMapped: false });
    this.ghost = view.robot_meshes.flatMap(mesh => [[depth, 20], [this.material, 21]].map(([material, order]) => {
      const ghost = new THREE.Mesh(mesh.geometry, material);
      ghost.matrixAutoUpdate = false;
      ghost.renderOrder = order;
      ghost.visible = false;
      view.scene.add(ghost);
      return ghost;
    }));
  }

  update(report, ghost, route_opacity, position) {
    if (report?.route?.path?.length > 1) this.path = report.route.path;
    if (this.path && report?.stage === 'route') {
      // Only the route ahead of the robot; the dashes are counted from its end, so they stay put on the floor.
      const remaining = ahead(this.path, position);
      this.route.geometry.dispose();
      this.route.geometry = new LineGeometry().setPositions(remaining.flatMap(([x, y, z]) => [x, y, z + 0.06]));
      this.route.computeLineDistances();
      const end = this.route.geometry.attributes.instanceDistanceEnd.array;
      this.route.material.dashOffset = -(end.at(-1) ?? 0);
    }
    this.route.visible = Boolean(this.path) && route_opacity > 0;
    this.route.material.opacity = route_opacity;
    for (let index = 0; index < this.ghost.length; index++) {
      this.ghost[index].visible = Boolean(ghost);
      if (ghost) set_matrix(this.ghost[index], ghost.subarray((index >> 1) * 12, (index >> 1) * 12 + 12));
    }
  }
}

/** Put `camera` on an orbit around `target`: `distance` away, toward `azimuth`, `elevation` above the horizontal. */
function place(camera, { target, distance, azimuth, elevation }) {
  const c = Math.cos(elevation);
  camera.position.set(target.x + distance * c * Math.cos(azimuth), target.y + distance * c * Math.sin(azimuth),
    target.z + distance * Math.sin(elevation));
  camera.lookAt(target);
}

/** The robot's mesh vertices in the world. */
function robot_points(view) {
  return view.robot_meshes.flatMap(mesh => {
    const position = mesh.geometry.attributes.position, points = [];
    for (let i = 0; i < position.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrix));
    return points;
  });
}

/** The box around `points` on `camera`'s screen in normalized device coordinates: [x0, y0, x1, y1]. */
function screen_box(camera, points) {
  camera.updateMatrixWorld();
  const box = new THREE.Box2(), point = new THREE.Vector3();
  for (const p of points) box.expandByPoint(point.copy(p).project(camera));
  return [box.min.x, box.min.y, box.max.x, box.max.y];
}

/** The robot's box on screen in pixels from the top left: [x0, y0, x1, y1]. */
function robot_bounds(view) {
  const [x0, y0, x1, y1] = screen_box(view.camera, robot_points(view));
  const { clientWidth: width, clientHeight: height } = view.renderer.domElement;
  return [(x0 + 1) / 2 * width, (1 - y1) / 2 * height, (x1 + 1) / 2 * width, (1 - y0) / 2 * height].map(v => +v.toFixed(1));
}

/** The FRONT view of the robot facing `heading` with the camera at height `eye_z`, fitted to its projected vertices. */
function front_view(view, heading, eye_z) {
  const camera = view.camera.clone(), points = robot_points(view);
  const pose = { target: new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3()), distance: 2,
    azimuth: heading, elevation: FRONT.pitch };
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const keep_eye = () => { pose.target.z = eye_z - pose.distance * Math.sin(FRONT.pitch); };
  for (let i = 0; i < 8; i++) {
    keep_eye();
    place(camera, pose);
    const [x0, y0, x1, y1] = screen_box(camera, points);
    pose.target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0),
      ((x0 + x1) / 2 - FRONT.x) * pose.distance * tan * camera.aspect);
    pose.distance *= (y1 - y0) / (2 * FRONT.height);
  }
  keep_eye();
  return pose;
}

/** A 3/4 follow camera, smoothed in simulation time so a stepped recording frames the same way every take. */
class DemoCamera {
  constructor(view) {
    this.view = view;
    this.seat = SEATS.find(seat => seat.id === REST_DEMO.seat);
    this.focus = null;
    this.shot = null;
  }

  update(position, time) {
    const seat = this.seat.front;
    const remaining = Math.hypot(seat[0] - position[0], seat[1] - position[1]);
    const goal = new THREE.Vector3(
      THREE.MathUtils.lerp(position[0], seat[0], CAMERA.seat_weight),
      THREE.MathUtils.lerp(position[1], seat[1], CAMERA.seat_weight), 0.55);
    const distance = THREE.MathUtils.lerp(CAMERA.near, CAMERA.far, ease(1, 5, remaining));
    const dt = this.time === undefined ? Infinity : Math.max(0, time - this.time);
    this.time = time;
    const blend = 1 - Math.exp(-dt / CAMERA.smooth_s);
    if (!this.focus) [this.focus, this.distance] = [goal, distance];
    this.focus.lerp(goal, blend);
    this.distance += (distance - this.distance) * blend;
    place(this.view.camera, { target: this.focus, distance: this.distance, azimuth: CAMERA.azimuth, elevation: CAMERA.elevation });
    this.view.controls.target.copy(this.focus);
  }

  /** From the first seated video frame: orbit to the front view, easing in and out, and stay. Returns the arrival frame. */
  front(frame, heading) {
    this.shot ??= { start: frame,
      from: { target: this.focus.clone(), distance: this.distance, azimuth: CAMERA.azimuth, elevation: CAMERA.elevation } };
    // The robot settles into the seat for a while, so the view is fitted again each frame until the camera arrives.
    if (frame <= this.shot.start + FRONT.frames) this.shot.to = front_view(this.view, heading, seat_pose(this.seat)[2] + FRONT.above_seat);
    const { start, from, to } = this.shot;
    const s = THREE.MathUtils.smoothstep(frame - start, 0, FRONT.frames);
    const turn = Math.atan2(Math.sin(to.azimuth - from.azimuth), Math.cos(to.azimuth - from.azimuth));
    const target = from.target.clone().lerp(to.target, s);
    place(this.view.camera, { target, distance: THREE.MathUtils.lerp(from.distance, to.distance, s),
      azimuth: from.azimuth + s * turn, elevation: THREE.MathUtils.lerp(from.elevation, to.elevation, s) });
    this.view.controls.target.copy(target);
    return start + FRONT.frames;
  }
}

function Check({ done }) {
  return <svg className="subtask-mark" viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="10" cy="10" r="8.5" />
    {done && <path d="M6 10.4l2.7 2.6L14 7.6" />}
  </svg>;
}

function Overlay({ state }) {
  const { time, report } = state;
  const stage = report?.stage ?? 'ask';
  const typed = PROMPT.slice(0, Math.round(PROMPT.length * ease(TYPE[0], TYPE[1], time)));
  const current = STAGES[stage];
  return <div className="demo-overlay">
    <section className="demo-chat" aria-label="Request">
      <div className="chat-user">
        <span className="chat-who">User</span>
        <p className="chat-bubble">{typed}{time < TYPE[1] + 0.4 && <i className="chat-caret" />}</p>
      </div>
      {time >= REPLY[0] && <div className="chat-reply">
        <span className="chat-who">S2 · task planner</span>
        <ol>
          {SUBTASKS.map((subtask, index) => time >= REPLY[index + 1] && <li key={subtask.label}
            className={index < (report?.done ?? 0) ? 'done' : index === current ? 'active' : ''}>
            <Check done={index < (report?.done ?? 0)} />
            <span className="subtask-number">{index + 1}</span>{subtask.label}
          </li>)}
        </ol>
      </div>}
    </section>
    {stage === 'failed' && <p className="demo-failed">The robot fell. Reload for another take.</p>}
  </div>;
}

export function RestDemoPage({ seed, record }) {
  const viewport_ref = useRef(null);
  const [state, set_state] = useState({ time: 0, report: null });
  const [error, set_error] = useState('');

  useEffect(() => {
    let active = true, view, worker, plan, camera, frame_waiter = null, stage = 'ask', stage_time = 0;
    let robot_ready = false, scene_ready = false, running = false, arrival = null;
    document.documentElement.dataset.theme = 'dark';
    window.dispatchEvent(new Event(THEME_EVENT));
    document.body.classList.add('rest-demo-body');

    function fail(message) {
      if (!active) return;
      set_error(message);
      worker?.terminate();
    }

    async function start() {
      if (!robot_ready || !scene_ready) return;
      plan = new PlanOverlay(view);
      camera = new DemoCamera(view);
      await view.renderer.compileAsync(view.scene, view.camera);
      worker.postMessage({ type: 'demo', seed, stepped: record });
      if (!record) worker.postMessage({ type: 'pause', paused: false });
    }

    async function initialize() {
      const { SceneView } = await import('./scene_view.js');
      if (!active) return;
      const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      view = new SceneView(viewport_ref.current, () => {}, () => {}, renderer, () => {});
      view.scene.background.set(GROUND);
      view.scene.fog.color.set(GROUND);
      // The game's markers are blue; the demo draws only the plan, in the accent colour.
      view.trail.visible = view.navigation_overlay.visible = false;
      view.robot_marker.material.visible = false;
      view.set_camera('orbit');
      view.controls.enabled = false;
      const resize = view.resize.bind(view);
      view.resize = () => { resize(); renderer.setPixelRatio(record ? 2 : Math.min(window.devicePixelRatio, 2)); };
      view.set_quality('quality');
      view.load_furniture().then(() => { scene_ready = true; start(); })
        .catch(exception => fail(`Could not load the room. ${exception.message}`));
      worker = new Worker(new URL('./simulation.worker.js', import.meta.url), { type: 'module' });
      worker.onerror = event => fail(event.message || 'The physics worker could not start.');
      worker.onmessage = event => {
        const message = event.data;
        if (message.type === 'error') fail(message.message);
        if (message.type === 'ready') {
          view.load_robot(message.geometries, message.character_rig);
          robot_ready = true;
          start();
        }
        if (message.type !== 'frame') return;
        view.update_frame(message.transforms, message.telemetry);
        worker.postMessage({ type: 'frame_received', buffer: message.transforms.buffer }, [message.transforms.buffer]);
        const { telemetry } = message, report = telemetry.demo;
        if (!report || !plan) return;
        running = true;
        if (report.stage !== stage) [stage, stage_time] = [report.stage, report.time];
        const route_opacity = stage === 'route' ? 1 : stage === 'align' ? 1 - ease(0, 0.8, report.time - stage_time) : 0;
        plan.update(report, message.ghost, route_opacity, telemetry.position);
        plan.material.uniforms.opacity.value = stage === 'seated' ? 1 - ease(0.3, 1.3, report.time - stage_time) : 1;
        if (stage === 'seated') arrival = camera.front(Math.round(report.time * FPS), telemetry.heading);
        else camera.update(telemetry.position, report.time);
        set_state({ time: report.time, report });
        frame_waiter?.(report);
      };
    }

    // The recorder's hook: advance to video frame `index`, wait for the overlay and the scene to draw it. Once the
    // robot is seated, `frames` is the take's length: it ends FRONT.hold frames after the camera arrives.
    window.rest_demo = {
      fps: FPS,
      ready: () => running,
      frame: index => new Promise(resolve => {
        frame_waiter = report => {
          frame_waiter = null;
          const frames = arrival === null ? null : arrival + FRONT.hold;
          requestAnimationFrame(() => requestAnimationFrame(() => resolve({ ...report, route: undefined, frames })));
        };
        worker.postMessage({ type: 'step', time: index / FPS });
      }),
      shot: () => ({ arrival, bounds: robot_bounds(view), camera: view.camera.position.toArray().map(v => +v.toFixed(3)) }),
    };
    initialize().catch(exception => fail(`Could not create the 3D view. ${exception.message}`));
    return () => {
      active = false;
      worker?.terminate();
      view?.dispose();
      delete window.rest_demo;
      document.body.classList.remove('rest-demo-body');
    };
  }, [seed, record]);

  return <div className={`rest-demo ${state.report ? 'running' : ''}`}>
    <div className="demo-viewport" ref={viewport_ref} />
    {state.report && state.time >= INTRO && <Overlay state={state} />}
    {!state.report && !error && <p className="demo-loading">Loading Lite Pro, the policies and the apartment…</p>}
    {error && <p className="demo-loading" role="alert">{error}</p>}
  </div>;
}
