// The robot vacuum in the model: a low-poly robot that glides to where Home Assistant says it
// is, its dock against the wall, and an overlay on the floor (the cleaning path, the blocked
// areas) that fades in only when it is wanted (vacuum/live.js decides).
//
// Cost: the overlay is a handful of meshes with unlit, transparent materials that write no
// depth and cast or receive no shadow, so they never trigger a shadow bake; their geometry is
// rebuilt only when the path or the areas change (`model.rev`). The robot is the only thing
// that moves; `update` reports activity only while it glides or a fade runs, so the frame loop
// goes back to sleep.
import * as THREE from 'three';
import { box, mat, cyl, at } from './kit.js';
import { ribbon, strokes, outlines, fill, dockSpot, ROBOT_R, DOCK_DEPTH, DOCK_WIDTH } from '../vacuum/geometry.js';

const FADE = 0.4;          // seconds, the overlay in or out
const PATH_WIDTH = 0.035;  // the cleaning path is drawn as thin lines, like the Xiaomi app
const MAX_SPEED = 1.4;     // m/s: even a jump across the house is a glide, never a teleport

const HALO_BASE = 0.5;     // the halo's opacity at rest; it breathes around it while cleaning
// The light and the halo by state, like Xiaomi's own robots: blue at rest, on the dock and at work
// (cleaning is told apart by the halo's slow breath), amber when it stopped or is on its way back,
// red on an error.
export const VAC_BLUE = '#2f8cff';
const VAC_BLUE_DIM = '#1a4f99'; // the dock's light while the robot is away
const STATUS = {
  docked: VAC_BLUE, idle: VAC_BLUE, cleaning: VAC_BLUE, returning: '#ffb340', paused: '#ffb340', error: '#ff4d4d',
};
// The x-ray marker (always on top, so furniture and low walls never hide where the robot is): a
// ring on the floor, unlit and kept faint. It and the halo show only while the robot is selected,
// hovered, at work or in error (see markGoal), and fade in and out over MARK_FADE seconds.
const MARK_RING = 0.38;
const MARK_FADE = 0.25;
const WORKING_STATES = new Set(['cleaning', 'returning', 'paused']);
const STATUS_OFF = '#8a97a8'; // unavailable / unknown

// Picking rooms on the floor (setPick): thin white outlines, the picked rooms filled with the vacuum's blue.
const PICK = { inset: 0.06, line: 0.03, lineY: 0.02, fillY: 0.009 };

const COLORS = { path: [0.72, 0.88, 1], noGo: 0xff4d5e, noMop: 0xffb340 };

function overlayMaterial(color, opacity, extra = {}) {
  const m = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide,
    // above the floor's own pixels even from far away
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...extra,
  });
  m.userData.base = opacity;
  return m;
}

function meshOf(data, material, { colors = false } = {}) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
  if (colors) geo.setAttribute('color', new THREE.BufferAttribute(data.color, 4));
  geo.setIndex(new THREE.BufferAttribute(data.index, 1));
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 2;
  return mesh;
}

