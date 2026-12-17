import test from 'node:test';
import assert from 'node:assert/strict';
import { ribbon, strokes, fill, outlines, dockSpot, dockedPos, tallBoxes, DOCK_DEPTH, ROBOT_R } from './geometry.js';

test('a straight segment is one strip of the right width', () => {
  const r = ribbon([[[0, 0], [1, 0], [2, 0]]], { width: 0.3 });
  assert.equal(r.position.length / 3, 6); // two vertices across, three points
  assert.equal(r.index.length, 12);
  const zs = [...r.position].filter((_, i) => i % 3 === 2);
  assert.ok(Math.abs(Math.max(...zs) - Math.min(...zs) - 0.3) < 1e-6);
});

test('a right-angle turn ends the strip: no spike', () => {
  const r = ribbon([[[0, 0], [1, 0], [1, 1]]], { width: 0.3 });
  const xs = [...r.position].filter((_, i) => i % 3 === 0);
  assert.ok(Math.max(...xs) < 1.2 && Math.min(...xs) > -0.01);
});

test('segments are not joined to each other', () => {
  const r = ribbon([[[0, 0], [1, 0]], [[0, 2], [1, 2]]]);
  assert.equal(r.index.length, 12); // two separate strips (a segment of two points: 2 triangles), nothing between them
});

test('the newest part is more opaque', () => {
  const r = ribbon([[[0, 0], [10, 0]]], { alpha: 0.4, tailAlpha: 0.8, tail: 2 });
  // the first and the last point (two vertices each, rgba)
  assert.ok(Math.abs(r.color[3] - 0.4) < 1e-6);
  assert.ok(r.color[r.color.length - 1] > 0.79);
});

test('empty input gives empty arrays', () => {
  assert.equal(ribbon([]).index.length, 0);
  assert.equal(strokes([]).index.length, 0);
});

test('outlines and fills of a rectangle', () => {
  const rect = [[0, 0], [2, 0], [2, 1], [0, 1]];
  assert.equal(outlines([rect]).length, 4);
  assert.equal(strokes(outlines([rect])).index.length, 24);
  assert.equal(fill([rect]).index.length, 6);
});

test('the path is a thin line of one uniform alpha', () => {
  const r = ribbon([[[0, 0], [1, 0], [2, 0]]], { alpha: 0.5, tailAlpha: 0.5 });
  const zs = [...r.position].filter((_, i) => i % 3 === 2);
  assert.ok(Math.max(...zs) - Math.min(...zs) < 0.05);
  const alphas = new Set([...r.color].filter((_, i) => i % 4 === 3));
  assert.equal(alphas.size, 1); // no faded edges
});

test('the dock stands flush against the wall, then clear of tall furniture', () => {
  const d = { x: 5, z: 0.3, out: [0, 1], wall: [5, 0], distance: 0.3 };
  const flush = dockSpot(d);
  assert.ok(Math.abs(flush.z - (DOCK_DEPTH / 2 + 0.05)) < 1e-9 && flush.x === 5);
  // a wardrobe 0.6 deep against the same wall (centre z 0.3)
  const boxes = tallBoxes([{ type: 'wardrobe', pos: [5, 0.3], width: 2 }, { type: 'sofa', pos: [5, 0.3] }]);
  assert.equal(boxes.length, 1); // low furniture is ignored
  const clear = dockSpot(d, { boxes });
  assert.ok(clear.z - DOCK_DEPTH / 2 >= 0.6 - 1e-9);
  assert.ok(Math.abs(dockSpot(d, { offset: 0.1 }).z - (flush.z + 0.1)) < 1e-9);
  // a wardrobe turned a quarter: its box is deep along x
  const [b] = tallBoxes([{ type: 'wardrobe', pos: [0, 0], width: 2, rot: 90 }]);
  assert.ok(Math.abs(b[2] - b[0] - 0.6) < 1e-9 && Math.abs(b[3] - b[1] - 2) < 1e-9);
});

test('the parked robot stands in front of the dock, not over it', () => {
  const p = dockedPos({ x: 10, z: 2 }, [-1, 0]);
  assert.ok(Math.abs(p.x - (10 - (DOCK_DEPTH / 2 + ROBOT_R + 0.02))) < 1e-9 && p.z === 2);
  assert.ok(Math.abs(Math.abs(p.heading) - Math.PI) < 1e-9);
});
