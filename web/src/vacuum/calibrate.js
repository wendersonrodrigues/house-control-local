// Robot map frame -> plan frame. Pure maths, no DOM and no three.js (tested with `node --test`).
//
// The vacuum draws its map in its own frame (metres, any orientation, possibly mirrored) and
// redoing the map changes it, so the frame is worked out again from what both sides know: the
// rooms. Robot rooms are matched to plan rooms by name (plus the plan's aliases); the matched
// rooms form groups (a robot room may cover several plan rooms and the other way round) and each
// group has a bounding box on both sides.
//
// The fit: both frames are in metres, so the transform is a rigid one with reflection allowed:
// one of the 8 axis-aligned orientations (the dihedral group D4: 4 rotations x mirrored or not,
// the only ones a floor plan and a robot map can differ by) plus a translation. For each
// orientation the robot boxes are turned, their corners paired with the plan boxes' corners
// (min with min, max with max) and the translation that fits best (the median of the corner differences, robust to a room the
// robot mapped only in part) is taken; the orientation with the smallest residual wins. This avoids the pitfalls
// of a free 6-parameter affine fit on a handful of boxes that only roughly agree (walls make
// plan rooms a bit larger than the robot's), which could shear or rescale the map. An explicit
// `transform` on the plan ({a,b,c,d,e,f}: x' = a*x + b*y + c, z' = d*x + e*y + f) replaces the fit.

/** Lower case, no accents, single spaces: "Sala de Jantar " and "sala de jantar" are the same. */
export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');

const D4 = [];
for (const flip of [1, -1]) {
  for (let k = 0; k < 4; k++) {
    const c = Math.round(Math.cos((k * Math.PI) / 2));
    const s = Math.round(Math.sin((k * Math.PI) / 2));
    // rotation by k quarter turns, optionally after mirroring x
    D4.push({ a: c * flip + 0, b: -s + 0, d: s * flip + 0, e: c + 0 }); // + 0: no negative zeros
  }
}

/** [x0, y0, x1, y1] with the corners in order, whatever order it came in. */
const box = (b) => [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])];
const union = (boxes) => boxes.reduce((u, b) => [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.max(u[2], b[2]), Math.max(u[3], b[3])],
  [Infinity, Infinity, -Infinity, -Infinity]);
