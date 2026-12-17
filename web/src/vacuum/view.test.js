import test from 'node:test';
import assert from 'node:assert/strict';
import { roomAt, nearestWall, azimuthFacingWall } from './view.js';

const kitchen = { id: 'k', x: 17, z: 0, w: 6.8, d: 4.5 };

test('the wall nearest the robot', () => {
  assert.deepEqual(nearestWall(kitchen, 20.78, 0.36).out, [0, -1]);
  assert.equal(nearestWall(kitchen, 23.6, 2).side, 'east');
});

test('an indoor room wins over the yard at a point', () => {
  const yard = { id: 'y', outdoor: true, x: 0, z: 0, w: 30, d: 10 };
  assert.equal(roomAt([yard, kitchen], 20, 1).id, 'k');
  assert.equal(roomAt([yard], 5, 1).id, 'y');
  assert.equal(roomAt([kitchen], 0, 0), null);
});

test('the north wall is looked at from the south, as near as the orbit allows', () => {
  const az = azimuthFacingWall([0, -1], 71, 40);
  assert.equal(az, 31);
  assert.ok(Math.cos((az * Math.PI) / 180) > 0.8);
});

test('exact when the orbit reaches it, the inner end when it does not', () => {
  assert.ok(Math.abs(azimuthFacingWall([-1, 0], 71, 40) - 90) < 1e-9); // west wall: camera to the east
  assert.equal(azimuthFacingWall([1, 0], 0, 40), -40);                 // east wall
  assert.equal(azimuthFacingWall([0, 1], 71, 40), 111);                // south wall
});