export class VacuumUnit {
  constructor(cfg) {
    this.cfg = cfg;
    this.group = new THREE.Group();
    this.group.visible = false; // until a calibrated model arrives

    /* the robot: faces local +x */
    this.robot = new THREE.Group();
    // a little self-light: indoors at night the lamps are off and a grey disc would vanish
    const body = mat('#e9edf3', { rough: 0.45, metal: 0.05, emissive: '#b9c8e6', emissiveIntensity: 0.4 });
    const plate = mat('#c9d0db', { rough: 0.35, metal: 0.1, emissive: '#b9c8e6', emissiveIntensity: 0.32 });
    const dark = mat('#2b303b', { rough: 0.5, metal: 0.2 });
    this.robot.add(at(cyl(ROBOT_R, ROBOT_R, 0.082, body, 40), 0, 0.012, 0));
    this.robot.add(at(cyl(ROBOT_R - 0.025, ROBOT_R - 0.025, 0.004, plate, 40), 0, 0.094, 0));
    // the front bumper: a dark arc around the nose
    const arc = new THREE.Mesh(new THREE.CylinderGeometry(ROBOT_R + 0.003, ROBOT_R + 0.003, 0.034, 24, 1, true, Math.PI / 2 - 0.8, 1.6), dark);
    arc.position.y = 0.05;
    arc.material = dark.clone();
    arc.material.side = THREE.DoubleSide;
    this.robot.add(arc);
    // the LiDAR turret and its cap
    this.robot.add(at(cyl(0.05, 0.056, 0.026, plate, 24), -0.025, 0.098, 0));
    this.robot.add(at(cyl(0.032, 0.032, 0.01, dark, 24), -0.025, 0.124, 0));
    // a status light on the lid (see STATUS): bright enough to bloom, so it reads from afar
    this.led = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 8), new THREE.MeshStandardMaterial({ color: '#102030', emissive: VAC_BLUE, emissiveIntensity: 2.4 }));
    this.led.position.set(0.1, 0.098, 0);
    this.robot.add(this.led);
    // a soft halo on the floor under it: unlit, no depth, no shadow, so it never triggers a bake
    this.halo = new THREE.Mesh(new THREE.RingGeometry(ROBOT_R * 0.9, ROBOT_R * 2.4, 48, 1),
      new THREE.MeshBasicMaterial({ color: VAC_BLUE, transparent: true, opacity: HALO_BASE, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    this.halo.rotation.x = -Math.PI / 2;
    this.halo.position.y = 0.012;
    this.halo.renderOrder = 2;
    this.robot.add(this.halo);
    for (const o of this.robot.children) { o.castShadow = false; o.receiveShadow = false; }
    // the x-ray marker: depth test off, so it draws over whatever stands in front; unlit, no shadow,
    // no depth write, so it never triggers a bake. Opacities stay low (the body is still the star
    // where it is visible). All parts share one colour, set with the status.
    const xray = (opacity) => new THREE.MeshBasicMaterial({ color: VAC_BLUE, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false });
    this.xrayMat = xray(MARK_RING);
    const xr = new THREE.Mesh(new THREE.RingGeometry(ROBOT_R * 1.05, ROBOT_R * 1.35, 40, 1), this.xrayMat);
    xr.rotation.x = -Math.PI / 2;
    xr.position.y = 0.02;
    xr.renderOrder = 20; xr.castShadow = false; xr.receiveShadow = false;
    xr.userData = { kind: 'vacuum', id: cfg.id };
    this.marker = new THREE.Group();
    this.marker.add(xr);
    this.robot.add(this.marker);
    this.hit = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.3, 12), new THREE.MeshBasicMaterial());
    this.hit.position.y = 0.14; // the body and a little more: wider than the robot, easy to tap
    this.hit.visible = false;
    this.hit.userData = { kind: 'vacuum', id: cfg.id };
    this.robot.add(this.hit);
    this.group.add(this.robot);

    /* the dock: local +x is out of the wall */
    this.dock = new THREE.Group();
    const white = mat('#dde2ea', { rough: 0.5, emissive: '#aab8d4', emissiveIntensity: 0.16 });
    this.dock.add(at(box(DOCK_DEPTH, 0.07, DOCK_WIDTH, white, { r: 0.015 }), 0, 0, 0));
    this.dock.add(at(box(0.05, 0.22, DOCK_WIDTH - 0.04, white, { r: 0.012 }), -(DOCK_DEPTH - 0.05) / 2, 0, 0));
    this.dock.add(at(box(0.006, 0.012, 0.16, dark, { r: 0 }), DOCK_DEPTH / 2 - 0.004, 0.045, 0));
    this.dockLed = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.014, 0.08),
      new THREE.MeshStandardMaterial({ color: '#102030', emissive: VAC_BLUE, emissiveIntensity: 1.2 }));
    this.dockLed.position.set(-(DOCK_DEPTH - 0.05) / 2 + 0.026, 0.19, 0);
    this.dock.add(this.dockLed);
    for (const o of this.dock.children) { o.castShadow = false; o.receiveShadow = false; }
    this.group.add(this.dock);

    /* the floor overlay */
    this.overlay = new THREE.Group();
    this.overlay.visible = false;
    this.group.add(this.overlay);
    this.mats = {
      path: overlayMaterial(0xffffff, 1, { vertexColors: true }),
      noGoFill: overlayMaterial(COLORS.noGo, 0.26),
      noGoLine: overlayMaterial(COLORS.noGo, 0.85),
      noMopFill: overlayMaterial(COLORS.noMop, 0.26),
      noMopLine: overlayMaterial(COLORS.noMop, 0.85),
    };
    /* the rooms to pick (setPick): outlines, fills and names, only while the mode is on */
    this.pick = new THREE.Group();
    this.pick.visible = false;
    this.group.add(this.pick);
    this.pickMats = {
      line: overlayMaterial(0xffffff, 0.34, { toneMapped: false }),
      lineOn: overlayMaterial(VAC_BLUE, 0.95, { toneMapped: false }),
      fillOn: overlayMaterial(VAC_BLUE, 0.38, { toneMapped: false }),
      hover: overlayMaterial(0xffffff, 0.16, { toneMapped: false }),
    };
    this.pickLines = [];  // outlines + names: rebuilt when the rooms change
    this.pickFills = [];  // fills + the picked outlines: rebuilt when the picked or hovered change
    this.pickKeys = { rooms: '', marks: '' };
    this.pathMesh = null;
    this.areaMeshes = [];
    this.revs = { path: -1, areas: -1 };

    this.fade = 0;
    this.fadeGoal = 0;
    this.goal = null;       // { x, z, heading }
    this.heading = 0;
    this.hover = 0;
    this.hoverGoal = 0;
    this.shown = false;
    this.cleaning = false;
    this.selected = false;  // its sheet is open / the camera is on it (world.focus)
    this.busy = false;      // working or in error: the halo and the ring stay on
    this.mark = 0;          // the halo and the ring's fade, 0..1
    this.paintMark();
    this.t = 0;
  }

  anchor(out) {
    return out.set(0, 0.3, 0).applyMatrix4(this.robot.matrixWorld);
  }

  /** Takes the model's state (vacuum/live.js). `instant`: no gliding, no fading. */
  apply(model, { instant = false } = {}) {
    if (!model || !model.calibrated) { this.group.visible = false; this.shown = false; return; }
    const first = !this.shown;
    this.shown = true;
    this.group.visible = true;

    if (model.dock) this.placeDock(model.dock);
    if (model.pos) {
      this.goal = model.pos;
      if (instant || first) {
        this.robot.position.set(model.pos.x, 0, model.pos.z);
        this.heading = model.pos.heading ?? 0;
        this.robot.rotation.y = -this.heading;
      }
    }
    // the light: blue at rest and at work, amber when it stopped on the way, red on an error
    const color = STATUS[model.state] || STATUS_OFF;
    this.led.material.emissive.set(color);
    this.halo.material.color.set(color);
    this.xrayMat.color.set(color);
    this.cleaning = model.state === 'cleaning';
    this.busy = WORKING_STATES.has(model.state) || model.state === 'error';
    if (instant) this.mark = this.markGoal();
    this.paintMark();
    this.dockLed.material.emissive.set(model.state === 'docked' ? VAC_BLUE : VAC_BLUE_DIM);

    if (this.revs.path !== model.rev.path) { this.revs.path = model.rev.path; this.buildPath(model.path); }
    if (this.revs.areas !== model.rev.areas) { this.revs.areas = model.rev.areas; this.buildAreas(model); }

    this.fadeGoal = model.overlay ? 1 : 0;
    if (instant) this.fade = this.fadeGoal;
    this.paintFade();
  }

  /** Selected (its sheet is open, the camera is on it): the caller wakes the frame loop. */
  setSelected(on) { this.selected = Boolean(on); }

  /** 1 when the halo and the ring should show: selected, hovered, working or in error. */
  markGoal() { return this.selected || this.hoverGoal > 0.5 || this.busy ? 1 : 0; }

  paintMark() {
    const k = this.mark;
    this.xrayMat.opacity = MARK_RING * k;
    this.halo.material.opacity = HALO_BASE * k * (this.cleaning ? 0.75 + 0.25 * Math.sin(this.t * 3) : 1);
    this.halo.visible = this.marker.visible = k > 0.003;
  }

  placeDock(d) {
    // flush against the wall, off the tall furniture, `dockOffset` applied (live.js computes it)
    const { x, z } = d.spot ?? dockSpot(d);
    this.dock.position.set(x, 0, z);
    this.dock.rotation.y = -Math.atan2(d.out[1], d.out[0]);
  }

  buildPath(segments) {
    if (this.pathMesh) { this.overlay.remove(this.pathMesh); this.pathMesh.geometry.dispose(); this.pathMesh = null; }
    const data = ribbon(segments, { width: PATH_WIDTH, y: 0.015, rgb: COLORS.path });
    if (!data.index.length) return;
    this.pathMesh = meshOf(data, this.mats.path, { colors: true });
    this.overlay.add(this.pathMesh);
  }

  buildAreas(model) {
    for (const m of this.areaMeshes) { this.overlay.remove(m); m.geometry.dispose(); }
    this.areaMeshes = [];
    const add = (data, material) => {
      if (!data.index.length) return;
      const mesh = meshOf(data, material);
      this.areaMeshes.push(mesh);
      this.overlay.add(mesh);
    };
    add(fill(model.noGo, { y: 0.012 }), this.mats.noGoFill);
    add(strokes([...outlines(model.noGo), ...model.walls], { width: 0.05, y: 0.018 }), this.mats.noGoLine);
    add(fill(model.noMop, { y: 0.012 }), this.mats.noMopFill);
    add(strokes(outlines(model.noMop), { width: 0.05, y: 0.018 }), this.mats.noMopLine);
  }

  /**
   * The mode "escolher cômodos no mapa": `rects` (vacuum/pick.js, the plan's frame) get an outline
   * and a name, the `picked` ids a blue fill, `hover` (an id) a light one. null/empty: off. Only
   * what changed is rebuilt (the rooms, or the picked and hovered), so a still picture costs nothing.
   */
  setPick(rects, picked = new Set(), hover = null) {
    if (!rects || !rects.length) {
      if (this.pick.visible) { this.clearPick(this.pickLines); this.clearPick(this.pickFills); this.pickKeys = { rooms: '', marks: '' }; this.pick.visible = false; }
      return;
    }
    this.pick.visible = true;
    const roomsKey = JSON.stringify(rects);
    if (roomsKey !== this.pickKeys.rooms) {
      this.pickKeys.rooms = roomsKey;
      this.pickKeys.marks = '';
      this.clearPick(this.pickLines);
      const polys = rects.map((r) => this.pickPoly(r));
      const lines = meshOf(strokes(outlines(polys), { width: PICK.line, y: PICK.lineY }), this.pickMats.line);
      this.pickLines.push(lines);
      this.pick.add(lines);
      for (const r of rects) this.pickLines.push(this.pickLabel(r));
    }
    const marks = `${rects.filter((r) => picked.has(r.id)).map((r) => r.id).join(',')}|${hover ?? ''}`;
    if (marks !== this.pickKeys.marks) {
      this.pickKeys.marks = marks;
      this.clearPick(this.pickFills);
      const on = rects.filter((r) => picked.has(r.id)).map((r) => this.pickPoly(r));
      const over = rects.filter((r) => r.id === hover && !picked.has(r.id)).map((r) => this.pickPoly(r));
      const add = (data, material) => {
        if (!data.index.length) return;
        const mesh = meshOf(data, material);
        this.pickFills.push(mesh);
        this.pick.add(mesh);
      };
      add(fill(over, { y: PICK.fillY }), this.pickMats.hover);
      add(fill(on, { y: PICK.fillY + 0.001 }), this.pickMats.fillOn);
      add(strokes(outlines(on), { width: PICK.line * 1.8, y: PICK.lineY + 0.002 }), this.pickMats.lineOn);
    }
  }

  pickPoly(r) {
    const i = Math.min(PICK.inset, (r.x1 - r.x0) / 4, (r.z1 - r.z0) / 4);
    return [[r.x0 + i, r.z0 + i], [r.x1 - i, r.z0 + i], [r.x1 - i, r.z1 - i], [r.x0 + i, r.z1 - i]];
  }

  /** The room's name, a small sprite over its middle (a canvas drawn once per rebuild). */
  pickLabel(r) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 96;
    const g = c.getContext('2d');
    g.font = '600 52px -apple-system, system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 9;
    g.strokeStyle = 'rgba(8,14,28,0.85)';
    g.strokeText(r.name, 256, 48, 496);
    g.fillStyle = '#ffffff';
    g.fillText(r.name, 256, 48, 496);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, toneMapped: false }));
    const w = Math.min(1.7, Math.max(0.7, (r.x1 - r.x0) * 0.8));
    sprite.scale.set(w, w * (96 / 512), 1);
    sprite.position.set((r.x0 + r.x1) / 2, 0.06, (r.z0 + r.z1) / 2);
    sprite.renderOrder = 21;
    sprite.raycast = () => {}; // never a pick target
    this.pick.add(sprite);
    return sprite;
  }

  clearPick(list) {
    for (const o of list.splice(0)) {
      this.pick.remove(o);
      o.geometry?.dispose();
      if (o.isSprite) { o.material.map?.dispose(); o.material.dispose(); }
    }
  }

  paintFade() {
    for (const m of Object.values(this.mats)) m.opacity = m.userData.base * this.fade;
    this.overlay.visible = this.fade > 0.003;
  }

  /** Eases the robot and the fade; true while anything is still moving. */
  update(dt) {
    if (!this.shown) return false;
    let active = false;
    if (this.fade !== this.fadeGoal) {
      const step = dt / FADE;
      this.fade = Math.abs(this.fadeGoal - this.fade) <= step ? this.fadeGoal : this.fade + Math.sign(this.fadeGoal - this.fade) * step;
      this.paintFade();
      active = true;
    }
    const g = this.goal;
    if (g) {
      const p = this.robot.position;
      const dx = g.x - p.x;
      const dz = g.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.002) {
        // a soft approach, never faster than the speed limit
        const step = Math.min(dist, Math.max(0.0005, dist * (1 - Math.exp(-dt * 3))), MAX_SPEED * dt);
        p.x += (dx / dist) * step;
        p.z += (dz / dist) * step;
        active = true;
      } else { p.x = g.x; p.z = g.z; }
      if (Number.isFinite(g.heading)) {
        let diff = g.heading - this.heading;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff)); // the short way round
        if (Math.abs(diff) > 0.005) {
          this.heading += diff * (1 - Math.exp(-dt * 8));
          this.robot.rotation.y = -this.heading;
          active = true;
        }
      }
    }
    this.hover += (this.hoverGoal - this.hover) * (1 - Math.exp(-dt * 14));
    if (Math.abs(this.hoverGoal - this.hover) > 0.004) active = true;
    this.robot.scale.setScalar(1 + this.hover * 0.1);
    // the halo and the ring fade in and out
    const goal = this.markGoal();
    if (this.mark !== goal) {
      const step = dt / MARK_FADE;
      this.mark = Math.abs(goal - this.mark) <= step ? goal : this.mark + Math.sign(goal - this.mark) * step;
      active = true;
    }
    // a slow breath on the halo, only while cleaning (the frame loop runs only for that)
    if (this.cleaning) { this.t += dt; active = true; }
    this.paintMark();
    return active;
  }
}
