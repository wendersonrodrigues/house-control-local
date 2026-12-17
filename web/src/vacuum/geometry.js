// Flat shapes for the floor, as plain typed arrays (no three.js): the cleaning path as thin lines
// and outlines as thin strips, plus where the dock and the parked robot stand. Points are [x, z]
// in the plan's frame, metres.

/* ---------- the dock and the parked robot ---------- */

export const ROBOT_R = 0.175;   // the X20 Pro is ~35 cm across
export const DOCK_DEPTH = 0.12;
export const DOCK_WIDTH = 0.3;
export const WALL_HALF = 0.05;  // the wall's inner face is half its thickness from the plan's line
const DOCK_GAP = 0.02;          // between the dock's front and the parked robot

// The tall pieces that stand on the floor, as [width, depth] before their rotation (the same sizes
// three/furniture.js builds; `width` is the plan's). Low furniture is left out: the dock may sit
// beside a sofa, never inside a cabinet.
const TALL = {
  kitchen: (i) => [i.width || 3, 0.63], fridge: () => [0.7, 0.68], wardrobe: (i) => [i.width || 1.6, 0.6], bookshelf: (i) => [i.width || 1, 0.32],
};

/** The floor boxes [x0, z0, x1, z1] of the tall pieces of the plan (rotation included). */
export function tallBoxes(furniture) {
  const out = [];
  for (const it of furniture || []) {
    const size = TALL[it.type]?.(it);
    if (!size || !Array.isArray(it.pos) || (it.y || 0) > 0.3) continue;
    const a = ((it.rot || 0) * Math.PI) / 180;
    const c = Math.abs(Math.cos(a));
    const s = Math.abs(Math.sin(a));
    const hx = (c * size[0] + s * size[1]) / 2;
    const hz = (s * size[0] + c * size[1]) / 2;
    out.push([it.pos[0] - hx, it.pos[1] - hz, it.pos[0] + hx, it.pos[1] + hz]);
  }
  return out;
}

/**
 * Where the dock's centre stands: flush against the wall `d` (calibrate.js wallFacing) when the
 * point is close to one, moved `offset` metres along `out` (the plan's `dockOffset`), then
 * pushed out of the tall furniture it would overlap. Returns { x, z }.
 */
export function dockSpot(d, { offset = 0, boxes = [] } = {}) {
  const near = d.distance < 0.8;
  const along = (near ? DOCK_DEPTH / 2 + WALL_HALF : 0) + (Number.isFinite(offset) ? offset : 0);
  let x = (near ? d.wall[0] : d.x) + d.out[0] * along;
  let z = (near ? d.wall[1] : d.z) + d.out[1] * along;
  const alongX = Math.abs(d.out[0]) > 0.5;
  const hx = (alongX ? DOCK_DEPTH : DOCK_WIDTH) / 2;
  const hz = (alongX ? DOCK_WIDTH : DOCK_DEPTH) / 2;
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const [x0, z0, x1, z1] of boxes) {
      if (x + hx <= x0 || x - hx >= x1 || z + hz <= z0 || z - hz >= z1) continue;
      if (alongX) x = d.out[0] > 0 ? x1 + hx + 0.005 : x0 - hx - 0.005;
      else z = d.out[1] > 0 ? z1 + hz + 0.005 : z0 - hz - 0.005;
      moved = true;
    }
    if (!moved) break;
  }
  return { x, z };
}

/** The robot parked on the dock stands in front of it, never over it. */
export function dockedPos(spot, out) {
  const k = DOCK_DEPTH / 2 + ROBOT_R + DOCK_GAP;
  return { x: spot.x + out[0] * k, z: spot.z + out[1] * k, heading: Math.atan2(out[1], out[0]) };
}

const MIN_STEP = 0.03;   // points closer than this to the last kept one are dropped
const SHARP = 0.5;       // a turn sharper than ~60 degrees ends a strip (a miter there would spike)

/**
 * The path as thin lines, like the original app's: one triangle list, every segment a series of
 * strips `width` wide with a uniform alpha (no faded edges: overlapping soft edges add up to
 * blotches), mitred at the joints so a bend is not drawn twice. The last `tail` metres (the
 * newest part) get a higher alpha.
 * Returns { position: Float32Array (xyz), color: Float32Array (rgba), index: Uint32Array }.
 */
