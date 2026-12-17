// Picking the robot's rooms on the model: which of the robot's rooms is under a point of the
// plan. Pure maths, no DOM and no three.js (tested with `node --test`).
//
// The robot's rooms are known by their bounding boxes (live.js keeps only those). The calibration
// is one of the 8 axis-aligned orientations plus a shift (calibrate.js), so a robot box is still
// an axis-aligned rectangle in the plan's frame: the boxes are carried over to the plan once
// (`roomRects`) and a point is tested against them (`roomAt`), with no inverse transform per tap.
// The rectangles are the robot's own rooms, not the plan's: a plan room may hold two of them
// (kitchen = Cozinha + Sala de jantar), and each answers on its own.
import { applyPoint } from './calibrate.js';

/**
 * The robot's rooms as rectangles of the plan: [{ id, name, x0, z0, x1, z1 }] (x0 < x1, z0 < z1).
 * `rooms`: the map's rooms ({ id, name, bbox: [x0, y0, x1, y1] }); `pickable`: the ids that may be
 * picked (the cleanable ones: no bathrooms); `T`: the calibration's transform {a,b,c,d,e,f}.
 */
export function roomRects(rooms, pickable, T) {
  if (!T) return [];
  const ok = pickable ? new Set(pickable) : null;
  const out = [];
  for (const r of rooms || []) {
    if (!r || r.id == null || (ok && !ok.has(r.id))) continue;
    if (!Array.isArray(r.bbox) || r.bbox.length !== 4 || !r.bbox.every(Number.isFinite)) continue;
    const [ax, az] = applyPoint(T, r.bbox[0], r.bbox[1]);
    const [bx, bz] = applyPoint(T, r.bbox[2], r.bbox[3]);
    out.push({ id: r.id, name: r.name, x0: Math.min(ax, bx), z0: Math.min(az, bz), x1: Math.max(ax, bx), z1: Math.max(az, bz) });
  }
  return out;
}

/**
 * The robot's room at the plan's point (x, z), or null. Where boxes overlap (a big room's box
 * also covers a corner of its neighbour) the smallest one wins, since the smaller box is the
 * more specific answer; `slack` (metres) widens every box a little, to catch a tap on the thin
 * gap where two robot rooms nearly meet.
 */
export function roomAt(rects, x, z, slack = 0) {
  let best = null;
  let bestArea = Infinity;
  for (const r of rects || []) {
    if (x < r.x0 - slack || x > r.x1 + slack || z < r.z0 - slack || z > r.z1 + slack) continue;
    const inside = x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
    // a point really inside beats one only caught by the slack
    const area = (r.x1 - r.x0) * (r.z1 - r.z0) + (inside ? 0 : 1e6);
    if (area < bestArea) { best = r; bestArea = area; }
  }
  return best;
}
