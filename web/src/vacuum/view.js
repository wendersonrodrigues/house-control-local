// Where to look at the robot from: pure helpers, no three.js. The robot usually rests against a
// wall; the camera must be on the room's side of it (the wall behind the robot), never beyond it.

const rad = (d) => (d * Math.PI) / 180;
const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180; // to (-180, 180]

/** The room (x, z, w, d in metres) the point is in, else null. Outdoor areas lose to indoor ones. */
export function roomAt(rooms, x, z) {
  const hit = rooms.filter((r) => x >= r.x && x <= r.x + r.w && z >= r.z && z <= r.z + r.d);
  return hit.find((r) => !r.outdoor) || hit[0] || null;
}

/** The side of the rect nearest the point: its outward normal on the plan (x east, z south). */
export function nearestWall(rect, x, z) {
  const sides = [
    { side: 'west', dist: x - rect.x, out: [-1, 0] },
    { side: 'east', dist: rect.x + rect.w - x, out: [1, 0] },
    { side: 'north', dist: z - rect.z, out: [0, -1] },
    { side: 'south', dist: rect.z + rect.d - z, out: [0, 1] },
  ];
  return sides.reduce((a, b) => (b.dist < a.dist ? b : a));
}

/**
 * Camera azimuth (degrees, same convention as the plan's camera: the camera sits at
 * (sin az, cos az) from what it looks at) that looks toward `out`'s wall from inside the room,
 * within baseAz ± orbit. When the orbit cannot reach it, the end that leaves the camera least
 * on the wrong side of the wall.
 */
export function azimuthFacingWall(out, baseAz, orbit) {
  const ideal = (Math.atan2(-out[0], -out[1]) * 180) / Math.PI; // camera straight inside the room
  const diff = wrap(ideal - baseAz);
  if (Math.abs(diff) <= orbit) return baseAz + diff;
  const outside = (az) => out[0] * Math.sin(rad(az)) + out[1] * Math.cos(rad(az)); // > 0: beyond the wall
  const lo = baseAz - orbit;
  const hi = baseAz + orbit;
  return outside(lo) <= outside(hi) ? lo : hi;
}
