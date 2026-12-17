import test from 'node:test';
import assert from 'node:assert/strict';
import { createVacuum, optionPt, cleanable } from './live.js';

// A made-up house and map in the same shapes Home Assistant sends (see calibrate.test.js).
const rooms = [
  { id: 'sala', name: 'Sala de estar', x: 6.6, z: 0, w: 5.9, d: 4.7 },
  { id: 'office', name: 'Home Office', x: 12.5, z: 0, w: 3.85, d: 3.45 },
  { id: 'cozinha', name: 'Cozinha', x: 16.35, z: 0, w: 7.5, d: 4.7 },
  { id: 'quarto', name: 'Quarto Stella', x: 6.6, z: 4.7, w: 4.05, d: 3.8 },
];
const cfg = { id: 'v', name: 'Aspirador', room: 'cozinha', entity: 'vacuum.x', mapEntity: 'camera.x_mapa', battery: 'sensor.x_bat',
  aliases: { 'Sala de jantar': 'cozinha' } };
const map = { maps: [
  { active: false, rooms: [], path: [[9, 9]] },
  { active: true,
    rooms: [
      { id: 1, name: 'Cozinha', bbox: [-2.95, -0.4, 0.3, 4.2] }, { id: 2, name: 'Sala de jantar', bbox: [0.35, -0.4, 4.4, 4.25] },
      { id: 3, name: 'Home Office', bbox: [4.55, -0.4, 8.3, 3] }, { id: 4, name: 'Sala de estar', bbox: [8.45, -0.4, 14.35, 4.35] },
      { id: 5, name: 'Quarto Stella', bbox: [10.05, 4.55, 14.3, 7.95] },
    ],
    path_segments: [[[0, 0], [1, 0], [2, 0]], [[2, 1], [3, 1]]], path: [],
    charger: { x: 0.015, y: -0.225 }, vacuum: { x: 0.016, y: -0.045 },
    no_go: [[5.82, 8.12, 5.82, 5.66, 10.235, 5.66, 10.235, 8.12]], no_mop: [], walls: [[1, 1, 2, 1]] },
] };

/** A stand-in for the line to Home Assistant. */
function fakeLine(initial) {
  const states = new Map(Object.entries(initial));
  const calls = [];
  let push = null;
  const line = {
    calls, mapFetches: 0,
    call: async (msg) => { calls.push(msg); return msg.type === 'get_states' ? [...states.values()] : null; },
    subscribe: async (msg, fn) => { push = fn; return () => {}; },
    api: async (path) => { line.mapFetches++; assert.equal(path, 'xiaomi_vac/map/vacuum.x'); return map; },
    set(id, s) { states.set(id, s); push({ data: { new_state: s } }); },
  };
  return { line, access: { available: true, use: async () => line, release() {} } };
}
const st = (entity_id, state, attributes = {}) => ({ entity_id, state, attributes });
const tick = () => new Promise((r) => setTimeout(r, 20));

test('reads the states and the map, in the plan frame', async () => {
  const { line, access } = fakeLine({
    'vacuum.x': st('vacuum.x', 'docked', { battery_level: 87 }),
    'camera.x_mapa': st('camera.x_mapa', 'idle', { vacuum_position: { x: 16, y: -45, a: 90 } }), // mm and degrees
  });
  const v = createVacuum({ config: { vacuums: [cfg], rooms }, access });
  const stop = v.run();
  await tick();
  const m = v.get('v');
  assert.equal(m.state, 'docked');
  assert.equal(m.battery, 87);
  assert.equal(m.calibrated, true);
  assert.equal(line.mapFetches, 1);
  assert.ok(Math.abs(m.dock.x - 20.8) < 0.15 && Math.abs(m.dock.z - 0.175) < 0.15, JSON.stringify(m.dock));
  assert.ok(Math.abs(m.pos.x - 20.8) < 0.15 && Math.abs(m.pos.z - 0.355) < 0.15, JSON.stringify(m.pos));
  assert.equal(m.path.length, 2); // the segments stay apart
  assert.equal(m.noGo.length, 1);
  assert.ok(m.noGo[0].every(([x, z]) => x > 10 && x < 15.2 && z > 5.9 && z < 8.7));
  assert.equal(m.walls.length, 1);
  assert.equal(m.overlay, false); // docked: hidden unless asked
  stop();
});

test('the path and the blocked areas show while it works, and go back to the manual choice', async () => {
  const { line, access } = fakeLine({
    'vacuum.x': st('vacuum.x', 'docked'),
    'camera.x_mapa': st('camera.x_mapa', 'idle', { vacuum_position: { x: 16, y: -45 } }),
  });
  const v = createVacuum({ config: { vacuums: [cfg], rooms }, access });
  const seen = [];
  v.on((c) => seen.push(`${c.what}:${c.model.overlay}`));
  const stop = v.run();
  await tick();
  for (const [state, overlay] of [['cleaning', true], ['paused', true], ['returning', true], ['docked', false], ['error', false], ['idle', false]]) {
    line.set('vacuum.x', st('vacuum.x', state));
    assert.equal(v.get('v').overlay, overlay, state);
  }
  // a manual "on" stays through a cleaning and after it
  v.setManual('v', true);
  assert.equal(v.get('v').overlay, true);
  line.set('vacuum.x', st('vacuum.x', 'cleaning'));
  line.set('vacuum.x', st('vacuum.x', 'docked'));
  assert.equal(v.get('v').overlay, true);
  v.setManual('v', false);
  assert.equal(v.get('v').overlay, false);
  assert.ok(seen.length > 0);
  stop();
});

