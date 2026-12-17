import test from 'node:test';
import assert from 'node:assert/strict';
import { optionPt } from './live.js';
import {
  MODE_SECTIONS, normalizeStation, normalizeSelect, changes, modesSummary, areaSummary, startPlan,
  lowestWear, stationSummary, batteryIcon, optionIcon,
} from './summary.js';

const sel = (value, options) => ({ value, options });
const selects = {
  mode: sel('sweep_before_mopping', ['sweep', 'mop', 'sweep_mop', 'sweep_before_mopping']),
  fan: sel('strong', ['silent', 'basic', 'strong', 'full_speed']),
  water: sel('level3', ['off', 'level1', 'level2', 'level3']),
  route: sel('daily', ['quick', 'daily', 'careful']),
};

test('the options are in Portuguese, as in the Xiaomi app', () => {
  assert.deepEqual(['sweep', 'sweep_mop', 'sweep_before_mopping', 'mop'].map(optionPt),
    ['Aspirando', 'Aspirando e esfregando', 'Aspirar antes de esfregar', 'Esfregando']);
  assert.deepEqual(['silent', 'basic', 'strong', 'full_speed'].map(optionPt), ['Silencioso', 'Padrão', 'Intenso', 'Turbo']);
  assert.deepEqual(['off', 'level1', 'level2', 'level3'].map(optionPt), ['Desligada', 'Nível 1', 'Nível 2', 'Nível 3']);
  assert.deepEqual(['quick', 'daily', 'careful'].map(optionPt), ['Rápido', 'Padrão', 'Profunda']);
});

test('every real option has an icon of its own; an unknown one takes the section icon', () => {
  for (const s of Object.values(selects)) for (const o of s.options) assert.ok(optionIcon(o, null), o);
  assert.equal(optionIcon('whatever', 'fan'), 'fan');
});

test('modesSummary joins what is chosen, section by section', () => {
  assert.equal(modesSummary(selects, optionPt), 'Aspirar antes de esfregar · Intenso · Nível 3 · Padrão');
  assert.equal(modesSummary({ fan: selects.fan }, optionPt), 'Intenso');
  assert.equal(modesSummary({}, optionPt), '');
  assert.deepEqual(MODE_SECTIONS.map(([k]) => k), ['mode', 'fan', 'water', 'route']);
});

test('changes keeps only the picks that differ and exist', () => {
  assert.deepEqual(changes(selects, { fan: 'silent', water: 'level3', mode: 'nope', route: 'quick' }), [['fan', 'silent'], ['route', 'quick']]);
  assert.deepEqual(changes(selects, {}), []);
  assert.deepEqual(changes({}, { fan: 'silent' }), []);
});

const rooms = [{ id: 1, name: 'Cozinha' }, { id: 2, name: 'Sala' }, { id: 3, name: 'Home Office' }];
test('areaSummary: the whole house, the rooms by name, or a count', () => {
  assert.equal(areaSummary('all', rooms, [1]), 'Casa inteira');
  assert.equal(areaSummary('rooms', rooms, []), 'Escolher cômodos');
  assert.equal(areaSummary('rooms', rooms, [1, 2]), 'Cozinha, Sala');
  assert.equal(areaSummary('rooms', rooms, [1, 2, 3]), '3 cômodos');
  assert.equal(areaSummary('rooms', rooms, [3]), 'Home Office');
});

test('startPlan: what Iniciar does for the chosen area', () => {
  assert.deepEqual(startPlan('all', rooms, [1]), { kind: 'all' });
  assert.deepEqual(startPlan('rooms', rooms, []), { kind: 'pick' });
  assert.deepEqual(startPlan('rooms', rooms, [2, 9]), { kind: 'rooms', ids: [2] }); // 9 is gone from the map
});

test('station: only button entities, only the known keys', () => {
  assert.deepEqual(normalizeStation({ empty: 'button.a', wash: 'switch.b', dry: 'button.c', junk: 'button.d', dryStop: 5 }), { empty: 'button.a', dry: 'button.c' });
  assert.deepEqual(normalizeStation(null), {});
  assert.deepEqual(normalizeStation('x'), {});
  assert.equal(normalizeSelect('select.x'), 'select.x');
  assert.equal(normalizeSelect('sensor.x'), null);
});

test('stationSummary: a low consumable first (amber), else what the dock does', () => {
  const wear = [{ label: 'Filtro', percent: 12 }, { label: 'Escova', percent: 60 }, { label: 'Pano', percent: null }];
  assert.deepEqual(lowestWear(wear), { label: 'Filtro', percent: 12 });
  assert.equal(lowestWear([{ label: 'x', percent: 80 }]), null);
  assert.deepEqual(stationSummary({}, wear), { text: 'Filtro 12%', warn: true });
  assert.deepEqual(stationSummary({ empty: { available: true } }, []), { text: 'Esvaziamento automático', warn: false });
  assert.deepEqual(stationSummary({ empty: { available: false }, wash: { available: true } }, []), { text: 'Lavar e secar o esfregão', warn: false });
  assert.deepEqual(stationSummary({}, []), { text: 'Consumíveis', warn: false });
});

test('batteryIcon follows the level, and charging on the dock', () => {
  assert.equal(batteryIcon(null), 'battery');
  assert.equal(batteryIcon(100), 'batteryFull');
  assert.equal(batteryIcon(50), 'batteryMed');
  assert.equal(batteryIcon(10), 'batteryLow');
  assert.equal(batteryIcon(80, true), 'batteryCharging');
  assert.equal(batteryIcon(100, true), 'batteryFull');
});
