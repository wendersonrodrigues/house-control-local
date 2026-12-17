import test from 'node:test';
import assert from 'node:assert/strict';
import { calibrate, applyPoint, groupRooms, norm, wallFacing } from './calibrate.js';

// The plan's rooms (as normalised by config.js: x, z, w, d) and the robot's, as of the map made
// on 27/11/2026. Only bounding boxes: no path, no device ids.
const plan = [
  { id: 'sala', name: 'Sala de estar', x: 6.6, z: 0, w: 5.9, d: 4.7 },
  { id: 'office', name: 'Home Office', x: 12.5, z: 0, w: 3.85, d: 3.45 },
  { id: 'passagem', name: 'Passagem', x: 12.5, z: 3.45, w: 3.85, d: 1.25 },
  { id: 'cozinha', name: 'Cozinha', x: 16.35, z: 0, w: 7.5, d: 4.7 },
  { id: 'quarto', name: 'Quarto Stella', x: 6.6, z: 4.7, w: 4.05, d: 3.8 },
  { id: 'circulacao', name: 'Circulação', x: 10.65, z: 4.7, w: 4.3, d: 1.2 },
  { id: 'closet', name: 'Closet', x: 14.95, z: 4.7, w: 4, d: 3.8 },
  { id: 'suite', name: 'Suíte', x: 18.95, z: 4.7, w: 4.9, d: 3.8 },
  { id: 'corredor', name: 'Corredor', x: 6.6, z: 8.5, w: 17.25, d: 1.3 },
];
const robot = [
  { name: 'Cozinha', bbox: [-2.95, -0.4, 0.3, 4.2] },
  { name: 'Sala de jantar', bbox: [0.35, -0.4, 4.4, 4.25] },
  { name: 'Home Office', bbox: [4.55, -0.4, 8.3, 3] },
  { name: 'Sala de estar', bbox: [8.45, -0.4, 14.35, 4.35] },
  { name: 'Corredor', bbox: [4.45, 3.1, 10, 5.6] },
  { name: 'Suíte', bbox: [-2.9, 4.45, 1.75, 8.05] },
  { name: 'Closet', bbox: [1.75, 4.45, 5.8, 7.45] },
  { name: 'Quarto Stella', bbox: [10.05, 4.55, 14.3, 7.95] },
];
const aliases = { 'Sala de jantar': 'cozinha', Cozinha: 'cozinha', Corredor: ['circulacao', 'passagem'] };
const near = (got, want, tol = 0.2) => assert.ok(Math.abs(got - want) <= tol, `${got} is not within ${tol} of ${want}`);

test('names are compared without case or accents', () => {
  assert.equal(norm('  Suíte  '), 'suite');
  assert.equal(norm('SALA  de   Jantar'), 'sala de jantar');
});

test('rooms group by name and alias', () => {
  const g = groupRooms(robot, plan, aliases);
  const kitchen = g.find((x) => x.plan.some((p) => p.id === 'cozinha'));
  assert.deepEqual(kitchen.robot.map((r) => r.name).sort(), ['Cozinha', 'Sala de jantar']);
  const hall = g.find((x) => x.plan.some((p) => p.id === 'circulacao'));
  assert.deepEqual(hall.plan.map((p) => p.id).sort(), ['circulacao', 'passagem']);
  assert.equal(g.length, 7); // the plan's outdoor "corredor" has no robot room; "Corredor" goes to circulacao + passagem by alias
});

test("today's map: x' = 20.85 - x, z' = y + 0.40", () => {
  const r = calibrate({ robotRooms: robot, planRooms: plan, aliases });
  assert.ok(r.ok, r.reason);
  assert.ok(!r.ambiguous);
  assert.ok(r.rms < 0.3, `rms ${r.rms}`);
  const t = r.transform;
  assert.deepEqual([t.a, t.b, t.d, t.e], [-1, 0, 0, 1]);
  near(t.c, 20.85, 0.1);
  near(t.f, 0.4, 0.1);
  // the closet is only partly mapped by the robot (3 m of its 3.8 m): the worst group, still under half a metre
  for (const g of r.groups) assert.ok(g.residual < 0.5, `${g.name} ${g.residual}`);
  const [cx, cz] = applyPoint(t, 0.015, -0.225); // the charger
  near(cx, 20.84, 0.1);
  near(cz, 0.18, 0.1);
  // the blocked area (the two bathrooms)
  const [x0, z0] = applyPoint(t, 5.82, 5.66);
  const [x1, z1] = applyPoint(t, 10.235, 8.12);
  near(Math.min(x0, x1), 10.6, 0.2); near(Math.max(x0, x1), 15.0, 0.2);
  near(Math.min(z0, z1), 6.06, 0.2); near(Math.max(z0, z1), 8.52, 0.2);
});

test('finds any of the eight orientations from synthetic rooms', () => {
  const rooms = [
    { id: 'a', name: 'A', x: 0, z: 0, w: 4, d: 3 },
    { id: 'b', name: 'B', x: 4, z: 0, w: 2, d: 5 },
    { id: 'c', name: 'C', x: 0, z: 3, w: 4, d: 2 },
  ];
  // a known transform: rotate 90 degrees, mirror, move
  const truth = { a: 0, b: -1, c: 7, d: -1, e: 0, f: 3 };
  const inverse = (px, pz) => { // robot = inverse(plan): solve a*x+b*y+c=px, d*x+e*y+f=pz
    const x = -(pz - truth.f);
    const y = -(px - truth.c);
    return [x, y];
  };
  const robotRooms = rooms.map((r) => {
    const p = [inverse(r.x, r.z), inverse(r.x + r.w, r.z + r.d)];
    return { name: r.name, bbox: [p[0][0], p[0][1], p[1][0], p[1][1]] };
  });
  const r = calibrate({ robotRooms, planRooms: rooms });
  assert.ok(r.ok, r.reason);
  const t = r.transform;
  for (const k of ['a', 'b', 'd', 'e']) assert.equal(t[k], truth[k], k);
  near(t.c, truth.c, 0.01);
  near(t.f, truth.f, 0.01);
  assert.ok(r.rms < 0.01);
});

test('too few rooms in common: no transform', () => {
  const r = calibrate({ robotRooms: [{ name: 'Sala de estar', bbox: [0, 0, 1, 1] }, { name: 'Banheiro novo', bbox: [2, 0, 3, 1] }], planRooms: plan });
  assert.equal(r.ok, false);
});

test('the plan can give the transform', () => {
  const r = calibrate({ robotRooms: [], planRooms: plan, override: { a: -1, b: 0, c: 20, d: 0, e: 1, f: 0.5 } });
  assert.ok(r.ok);
  assert.deepEqual(applyPoint(r.transform, 1, 1), [19, 1.5]);
});

test('the dock faces away from the nearest wall', () => {
  const [cx, cz] = [20.84, 0.18];
  const f = wallFacing(plan, cx, cz);
  assert.deepEqual(f.out, [0, 1]);
  near(f.wall[1], 0, 0.001);
});