test('starting a cleaning reads the map at once', async () => {
  const { line, access } = fakeLine({ 'vacuum.x': st('vacuum.x', 'docked') });
  const v = createVacuum({ config: { vacuums: [cfg], rooms }, access });
  const stop = v.run();
  await tick();
  const before = line.mapFetches;
  line.set('vacuum.x', st('vacuum.x', 'cleaning'));
  await tick();
  assert.equal(line.mapFetches, before + 1);
  stop();
});

test('docked, the robot stands in front of the dock, shifted by dockOffset', async () => {
  const run = async (extra, furniture = []) => {
    const { access } = fakeLine({
      'vacuum.x': st('vacuum.x', 'docked'),
      'camera.x_mapa': st('camera.x_mapa', 'idle', { vacuum_position: { x: 16, y: -45, a: 90 } }),
    });
    const v = createVacuum({ config: { vacuums: [{ ...cfg, ...extra }], rooms, furniture }, access });
    const stop = v.run();
    await tick();
    const m = v.get('v');
    stop();
    return m;
  };
  const m = await run({});
  const gap = Math.hypot(m.pos.x - m.dock.spot.x, m.pos.z - m.dock.spot.z);
  assert.ok(Math.abs(gap - (0.06 + 0.175 + 0.02)) < 1e-9, String(gap)); // never over the base
  const moved = await run({ dockOffset: 0.1 });
  assert.ok(Math.abs(moved.pos.z - m.pos.z - 0.1) < 1e-9);
  // a tall cabinet against that wall pushes the dock and the robot out
  const cab = await run({}, [{ type: 'kitchen', pos: [m.dock.x, 0.3], width: 2 }]);
  assert.ok(cab.dock.spot.z - 0.06 >= 0.3 + 0.315 - 1e-9);
});

test('the buttons call the vacuum services', async () => {
  const { line, access } = fakeLine({ 'vacuum.x': st('vacuum.x', 'docked') });
  const v = createVacuum({ config: { vacuums: [cfg], rooms }, access });
  const stop = v.run();
  await tick();
  await v.command('v', 'start');
  await v.command('v', 'pause');
  await v.command('v', 'return');
  const sent = line.calls.filter((c) => c.type === 'call_service');
  assert.deepEqual(sent.map((c) => c.service), ['start', 'pause', 'return_to_base']);
  assert.ok(sent.every((c) => c.domain === 'vacuum' && c.service_data.entity_id === 'vacuum.x'));
  stop();
});

test('a map that does not match the plan hides everything', async () => {
  const { access } = fakeLine({ 'vacuum.x': st('vacuum.x', 'cleaning') });
  const v = createVacuum({ config: { vacuums: [{ ...cfg, aliases: {} }], rooms: [{ id: 'x', name: 'Outro', x: 0, z: 0, w: 1, d: 1 }] }, access });
  const warn = console.warn;
  const warnings = [];
  console.warn = (...a) => warnings.push(a.join(' '));
  try {
    const stop = v.run();
    await tick();
    assert.equal(v.get('v').calibrated, false);
    assert.equal(v.get('v').pos, null);
    assert.ok(warnings.some((w) => /calibra/.test(w)));
    stop();
  } finally { console.warn = warn; }
});

test('the demo plays without Home Assistant', async () => {
  const v = createVacuum({ config: { vacuums: [{ ...cfg, room: 'cozinha' }], rooms }, demo: true });
  const stop = v.run();
  const m = v.get('v');
  assert.equal(m.calibrated, true);
  assert.equal(m.state, 'docked');
  await v.command('v', 'start');
  assert.equal(m.state, 'cleaning');
  assert.equal(m.overlay, true);
  stop();
});

const full = { ...cfg, fan: 'select.fan', water: 'select.water', mode: 'select.mode', sweep: 'select.sweep',
  consumables: [{ entity: 'sensor.brush', label: 'Escova principal', icon: 'brush' }, { entity: 'sensor.filter', label: 'Filtro' }] };
const withExtras = () => fakeLine({
  'vacuum.x': st('vacuum.x', 'docked'),
  'select.fan': st('select.fan', 'standard', { options: ['quiet', 'standard', 'turbo'] }),
  'select.water': st('select.water', 'medium_water_level', { options: ['low_water_level', 'medium_water_level'] }),
  'sensor.brush': st('sensor.brush', '17'),
  'sensor.filter': st('sensor.filter', 'unavailable'),
});
const mapRooms = [{ id: 3, name: 'Cozinha' }, { id: 4, name: 'Banheiro Social' }, { id: 7, name: 'Home Office' }];

