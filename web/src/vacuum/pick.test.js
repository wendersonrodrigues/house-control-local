import test from 'node:test';
import assert from 'node:assert/strict';
import { calibrate } from './calibrate.js';
import { roomRects, roomAt } from './pick.js';

// The same house as calibrate.test.js: the robot map is mirrored in x and shifted (x' = 20.85 - x, z' = y + 0.4).
const plan = [
  { id: 'sala', name: 'Sala de estar', x: 6.6, z: 0, w: 5.9, d: 4.7 },
  { id: 'office', name: 'Home Office', x: 12.5, z: 0, w: 3.85, d: 3.45 },
  { id: 'passagem', name: 'Passagem', x: 12.5, z: 3.45, w: 3.85, d: 1.25 },
  { id: 'cozinha', name: 'Cozinha', x: 16.35, z: 0, w: 7.5, d: 4.7 },
  { id: 'quarto', name: 'Quarto Stella', x: 6.6, z: 4.7, w: 4.05, d: 3.8 },
  { id: 'circulacao', name: 'Circulação', x: 10.65, z: 4.7, w: 4.3, d: 1.2 },
  { id: 'closet', name: 'Closet', x: 14.95, z: 4.7, w: 4, d: 3.8 },
  { id: 'suite', name: 'Suíte', x: 18.95, z: 4.7, w: 4.9, d: 3.8 },
];
const robot = [
  { id: 1, name: 'Cozinha', bbox: [-2.95, -0.4, 0.3, 4.2] },
  { id: 2, name: 'Sala de jantar', bbox: [0.35, -0.4, 4.4, 4.25] },
  { id: 3, name: 'Home Office', bbox: [4.55, -0.4, 8.3, 3] },
  { id: 4, name: 'Sala de estar', bbox: [8.45, -0.4, 14.35, 4.35] },
  { id: 5, name: 'Corredor', bbox: [4.45, 3.1, 10, 5.6] },
  { id: 6, name: 'Suíte', bbox: [-2.9, 4.45, 1.75, 8.05] },
  { id: 7, name: 'Closet', bbox: [1.75, 4.45, 5.8, 7.45] },
  { id: 8, name: 'Banheiro', bbox: [5.9, 4.5, 8, 7] },
];
const aliases = { 'Sala de jantar': 'cozinha', Cozinha: 'cozinha', Corredor: ['circulacao', 'passagem'] };
const cal = calibrate({ robotRooms: robot, planRooms: plan, aliases });
const pickable = [1, 2, 3, 4, 5, 6, 7]; // no bathroom
const rects = roomRects(robot, pickable, cal.transform);
const at = (x, z, slack) => roomAt(rects, x, z, slack)?.name ?? null;

test('the robot boxes are carried to the plan as rectangles', () => {
  assert.ok(cal.ok);
  assert.equal(rects.length, 7);
  const k = rects.find((r) => r.name === 'Cozinha');
  assert.ok(k.x0 < k.x1 && k.z0 < k.z1);
  // mirrored in x: the robot's x -2.95..0.3 is about the plan's 20.5..23.75
  assert.ok(Math.abs(k.x0 - 20.5) < 0.1 && Math.abs(k.x1 - 23.75) < 0.1, `${k.x0} ${k.x1}`);
});

test('one plan room, two robot rooms: each side answers as its own', () => {
  // the plan's kitchen spans x 16.35..23.85; the robot's Sala de jantar is its west part
  assert.equal(at(22.5, 2), 'Cozinha');
  assert.equal(at(18.5, 2), 'Sala de jantar');
  assert.equal(at(14, 2), 'Home Office');
  assert.equal(at(12, 2), 'Sala de estar');
  assert.equal(at(8, 2), 'Sala de estar');
});

test('a bathroom, and anything outside the cleanable rooms, answers nothing', () => {
  assert.equal(at(14.0, 6.5), null); // the bathroom (robot 5.9..8 x 4.5..7), left out of `pickable`
  assert.equal(at(40, 40), null);
  assert.equal(at(-5, -5), null);
});

test('a wall gap answers only with slack', () => {
  assert.equal(at(23.9, 2), null);
  assert.equal(at(23.9, 2, 0.15), 'Cozinha');
});

test('overlapping boxes: the smaller one wins', () => {
  const r = [
    { id: 'big', name: 'Big', x0: 0, z0: 0, x1: 10, z1: 10 },
    { id: 'small', name: 'Small', x0: 8, z0: 8, x1: 10, z1: 10 },
  ];
  assert.equal(roomAt(r, 9, 9).id, 'small');
  assert.equal(roomAt(r, 2, 2).id, 'big');
});

test('inside beats slack', () => {
  const r = [
    { id: 'a', name: 'A', x0: 0, z0: 0, x1: 5, z1: 5 },
    { id: 'b', name: 'B', x0: 5.05, z0: 0, x1: 6, z1: 1 }, // smaller, but the point is in A
  ];
  assert.equal(roomAt(r, 4.99, 0.5, 0.2).id, 'a');
});

test('robustness: no transform, bad boxes, empty', () => {
  assert.deepEqual(roomRects(robot, pickable, null), []);
  assert.deepEqual(roomRects([{ id: 1, name: 'x', bbox: [1, 2] }, { id: 2, name: 'y' }, null], null, cal.transform), []);
  assert.equal(roomAt([], 1, 1), null);
  assert.equal(roomAt(null, 1, 1), null);
});

test('a turned map (90 degrees) still gives rectangles with the right size', () => {
  const rot = { a: 0, b: -1, c: 3, d: 1, e: 0, f: -2 };
  const [r] = roomRects([{ id: 1, name: 'r', bbox: [0, 0, 4, 2] }], null, rot);
  assert.ok(Math.abs((r.x1 - r.x0) - 2) < 1e-9 && Math.abs((r.z1 - r.z0) - 4) < 1e-9);
  assert.equal(roomAt([r], (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2).id, 1);
});
