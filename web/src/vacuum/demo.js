// A made-up vacuum for the dev server and for looking at the feature without Home Assistant
// (`?vacuumDemo`, or `npm run dev`): a robot map derived from the plan's own rooms, turned and
// shifted the way a real map is (mirrored, with an offset), so the automatic calibration has
// something to find. Nothing here is real map data.

const X0 = 20.85; // the made-up frame: x_robot = X0 - x_plan, y_robot = z_plan - Z0
const Z0 = 0.4;
const toRobot = (x, z) => [X0 - x, z - Z0];
const SPEED = 1.1; // metres per second in the demo (the real one does ~0.3)
const LANE = 0.3;

const wobble = (i, k) => Math.sin(i * 12.9898 + k * 78.233) * 0.1; // deterministic ±0.1 m

/** The lanes of a lawn-mower path through a room's floor, in the plan's frame. */
function lanes(room) {
  const pts = [];
  const x0 = room.x + 0.4;
  const x1 = room.x + room.w - 0.4;
  let flip = false;
  for (let z = room.z + 0.4; z <= room.z + room.d - 0.35; z += LANE) {
    pts.push(flip ? [x1, z] : [x0, z], flip ? [x0, z] : [x1, z]);
    flip = !flip;
  }
  return pts;
}

/** Samples a polyline every `step` metres. */
function sample(poly, step) {
  const out = [poly[0]];
  for (let i = 1; i < poly.length; i++) {
    const [ax, az] = poly[i - 1];
    const [bx, bz] = poly[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

export function createDemo(config, cfg) {
  const indoor = config.rooms.filter((r) => !r.outdoor && !/banheiro/i.test(`${r.id} ${r.name}`));
  const baths = config.rooms.filter((r) => /banheiro/i.test(`${r.id} ${r.name}`));
  const work = ['office', 'sala'].map((id) => indoor.find((r) => r.id === id)).filter(Boolean);
  if (work.length < 2) work.splice(0, work.length, ...indoor.slice(0, 2));

  // The map the robot would send: rooms named like the plan's (the bathrooms are left out and
  // blocked, as in the house), boxes a little off the plan's, in the robot's frame.
  const rooms = indoor.map((r, i) => {
    const [xa, ya] = toRobot(r.x + r.w - 0.1 + wobble(i, 1), r.z + 0.1 + wobble(i, 2));
    const [xb, yb] = toRobot(r.x + 0.1 + wobble(i, 3), r.z + r.d - 0.1 + wobble(i, 4));
    return { id: 100 + i, name: r.name, bbox: [xa, ya, xb, yb] };
  });
  const noGo = baths.length ? (() => {
    const x0 = Math.min(...baths.map((r) => r.x));
    const x1 = Math.max(...baths.map((r) => r.x + r.w));
    const z0 = Math.min(...baths.map((r) => r.z));
    const z1 = Math.max(...baths.map((r) => r.z + r.d));
    const [a, b] = toRobot(x0 + 0.1, z1 - 0.1);
    const [c, d] = toRobot(x1 - 0.1, z0 + 0.1);
    return [[a, b, a, d, c, d, c, b]];
  })() : [];

  // The dock: where the plan's kitchen meets its north wall, in the robot's frame.
  const dockPlan = (() => {
    const k = indoor.find((r) => r.id === (cfg.room || 'cozinha')) || indoor[0];
    return [k.x + k.w - 3.0, k.z + 0.18];
  })();
  const charger = toRobot(...dockPlan);
  const dockOut = [0, 1]; // the north wall: the robot sits south of the dock
  const home = [dockPlan[0] + dockOut[0] * 0.36, dockPlan[1] + dockOut[1] * 0.36];

  // The route: lanes through each room, one path segment per room.
  const route = [[home]];
  work.forEach((room, i) => {
    const l = lanes(room);
    route.push(i === 0 ? [route[0][0], ...l] : [route[route.length - 1].at(-1), ...l]);
  });
  const legs = route.slice(1).map((leg) => sample(leg, 0.05));
  const trail = [[]]; // path segments walked so far, plan frame
  let leg = 0;
  let at = 0;
  let pos = [...home];
  let heading = Math.atan2(dockOut[1], dockOut[0]);
  let state = 'docked';
  let battery = 96;
  let backTo = null;
  let cleanSec = 0; // time spent cleaning in this run, for the made-up area and time
  // the entities of the card, as the demo config names them (see extras())
  const sel = {
    [cfg.fan]: { v: 'strong', o: ['silent', 'basic', 'strong', 'full_speed'] },
    [cfg.water]: { v: 'level3', o: ['off', 'level1', 'level2', 'level3'] },
    [cfg.mode]: { v: 'sweep_before_mopping', o: ['sweep', 'mop', 'sweep_mop', 'sweep_before_mopping'] },
    [cfg.route]: { v: 'daily', o: ['quick', 'daily', 'careful'] },
  };
  const wear = [['main_brush', 62], ['side_brush', 41], ['filter', 14], ['mop_pad', 78], ['detergent', 35]];

  const sim = {
    get state() { return state; },
    /** The map as the endpoint would return it, in the robot's frame. */
    map() {
      return { maps: [{
        active: true,
        path: trail.flat().map(([x, z]) => toRobot(x, z)),
        path_segments: trail.filter((s) => s.length).map((s) => s.map(([x, z]) => toRobot(x, z))),
        vacuum: { x: toRobot(...pos)[0], y: toRobot(...pos)[1] },
        charger: { x: charger[0], y: charger[1] },
        rooms, no_go: noGo, no_mop: [], walls: [],
      }] };
    },
    /** The robot as the camera's attribute gives it: millimetres and degrees. */
    position() {
      const [x, y] = toRobot(...pos);
      return { x: x * 1000, y: y * 1000, a: (Math.atan2(Math.sin(heading), -Math.cos(heading)) * 180) / Math.PI };
    },
    get battery() { return Math.round(battery); },
    /** [area in m2, minutes] of this cleaning, as the attributes would say (null when docked). */
    stats() { return state === 'docked' && !cleanSec ? [null, null] : [Math.round(cleanSec * SPEED * LANE * 10) / 10, Math.round(cleanSec / 60)]; },
    /** Entity states for the selects and consumables, as the HA line would give them. */
    extras() {
      const out = new Map();
      for (const [id, x] of Object.entries(sel)) out.set(id, { entity_id: id, state: x.v, attributes: { options: x.o } });
      for (const e of Object.values(cfg.station || {})) out.set(e, { entity_id: e, state: 'unknown', attributes: {} });
      (cfg.consumables || []).forEach((c, i) => out.set(c.entity, { entity_id: c.entity, state: String(wear[i % wear.length][1]), attributes: {} }));
      return out;
    },
    setSelect(entity, option) { if (sel[entity]?.o.includes(option)) sel[entity].v = option; },
    /** Cleaning only some rooms: the demo just runs its usual route. */
    cleanRooms() { sim.command('start'); },
    command(name) {
      if (name === 'start' && (state === 'docked' || state === 'idle')) { state = 'cleaning'; leg = 0; at = 0; cleanSec = 0; trail.length = 0; trail.push([]); }
      else if (name === 'start' && state === 'paused') state = 'cleaning';
      else if (name === 'pause' && state === 'cleaning') state = 'paused';
      else if ((name === 'return' || name === 'return_to_base') && ['cleaning', 'paused'].includes(state)) { state = 'returning'; backTo = sample([pos, home], 0.05); at = 0; }
    },
    /** Test/dev hook: jumps to a state ('docked', 'cleaning', 'paused', 'returning'). */
    setState(next) {
      if (next === 'cleaning' && state !== 'cleaning' && state !== 'paused') sim.command('start');
      else if (next === 'docked') { state = 'docked'; cleanSec = 0; pos = [...home]; trail.length = 0; trail.push([]); }
      else state = next;
    },
    /** Moves the robot `dt` seconds on. Returns true when anything changed. */
    step(dt) {
      let moved = [];
      if (state === 'cleaning') {
        cleanSec += dt;
        battery = Math.max(5, battery - dt * 0.12);
        let budget = SPEED * dt;
        while (budget > 0 && leg < legs.length) {
          const l = legs[leg];
          if (at >= l.length - 1) { leg++; at = 0; if (leg < legs.length) trail.push([]); continue; }
          const next = l[at + 1];
          const d = Math.hypot(next[0] - pos[0], next[1] - pos[1]);
          if (d > 1e-6) heading = Math.atan2(next[1] - pos[1], next[0] - pos[0]);
          budget -= d;
          pos = [...next];
          at++;
          moved.push(pos);
        }
        if (moved.length) trail[trail.length - 1].push(...moved);
        if (leg >= legs.length) { state = 'returning'; backTo = sample([pos, home], 0.05); at = 0; }
      } else if (state === 'returning' && backTo) {
        let budget = SPEED * dt;
        while (budget > 0 && at < backTo.length - 1) {
          const next = backTo[at + 1];
          const d = Math.hypot(next[0] - pos[0], next[1] - pos[1]);
          if (d > 1e-6) heading = Math.atan2(next[1] - pos[1], next[0] - pos[0]);
          budget -= Math.max(d, 1e-3);
          pos = [...next];
          at++;
          moved.push(pos);
        }
        if (at >= backTo.length - 1) { state = 'docked'; heading = Math.atan2(dockOut[1], dockOut[0]); moved = [pos]; }
      } else if (state === 'docked') battery = Math.min(100, battery + dt * 0.6);
      return moved.length > 0;
    },
  };
  return sim;
}