test('the selects and the consumables are read, and missing ones are left out', async () => {
  const { access } = withExtras();
  const v = createVacuum({ config: { vacuums: [full], rooms }, access });
  const stop = v.run();
  await tick();
  const m = v.get('v');
  assert.deepEqual(Object.keys(m.selects), ['fan', 'water']); // mode and sweep have no state: absent
  assert.equal(m.selects.fan.value, 'standard');
  assert.deepEqual(m.selects.fan.options, ['quiet', 'standard', 'turbo']);
  assert.deepEqual(m.consumables.map((c) => c.percent), [17, null]);
  stop();
});

test('select, locate and cleanRooms call the right services', async () => {
  const { line, access } = withExtras();
  const v = createVacuum({ config: { vacuums: [full], rooms }, access });
  const stop = v.run();
  await tick();
  await v.select('v', 'fan', 'turbo');
  await v.select('v', 'fan', 'standard'); // already the current one: nothing sent
  await v.select('v', 'fan', 'nope');     // not an option: nothing sent
  await v.command('v', 'locate');
  const m = v.get('v');
  m.rooms = cleanable(mapRooms);
  v.selection.set('v', [3, 7, 99]); // 99 is not a room of the current map
  assert.deepEqual(v.selection.get('v'), [3, 7]);
  await v.cleanRooms('v');
  const sent = line.calls.filter((c) => c.type === 'call_service');
  assert.deepEqual(sent.map((c) => `${c.domain}.${c.service}`), ['select.select_option', 'vacuum.locate', 'xiaomi_vac.clean_segment']);
  assert.deepEqual(sent[0].service_data, { entity_id: 'select.fan', option: 'turbo' });
  assert.deepEqual(sent[2].service_data, { entity_id: 'vacuum.x', segments: [3, 7] });
  stop();
});

test('the rooms come from the current map, without the bathrooms; the selection follows the map', async () => {
  const { access } = fakeLine({ 'vacuum.x': st('vacuum.x', 'docked') });
  const v = createVacuum({ config: { vacuums: [cfg], rooms }, access });
  const stop = v.run();
  await tick();
  const m = v.get('v');
  assert.deepEqual(m.rooms.map((r) => r.name), ['Cozinha', 'Sala de jantar', 'Home Office', 'Sala de estar', 'Quarto Stella']);
  const heard = [];
  v.selection.on((e) => heard.push(e.ids.join(',')));
  const first = m.rooms[0].id;
  v.selection.toggle('v', first);
  v.selection.toggle('v', first);
  assert.deepEqual(heard, [String(first), '']);
  stop();
  assert.deepEqual(cleanable(mapRooms).map((r) => r.id), [3, 7]);
});

test('option names are shown in Portuguese, the raw value stays', () => {
  assert.equal(optionPt('mode_quiet'), 'Silencioso');
  assert.equal(optionPt('High-Water-Level'), 'Nível alto');
  assert.equal(optionPt('some_new_thing'), 'Some new thing');
  assert.equal(optionPt('medium_water_level'), 'Nível médio');
  assert.equal(optionPt('sweep_and_mop'), 'Aspirar e passar pano');
});

test('the demo has selects, consumables and rooms to pick', async () => {
  const v = createVacuum({ config: { vacuums: [{ ...cfg, room: 'cozinha' }], rooms }, demo: true });
  const stop = v.run();
  const m = v.get('v');
  assert.equal(Object.keys(m.selects).length, 4);
  assert.equal(m.consumables.length, 5);
  assert.ok(m.rooms.length > 0);
  await v.select('v', 'fan', 'full_speed');
  assert.equal(m.selects.fan.value, 'full_speed');
  assert.deepEqual(Object.keys(m.selects).sort(), ['fan', 'mode', 'route', 'water']);
  assert.equal(Object.keys(m.station).length, 5); // the dock's buttons, made up
  assert.equal(await v.press('v', 'wash'), 'demo'); // nothing is sent in the demo
  v.selection.set('v', [m.rooms[0].id]);
  await v.cleanRooms('v');
  assert.equal(m.state, 'cleaning');
  stop();
});

test('the dock buttons: unavailable ones cannot be pressed; the rest call button.press', async () => {
  const withStation = { ...full, station: { empty: 'button.empty', wash: 'button.wash' } };
  const { line, access } = fakeLine({
    'vacuum.x': st('vacuum.x', 'docked'),
    'button.empty': st('button.empty', 'unavailable'),
    'button.wash': st('button.wash', 'unknown'),
  });
  const v = createVacuum({ config: { vacuums: [withStation], rooms }, access });
  const stop = v.run();
  await tick();
  const m = v.get('v');
  assert.equal(m.station.empty.available, false);
  assert.equal(m.station.wash.available, true);
  assert.equal(await v.press('v', 'empty'), null);
  assert.equal(await v.press('v', 'wash'), 'sent');
  const sent = line.calls.filter((c) => c.type === 'call_service');
  assert.deepEqual(sent.map((c) => [c.domain, c.service, c.service_data.entity_id]), [['button', 'press', 'button.wash']]);
  stop();
});
