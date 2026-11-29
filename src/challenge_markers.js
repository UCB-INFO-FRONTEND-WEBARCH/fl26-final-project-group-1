import * as THREE from 'three';
import { FLOOR_HEIGHT } from './building.js';
import { CHECKPOINT_RADIUS } from './challenge.js';

// Floor rings and light columns for challenge checkpoints. They draw over the room like the route overlay,
// so a checkpoint behind furniture or glazing stays visible from every camera.
const ACTIVE = '#f5a524';
const PENDING = '#0071e3';
const FINISH = '#30a46c';

function beacon(color) {
  const group = new THREE.Group();
  const overlay = { transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide };
  const ring = new THREE.Mesh(new THREE.RingGeometry(CHECKPOINT_RADIUS - 0.08, CHECKPOINT_RADIUS, 48),
    new THREE.MeshBasicMaterial({ color, depthTest: false, opacity: 0.9, ...overlay }));
  ring.renderOrder = 10003;
  const column = new THREE.Mesh(new THREE.CylinderGeometry(CHECKPOINT_RADIUS, CHECKPOINT_RADIUS, 1.6, 40, 1, true),
    new THREE.MeshBasicMaterial({ color, opacity: 0.16, ...overlay }));
  column.rotation.x = Math.PI / 2; // the cylinder's axis is Y; the world is Z-up
  column.position.z = 0.8;
  group.add(ring, column);
  group.userData = { ring, column };
  return group;
}

export class ChallengeMarkers extends THREE.Group {
  constructor() {
    super();
    this.key = '';
  }

  /** markers: [{ position: [x, y], floor, state: 'active' | 'pending' | 'finish', z? }]. Returns true when it changed. */
  update(markers = []) {
    const key = JSON.stringify(markers);
    if (key === this.key) return false;
    this.key = key;
    this.clear_markers();
    for (const marker of markers) {
      const group = beacon(marker.state === 'active' ? ACTIVE : marker.state === 'finish' ? FINISH : PENDING);
      if (marker.state === 'pending') {
        // Only the next goal gets a light column; later ones stay as faint floor rings.
        group.userData.ring.material.opacity = 0.45;
        group.userData.column.visible = false;
      }
      group.position.set(marker.position[0], marker.position[1], (marker.z ?? marker.floor * FLOOR_HEIGHT) + 0.08);
      this.add(group);
    }
    return true;
  }

  clear_markers() {
    for (const child of [...this.children]) {
      child.traverse(object => { object.geometry?.dispose(); object.material?.dispose(); });
      this.remove(child);
    }
  }
}