export function ribbon(segments, { width = 0.035, y = 0.015, rgb = [0.4, 0.7, 1], alpha = 0.55, tailAlpha = 0.85, tail = 2.5 } = {}) {
  const half = width / 2;
  // total length, to know how far from the end each point is
  let total = 0;
  for (const seg of segments) for (let i = 1; i < seg.length; i++) total += Math.hypot(seg[i][0] - seg[i - 1][0], seg[i][1] - seg[i - 1][1]);
  const pos = [];
  const col = [];
  const idx = [];
  let walked = 0;

  const strip = (pts) => { // pts: [{ x, z, d }] with d the distance from the end of the path
    if (pts.length < 2) return;
    const dirs = [];
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x;
      const dz = pts[i].z - pts[i - 1].z;
      const len = Math.hypot(dx, dz) || 1;
      dirs.push([dx / len, dz / len]);
    }
    const base = pos.length / 3;
    pts.forEach((p, i) => {
      const d1 = dirs[Math.max(0, i - 1)];
      const d2 = dirs[Math.min(dirs.length - 1, i)];
      // the normal to the left of the walking direction, mitred between the two sides
      let nx = -(d1[1] + d2[1]);
      let nz = d1[0] + d2[0];
      const len = Math.hypot(nx, nz) || 1;
      nx /= len; nz /= len;
      const n1 = [-d1[1], d1[0]];
      const k = half / Math.max(0.5, nx * n1[0] + nz * n1[1]);
      const t = p.d >= tail ? 0 : 1 - p.d / tail;
      const a = alpha + (tailAlpha - alpha) * t;
      for (const side of [1, -1]) {
        pos.push(p.x + nx * k * side, y, p.z + nz * k * side);
        col.push(rgb[0], rgb[1], rgb[2], a);
      }
      if (i > 0) {
        const q = base + (i - 1) * 2;
        idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }
    });
  };

  for (const seg of segments) {
    let piece = [];
    let lastKept = null;
    for (let i = 0; i < seg.length; i++) {
      const [x, z] = seg[i];
      if (i > 0) walked += Math.hypot(x - seg[i - 1][0], z - seg[i - 1][1]);
      const last = i === seg.length - 1;
      if (lastKept && !last && Math.hypot(x - lastKept.x, z - lastKept.z) < MIN_STEP) continue;
      const p = { x, z, d: total - walked };
      if (piece.length >= 1) {
        const a = piece[piece.length - 1];
        const b = piece.length >= 2 ? piece[piece.length - 2] : null;
        if (b) {
          const d1 = [a.x - b.x, a.z - b.z];
          const d2 = [p.x - a.x, p.z - a.z];
          const cos = (d1[0] * d2[0] + d1[1] * d2[1]) / ((Math.hypot(...d1) * Math.hypot(...d2)) || 1);
          if (cos < SHARP) { strip(piece); piece = [a]; }
        }
      }
      piece.push(p);
      lastKept = p;
    }
    strip(piece);
  }
  return { position: new Float32Array(pos), color: new Float32Array(col), index: new Uint32Array(idx) };
}

/**
 * Thin lines as flat strips: `lines` is [[x0,z0,x1,z1], ...]; each becomes a quad `width`
 * wide, a little longer at both ends so that the corners of an outline meet.
 * Returns { position: Float32Array, index: Uint32Array }.
 */
export function strokes(lines, { width = 0.05, y = 0.02 } = {}) {
  const pos = [];
  const idx = [];
  for (const [x0, z0, x1, z1] of lines) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    const ux = dx / len;
    const uz = dz / len;
    const h = width / 2;
    const base = pos.length / 3;
    for (const [px, pz, s] of [[x0 - ux * h, z0 - uz * h, 1], [x0 - ux * h, z0 - uz * h, -1], [x1 + ux * h, z1 + uz * h, 1], [x1 + ux * h, z1 + uz * h, -1]]) {
      pos.push(px - uz * h * s, y, pz + ux * h * s);
    }
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  return { position: new Float32Array(pos), index: new Uint32Array(idx) };
}

/** The edges of closed polygons ([[x,z], ...] each) as the lines `strokes` takes. */
export function outlines(polygons) {
  return polygons.flatMap((poly) => poly.map((p, i) => {
    const q = poly[(i + 1) % poly.length];
    return [p[0], p[1], q[0], q[1]];
  }));
}

/** A polygon as a triangle fan: { position, index } (convex shapes: the blocked rectangles). */
export function fill(polygons, { y = 0.012 } = {}) {
  const pos = [];
  const idx = [];
  for (const poly of polygons) {
    const base = pos.length / 3;
    for (const [x, z] of poly) pos.push(x, y, z);
    for (let i = 1; i < poly.length - 1; i++) idx.push(base, base + i, base + i + 1);
  }
  return { position: new Float32Array(pos), index: new Uint32Array(idx) };
}