const corners = (b) => [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]];
const median = (v) => { const s = [...v].sort((a, b) => a - b); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const planBox = (r) => [r.x, r.z, r.x + r.w, r.z + r.d];

/**
 * Pairs robot rooms with plan rooms. `aliases`: { "Robot room name": "plan id" | ["plan id", ...] }.
 * Without an alias a robot room matches the plan room of the same name (or id). Rooms linked
 * by any pairing end up in the same group. Returns [{ robot: [rooms], plan: [rooms] }].
 */
export function groupRooms(robotRooms, planRooms, aliases = {}) {
  const alias = new Map(Object.entries(aliases || {}).map(([k, v]) => [norm(k), [].concat(v).map(norm)]));
  const planBy = new Map();
  for (const p of planRooms) { planBy.set(norm(p.id), p); planBy.set(norm(p.name), p); }
  const edges = []; // [robot index, plan room]
  robotRooms.forEach((r, i) => {
    const key = norm(r.name);
    const targets = alias.get(key) || [key];
    for (const t of targets) if (planBy.has(t)) edges.push([i, planBy.get(t)]);
  });
  // connected components of the robot-room / plan-room graph
  const groups = [];
  const seenRobot = new Set();
  for (const [i0] of edges) {
    if (seenRobot.has(i0)) continue;
    const robot = new Set([i0]);
    const plan = new Set();
    for (let grew = true; grew;) {
      grew = false;
      for (const [i, p] of edges) {
        if (robot.has(i) && !plan.has(p)) { plan.add(p); grew = true; }
        if (plan.has(p) && !robot.has(i)) { robot.add(i); grew = true; }
      }
    }
    for (const i of robot) seenRobot.add(i);
    groups.push({ robot: [...robot].map((i) => robotRooms[i]), plan: [...plan] });
  }
  return groups;
}

/** Applies a transform {a,b,c,d,e,f} to a point: [x, y] -> [x', z']. */
export function applyPoint(t, x, y) {
  return [t.a * x + t.b * y + t.c, t.d * x + t.e * y + t.f];
}
/** Only the turning part (a direction, no translation). */
export function applyDir(t, x, y) {
  return [t.a * x + t.b * y, t.d * x + t.e * y];
}

/**
 * The transform from the robot's map to the plan. `robotRooms`: [{ name, bbox: [x0,y0,x1,y1] }];
 * `planRooms`: [{ id, name, x, z, w, d }]. Returns
 * { ok, transform, groups: [{ name, residual }], rms, ambiguous, reason }.
 */
export function calibrate({ robotRooms = [], planRooms = [], aliases = {}, override = null, maxRms = 1.2 } = {}) {
  if (override && ['a', 'b', 'c', 'd', 'e', 'f'].every((k) => Number.isFinite(override[k]))) {
    const { a, b, c, d, e, f } = override;
    return { ok: true, transform: { a, b, c, d, e, f }, groups: [], rms: 0, ambiguous: false, override: true };
  }
  const usable = robotRooms.filter((r) => Array.isArray(r.bbox) && r.bbox.length === 4 && r.bbox.every(Number.isFinite));
  const groups = groupRooms(usable, planRooms, aliases).map((g) => ({
    name: g.plan.map((p) => p.id).join('+'),
    robot: union(g.robot.map((r) => box(r.bbox))),
    plan: union(g.plan.map(planBox)),
  }));
  if (groups.length < 2) return { ok: false, reason: `só ${groups.length} grupo(s) de cômodos em comum com a planta (precisa de 2)`, groups: [] };

  const fits = D4.map((m) => {
    // the robot boxes turned by m are boxes again: their corners pair with the plan boxes'
    const pairs = [];
    groups.forEach((g, gi) => {
      const turned = corners(g.robot).map(([x, y]) => [m.a * x + m.b * y, m.d * x + m.e * y]);
      const tb = [Math.min(...turned.map((p) => p[0])), Math.min(...turned.map((p) => p[1])),
        Math.max(...turned.map((p) => p[0])), Math.max(...turned.map((p) => p[1]))];
      const to = corners(g.plan);
      corners(tb).forEach((p, k) => pairs.push({ gi, from: p, to: to[k] }));
    });
    const n = pairs.length;
    // the median, not the mean: a room the robot only partly mapped (a closet it did not enter
    // all the way) must not drag the whole map
    const tx = median(pairs.map((p) => p.to[0] - p.from[0]));
    const tz = median(pairs.map((p) => p.to[1] - p.from[1]));
    const sq = new Array(groups.length).fill(0);
    let sum = 0;
    for (const p of pairs) {
      const e2 = (p.from[0] + tx - p.to[0]) ** 2 + (p.from[1] + tz - p.to[1]) ** 2;
      sum += e2;
      sq[p.gi] += e2 / 4;
    }
    return { m, tx, tz, rms: Math.sqrt(sum / n), err: sq.map(Math.sqrt) };
  }).sort((p, q) => p.rms - q.rms);

  const best = fits[0];
  const ambiguous = fits[1].rms < best.rms * 1.2 + 0.05;
  const result = {
    ok: best.rms <= maxRms,
    transform: { a: best.m.a, b: best.m.b, c: best.tx, d: best.m.d, e: best.m.e, f: best.tz },
    groups: groups.map((g, i) => ({ name: g.name, residual: best.err[i] })),
    rms: best.rms,
    ambiguous,
  };
  if (!result.ok) result.reason = `os cômodos não batem com a planta (erro de ${best.rms.toFixed(2)} m)`;
  return result;
}

/**
 * Which way the front of something against a wall faces: the unit vector (x, z) away from the
 * nearest edge of the room that contains (or is nearest to) the point, plus the point on that
 * wall. Used to turn the dock to face the room.
 */
export function wallFacing(planRooms, x, z) {
  let room = planRooms.find((r) => x >= r.x && x <= r.x + r.w && z >= r.z && z <= r.z + r.d);
  if (!room) {
    let best = Infinity;
    for (const r of planRooms) {
      const dx = Math.max(r.x - x, 0, x - (r.x + r.w));
      const dz = Math.max(r.z - z, 0, z - (r.z + r.d));
      if (dx * dx + dz * dz < best) { best = dx * dx + dz * dz; room = r; }
    }
  }
  if (!room) return { out: [0, 1], wall: [x, z], distance: Infinity };
  const edges = [
    { d: Math.abs(z - room.z), out: [0, 1], wall: [x, room.z] },
    { d: Math.abs(room.z + room.d - z), out: [0, -1], wall: [x, room.z + room.d] },
    { d: Math.abs(x - room.x), out: [1, 0], wall: [room.x, z] },
    { d: Math.abs(room.x + room.w - x), out: [-1, 0], wall: [room.x + room.w, z] },
  ].sort((p, q) => p.d - q.d);
  return { out: edges[0].out, wall: edges[0].wall, distance: edges[0].d };
}
