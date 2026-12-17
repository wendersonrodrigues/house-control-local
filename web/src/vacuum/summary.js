// The vacuum sheet's pure logic (no DOM): the sections of "Modos", the icons of each option,
// the one-line summaries on the three buttons (Modos, Área, Estação) and what "Iniciar" does
// for the chosen area. ui/panel.js draws; this decides.

/** The sections of the "Modos" sheet, in the order the sheet shows them: [cfg key, title, icon]. */
export const MODE_SECTIONS = [
  ['mode', 'Modo', 'sparkles'],
  ['fan', 'Configurações de sucção', 'fan'],
  ['water', 'Saída de água para esfregar', 'drop'],
  ['route', 'Caminho', 'route'],
];

/** An icon for each option's raw value (lowercase); the section's own icon when unknown. */
export const OPTION_ICON = {
  // modo
  sweep: 'wind', sweep_mop: 'blend', sweep_before_mopping: 'layers', mop: 'dry',
  // sucção
  silent: 'volumeOff', basic: 'fan', strong: 'gauge', full_speed: 'zap',
  // água
  off: 'dropOff', level1: 'drop', level2: 'dry', level3: 'waves',
  // caminho
  quick: 'rabbit', daily: 'route', careful: 'scanLine',
};
export const optionIcon = (raw, fallback = 'sparkles') => OPTION_ICON[String(raw ?? '').toLowerCase()] || fallback;

/** The station's buttons, in the order the sheet shows them: [cfg key, label, icon, kind]. */
export const STATION_ACTIONS = [
  ['empty', 'Aspirar pó', 'wind'],
  ['wash', 'Limpar o esfregão', 'drop'],
  ['dry', 'Secar', 'sun'],
];
export const STATION_STOPS = [['washStop', 'Parar lavagem'], ['dryStop', 'Parar secagem']];

const entityOf = (v, prefix) => (typeof v === 'string' && v.startsWith(prefix) ? v : null);

/** The plan's `station` ({ empty, wash, washStop, dry, dryStop }: button entities), only valid ones. */
export function normalizeStation(raw) {
  const out = {};
  if (raw && typeof raw === 'object') {
    for (const k of ['empty', 'wash', 'washStop', 'dry', 'dryStop']) {
      const e = entityOf(raw[k], 'button.');
      if (e) out[k] = e;
    }
  }
  return out;
}
/** A select entity name from the plan, else null. */
export const normalizeSelect = (v) => entityOf(v, 'select.');

/** Pending picks (key -> option) against what the selects show now: only the ones that changed. */
export function changes(selects, pending) {
  const out = [];
  for (const [key] of MODE_SECTIONS) {
    const sel = selects?.[key];
    const want = pending?.[key];
    if (sel && want != null && want !== sel.value && sel.options.includes(want)) out.push([key, want]);
  }
  return out;
}

/** "Aspirar antes de esfregar · Intenso · Nível 3 · Padrão": what is chosen now, per section. */
export function modesSummary(selects, label) {
  return MODE_SECTIONS.map(([key]) => selects?.[key]?.value).filter((v) => v != null).map(label).join(' · ');
}

/** The Área button's value: "Casa inteira", "Cozinha, Sala", "3 cômodos". */
export function areaSummary(area, rooms, ids) {
  if (area !== 'rooms') return 'Casa inteira';
  const names = (rooms || []).filter((r) => ids.includes(r.id)).map((r) => r.name);
  if (!names.length) return 'Escolher cômodos';
  const joined = names.join(', ');
  return names.length <= 2 && joined.length <= 26 ? joined : `${names.length} ${names.length > 1 ? 'cômodos' : 'cômodo'}`;
}

/** What "Iniciar" does: the whole house, these rooms, or the rooms still have to be picked. */
export function startPlan(area, rooms, ids) {
  if (area !== 'rooms') return { kind: 'all' };
  const have = (ids || []).filter((id) => (rooms || []).some((r) => r.id === id));
  return have.length ? { kind: 'rooms', ids: have } : { kind: 'pick' };
}

/** The consumable closest to its end, when below `limit` %: { label, percent } or null. */
export function lowestWear(consumables, limit = 30) {
  const low = (consumables || []).filter((c) => c.percent != null && c.percent < limit).sort((a, b) => a.percent - b.percent)[0];
  return low ? { label: low.label, percent: low.percent } : null;
}

/** The Estação button's value, and whether it is a warning (a consumable running out). */
export function stationSummary(station, consumables) {
  const low = lowestWear(consumables);
  if (low) return { text: `${low.label} ${low.percent}%`, warn: true };
  const on = (k) => station?.[k]?.available;
  if (on('empty')) return { text: 'Esvaziamento automático', warn: false };
  if (on('wash') || on('dry')) return { text: 'Lavar e secar o esfregão', warn: false };
  return { text: 'Consumíveis', warn: false };
}

/** Battery as an icon name: full, medium, low (and charging while on the dock). */
export function batteryIcon(pct, charging = false) {
  if (pct == null) return 'battery';
  if (charging && pct < 100) return 'batteryCharging';
  return pct >= 70 ? 'batteryFull' : pct >= 30 ? 'batteryMed' : 'batteryLow';
}
