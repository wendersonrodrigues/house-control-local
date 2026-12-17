// The robot vacuum's live state, shared by the 3D model (three/vacuum.js) and the panel (the
// tile and the sheet in ui/panel.js). Nothing here draws.
//
// Home Assistant, over the line the cameras use (camera/access.js, held under the name
// 'vacuum'):
//   - the entities: the vacuum's state, its battery, and the map camera's `vacuum_position`
//     attribute (millimetres), which moves while it cleans;
//   - the vector map, over REST (`/api/xiaomi_vac/map/<entity>`): every ~10 s while it works,
//     every 5 minutes otherwise (the path, the blocked areas, the dock, the rooms).
// The map is in the robot's own frame: calibrate.js finds the transform to the plan from the
// room names (again with every new map: the robot redoes it at times).
// All of it runs only while the 3D model is on screen and the page is visible (ha/live.js).
// Without Home Assistant (a plain browser) `demo` plays a made-up vacuum instead.

import { watchEntities, whileVisible } from '../ha/live.js';
import { calibrate, applyPoint, applyDir, wallFacing } from './calibrate.js';
import { roomRects } from './pick.js';
import { dockSpot, dockedPos, tallBoxes } from './geometry.js';
import { createDemo } from './demo.js';

/** While in one of these the path and the blocked areas show by themselves. */
export const WORKING = new Set(['cleaning', 'paused', 'returning']);
export const STATE_PT = {
  cleaning: 'Limpando', paused: 'Pausado', returning: 'Voltando para a base', docked: 'Na base', idle: 'Parado', error: 'Erro',
  unavailable: 'Indisponível', unknown: 'Indisponível',
};
const MAP_FAST = 10_000;
const MAP_SLOW = 5 * 60_000;
const MAX_POINTS = 20_000; // a very long path is thinned rather than drawn whole
const KEY = (id) => `homeos:vacuum-overlay:${id}`;
const SERVICE = { start: 'start', pause: 'pause', return: 'return_to_base', locate: 'locate' };
/** The selects of the sheet's "Modos", in the order it shows them: [cfg key, label, icon]
 *  (the robot's own "tipo de varredura" is an internal state and is not offered). */
export const SELECTS = [['mode', 'Modo', 'sparkles'], ['fan', 'Configurações de sucção', 'fan'], ['water', 'Saída de água para esfregar', 'drop'], ['route', 'Caminho', 'route']];
const STATION_KEYS = ['empty', 'wash', 'washStop', 'dry', 'dryStop'];
/** The select's own option names are shown in Portuguese; the raw value goes back to Home Assistant. */
const OPT_PT = {
  quiet: 'Silencioso', silent: 'Silencioso', slient: 'Silencioso', mode_quiet: 'Silencioso',
  standard: 'Padrão', mode_standard: 'Padrão', basic: 'Padrão',
  medium: 'Médio', medium_gear: 'Marcha média', mode_medium: 'Médio', middle: 'Médio', mid: 'Médio',
  strong: 'Intenso', mode_strong: 'Forte', ultra_strong: 'Ultraforte', powerful: 'Potente',
  turbo: 'Turbo', full_speed: 'Turbo', energy_saving: 'Econômico',
  off: 'Desligada', close: 'Desligada',
  low: 'Baixo', high: 'Alto', height: 'Alto',
  low_water_level: 'Nível baixo', medium_water_level: 'Nível médio', high_water_level: 'Nível alto',
  gear_1: 'Marcha 1', gear_2: 'Marcha 2', gear_3: 'Marcha 3',
  sweeping: 'Aspirar', sweep: 'Aspirando', mopping: 'Passar pano', mop: 'Esfregando', sweep_and_mop: 'Aspirar e passar pano', sweeping_and_mopping: 'Aspirar e passar pano',
  deep: 'Profunda', deep_clean: 'Profunda', edge: 'Bordas', zigzag: 'Zigue-zague',
  one: 'Um', two: 'Dois', three: 'Três', forth: 'Quatro',
  level1: 'Nível 1', level2: 'Nível 2', level3: 'Nível 3',
  sweep_mop: 'Aspirando e esfregando', sweep_before_mopping: 'Aspirar antes de esfregar',
  quick: 'Rápido', daily: 'Padrão', careful: 'Profunda',
  global: 'Casa toda', zone: 'Zona', area: 'Cômodos', point: 'Ponto',
  costum: 'Personalizada', custom: 'Personalizada', custom_area: 'Área personalizada',
};
export function optionPt(o) {
  const raw = String(o ?? '').trim();
  const hit = OPT_PT[raw.toLowerCase().replace(/[\s-]+/g, '_')];
  if (hit) return hit;
  const t = raw.replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
const DEMO_WEAR = [['main_brush', 'Escova principal', 'brush'], ['side_brush', 'Escova lateral', 'brush'], ['filter', 'Filtro', 'filter'], ['mop_pad', 'Pano de mopa', 'drop'], ['detergent', 'Detergente', 'drop']];
/** The rooms the robot does not clean. */
const NOT_CLEANED = /banheiro|lavabo|\bwc\b/i;
export const cleanable = (rooms) => (rooms || []).filter((r) => r && r.id != null && r.name && !NOT_CLEANED.test(r.name)).map((r) => ({ id: r.id, name: r.name }));

/** The camera attribute's millimetres as metres (the demo sends the same shape). */
const metres = (p) => ({ x: p.x / 1000, y: p.y / 1000, a: p.a });
const readManual = (id) => { try { return localStorage.getItem(KEY(id)) === '1'; } catch { return false; } };
const writeManual = (id, on) => { try { if (on) localStorage.setItem(KEY(id), '1'); else localStorage.removeItem(KEY(id)); } catch { /* private mode */ } };

export function createVacuum({ config, access = null, demo = false }) {
  const models = new Map();
  const listeners = new Set();
  const warned = new Set();
  let ha = null;
  let mapTimer = 0;
  let users = 0;       // what is on screen now and needs the vacuum (the model, the tile)
  let stopAll = null;
  const furnitureBoxes = tallBoxes(config.furniture); // the dock keeps clear of these

  for (let cfg of config.vacuums || []) {
    // the demo has made-up selects and consumables when the plan names none
    if (demo) cfg = { fan: 'select.demo_fan', water: 'select.demo_water', mode: 'select.demo_mode', route: 'select.demo_route',
      station: Object.fromEntries(STATION_KEYS.map((k) => [k, `button.demo_${k}`])),
      consumables: DEMO_WEAR.map(([k, label, ic]) => ({ entity: `sensor.demo_${k}`, label, icon: ic })), ...cfg };
    models.set(cfg.id, {
      cfg, id: cfg.id, online: false, state: 'unknown', battery: null, manual: readManual(cfg.id),
      calibrated: false, calibration: null,
      stats: { area: null, minutes: null }, // this cleaning's area (m2) and time (minutes), when Home Assistant gives them
      queue: [],   // the rooms (robot ids) asked for with cleanRooms(), while that cleaning lasts
      selects: {}, // { mode|fan|water|route: { key, entity, label, icon, options, value } }, only those configured
      station: {}, // { empty|wash|washStop|dry|dryStop: { entity, available } }, the dock's buttons that are configured
      consumables: [], // [{ entity, label, icon, percent|null }]
      rooms: [],   // the rooms the robot can clean now: [{ id (the robot's), name }]
      pos: null,   // the robot in the plan's frame: { x, z, heading }
      dock: null,  // { x, z, out: [dx, dz], wall: [x, z] }
      path: [], noGo: [], noMop: [], walls: [],
      rects: [],   // the pickable rooms as rectangles of the plan (vacuum/pick.js): [{ id, name, x0, z0, x1, z1 }]
      rev: { path: 0, areas: 0, rooms: 0 },
      raw: { map: null, pos: null, sig: '', pathSig: '', areaSig: '', rectSig: '' },
      sim: demo ? createDemo(config, cfg) : null,
      /** Working: the path and the blocked areas show by themselves. */
      get working() { return WORKING.has(this.state); },
      /** Whether the overlay is shown: while working, or when the user asked for it. */
      get overlay() { return this.working || this.manual; },
    });
  }

  // The rooms picked to clean, shared by the sheet and (later) the 3D model: ids of the robot's map.
  const picked = new Map(); // vacuum id -> Set of room ids
  const selListeners = new Set();
  const pickedSet = (id) => { if (!picked.has(id)) picked.set(id, new Set()); return picked.get(id); };
  const emitSel = (id) => { for (const fn of selListeners) fn({ id, ids: [...pickedSet(id)] }); };
  const emit = (id, what) => { for (const fn of listeners) fn({ id, what, model: models.get(id) }); };
  const working = (m) => m.working;
  const shown = (m) => m.overlay;
  const anyWorking = () => [...models.values()].some(working);

  /* ---------- the map, into the plan's frame ---------- */

  function warnOnce(m, key, text) {
    if (warned.has(m.id + key)) return;
    warned.add(m.id + key);
    console.warn(`[vacuum] ${m.cfg.name}: ${text}`);
  }

  function thin(segments) {
    const total = segments.reduce((n, s) => n + s.length, 0);
    const k = Math.ceil(total / MAX_POINTS);
    return k <= 1 ? segments : segments.map((s) => s.filter((_, i) => i % k === 0 || i === s.length - 1));
  }

  function project(m) {
    const map = m.raw.map;
    if (!map) return;
    const sig = JSON.stringify([map.rooms?.map((r) => [r.name, r.bbox]), m.cfg.transform]);
    if (sig !== m.raw.sig) {
      m.raw.sig = sig;
      m.calibration = calibrate({ robotRooms: map.rooms || [], planRooms: config.rooms, aliases: m.cfg.aliases, override: m.cfg.transform });
      if (!m.calibration.ok) warnOnce(m, sig, `mapa sem calibração (${m.calibration.reason}); trajeto, áreas e robô ficam ocultos.`);
      else if (m.calibration.ambiguous) warnOnce(m, `a${sig}`, 'a orientação do mapa é ambígua; confira a posição na maquete ou defina "transform" na planta.');
    }
    const cal = m.calibration;
    const was = m.calibrated;
    m.calibrated = Boolean(cal?.ok);
    if (!m.calibrated) {
      m.pos = null; m.dock = null; m.path = []; m.noGo = []; m.noMop = []; m.walls = [];
      if (was) { m.rev.path++; m.rev.areas++; }
      if (m.rects.length) { m.rects = []; m.raw.rectSig = ''; m.rev.rooms++; }
      return;
    }
    const T = cal.transform;
    const pt = ([x, y]) => applyPoint(T, x, y);

    // the cleaning path: segments apart (not joined), else the whole path as one
    const segs = map.path_segments?.some((s) => s.length) ? map.path_segments : [map.path || []];
    const raw = thin(segs.filter((s) => s.length > 1));
    const last = raw.at(-1)?.at(-1);
    const pathSig = `${raw.length}:${raw.reduce((n, s) => n + s.length, 0)}:${last?.join(',')}:${sig}`;
    if (pathSig !== m.raw.pathSig) {
      m.raw.pathSig = pathSig;
      m.path = raw.map((s) => s.map(pt));
      m.rev.path++;
    }
    // blocked areas and virtual walls
    const quads = (list) => (list || []).map((q) => [pt([q[0], q[1]]), pt([q[2], q[3]]), pt([q[4], q[5]]), pt([q[6], q[7]])]);
    const areaSig = JSON.stringify([map.no_go, map.no_mop, map.walls, sig]);
    if (areaSig !== m.raw.areaSig) {
      m.raw.areaSig = areaSig;
      m.noGo = quads(map.no_go);
      m.noMop = quads(map.no_mop);
      m.walls = (map.walls || []).map((w) => [...pt([w[0], w[1]]), ...pt([w[2], w[3]])]);
      m.rev.areas++;
    }
    if (map.charger && Number.isFinite(map.charger.x)) {
      const [x, z] = pt([map.charger.x, map.charger.y]);
      const d = { x, z, ...wallFacing(config.rooms, x, z) };
      // where the dock's box stands (flush with the wall, off the cabinets, `dockOffset` applied)
      d.spot = dockSpot(d, { offset: m.cfg.dockOffset, boxes: furnitureBoxes });
      m.dock = d;
    }
    // the robot's rooms on the plan, for picking them on the model
    const rects = roomRects(map.rooms, m.rooms.map((r) => r.id), T);
    const rectSig = JSON.stringify(rects);
    if (rectSig !== m.raw.rectSig) { m.raw.rectSig = rectSig; m.rects = rects; m.rev.rooms++; }
    projectPos(m);
  }

  // The robot: the live position (the camera's attribute) when there is one, else the map's.
  function projectPos(m) {
    const T = m.calibration?.transform;
    if (!m.calibrated || !T) return;
    const r = m.raw.pos || (m.raw.map?.vacuum && Number.isFinite(m.raw.map.vacuum.x) ? m.raw.map.vacuum : null);
    if (!r) {
      m.pos = m.dock ? dockedPos(m.dock.spot, m.dock.out) : null;
      return;
    }
    const [x, z] = applyPoint(T, r.x, r.y);
    let heading = m.pos?.heading ?? null;
    if (Number.isFinite(r.a)) {
      const [dx, dz] = applyDir(T, Math.cos((r.a * Math.PI) / 180), Math.sin((r.a * Math.PI) / 180));
      heading = Math.atan2(dz, dx);
    } else if (m.pos && Math.hypot(x - m.pos.x, z - m.pos.z) > 0.05) {
      heading = Math.atan2(z - m.pos.z, x - m.pos.x); // no heading given: the way it just moved
    }
    // on the dock it stands in front of it facing the room, whatever the map says
    if (m.state === 'docked' && m.dock && Math.hypot(x - m.dock.x, z - m.dock.z) < 0.6) { m.pos = dockedPos(m.dock.spot, m.dock.out); return; }
    m.pos = { x, z, heading };
  }

  function ingestMap(m, json) {
    const map = (json?.maps || []).find((x) => x.active) || json?.maps?.[0];
    if (!map) return;
    m.raw.map = map;
    m.rooms = cleanable(map.rooms);
    // a new map may renumber the rooms: only what still exists stays picked
    const sel = pickedSet(m.id);
    const keep = [...sel].filter((rid) => m.rooms.some((r) => r.id === rid));
    if (keep.length !== sel.size) { sel.clear(); keep.forEach((rid) => sel.add(rid)); emitSel(m.id); }
    project(m);
    emit(m.id, 'map');
  }

  /* ---------- Home Assistant ---------- */

  async function fetchMap(m) {
    if (m.sim) { ingestMap(m, m.sim.map()); return; }
    if (!ha?.api) return;
    try {
      ingestMap(m, await ha.api(`xiaomi_vac/map/${m.cfg.entity}`));
    } catch (e) {
      warnOnce(m, `map:${e.message}`, `não foi possível ler o mapa (${e.message})`);
    }
  }
  const fetchAll = () => Promise.all([...models.values()].map(fetchMap));
  function schedule() {
    clearTimeout(mapTimer);
    mapTimer = setTimeout(async () => { await fetchAll(); schedule(); }, anyWorking() ? MAP_FAST : MAP_SLOW);
  }

  function setState(m, state, battery, online = true) {
    const before = { state: m.state, battery: m.battery, online: m.online, shown: shown(m) };
    const wasWorking = working(m);
    m.state = state;
    if (battery != null) m.battery = battery;
    m.online = online;
    if (wasWorking && !working(m) && m.queue.length) m.queue = []; // that cleaning is over
    if (m.calibrated && (m.state === 'docked') !== (before.state === 'docked')) projectPos(m);
    if (before.state !== m.state || before.battery !== m.battery || before.online !== m.online || before.shown !== shown(m)) emit(m.id, 'state');
    // starting or ending a cleaning: the map now (the fresh path, or the final one), then the pace changes
    if (wasWorking !== working(m) && (ha || m.sim)) { fetchMap(m); if (!m.sim) schedule(); }
  }

  /** The selects' current values and options, and the consumables' remaining life. */
  function readExtras(m, get) {
    let changed = false;
    for (const [key, label, ic] of SELECTS) {
      const entity = m.cfg[key];
      if (!entity) continue;
      const s = get(entity);
      if (!s) continue;
      const options = Array.isArray(s.attributes?.options) ? s.attributes.options : [];
      const value = ['unavailable', 'unknown'].includes(s.state) ? null : s.state;
      const prev = m.selects[key];
      if (!prev || prev.value !== value || prev.options.join('|') !== options.join('|')) {
        m.selects[key] = { key, entity, label, icon: ic, options, value };
        changed = true;
      }
    }
    for (const k of STATION_KEYS) {
      const entity = m.cfg.station?.[k];
      const s = entity && get(entity);
      if (!s) continue;
      const available = s.state !== 'unavailable';
      if (m.station[k]?.available !== available || m.station[k]?.entity !== entity) { m.station[k] = { entity, available }; changed = true; }
    }
    const list = (m.cfg.consumables || []).map((c) => {
      const n = Number(get(c.entity)?.state);
      return { entity: c.entity, label: c.label || c.entity, icon: c.icon || 'sparkles', percent: Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null };
    });
    if (JSON.stringify(list) !== JSON.stringify(m.consumables)) { m.consumables = list; changed = true; }
    if (changed) emit(m.id, 'state');
  }

  /** The area (m2) and time (minutes) of the cleaning in progress, from the vacuum's attributes
   *  when the integration gives them (the names differ between integrations). */
  function readStats(m, attrs) {
    const num = (...keys) => {
      for (const k of keys) {
        const n = Number(attrs?.[k]);
        if (attrs?.[k] != null && attrs[k] !== '' && Number.isFinite(n)) return n;
      }
      return null;
    };
    const area = num('cleaned_area', 'cleaning_area', 'clean_area', 'current_clean_area');
    let minutes = num('cleaning_time', 'cleaning_duration', 'clean_time', 'current_clean_duration');
    if (minutes != null && attrs?.cleaning_time_unit === 's') minutes /= 60;
    setStats(m, area != null ? Math.round(area * 10) / 10 : null, minutes != null ? Math.round(minutes) : null);
  }
  function setStats(m, area, minutes) {
    if (m.stats.area === area && m.stats.minutes === minutes) return;
    m.stats = { area, minutes };
    emit(m.id, 'state');
  }

  function onStates(states, line) {
    const first = !ha;
    ha = line;
    for (const m of models.values()) {
      const s = states.get(m.cfg.entity);
      if (s) {
        const level = Number(s.attributes?.battery_level ?? s.attributes?.battery ?? states.get(m.cfg.battery)?.state);
        setState(m, s.state, Number.isFinite(level) ? Math.round(level) : m.battery, s.state !== 'unavailable');
      }
      if (s) readStats(m, s.attributes);
      readExtras(m, (id) => states.get(id));
      const p = states.get(m.cfg.mapEntity)?.attributes?.vacuum_position;
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        const next = { x: p.x / 1000, y: p.y / 1000, a: Number.isFinite(p.a) ? p.a : undefined };
        const prev = m.raw.pos;
        m.raw.pos = next;
        if (!prev || prev.x !== next.x || prev.y !== next.y || prev.a !== next.a) { projectPos(m); emit(m.id, 'pos'); }
      }
    }
    if (first) { fetchAll(); schedule(); }
  }

  function startReal() {
    const ids = [...models.values()].flatMap((m) => [m.cfg.entity, m.cfg.mapEntity, m.cfg.battery, ...SELECTS.map(([k]) => m.cfg[k]), ...Object.values(m.cfg.station || {}), ...(m.cfg.consumables || []).map((c) => c.entity)]).filter(Boolean);
    const stop = watchEntities(access, 'vacuum', (all) => all.filter((s) => ids.includes(s.entity_id)).map((s) => s.entity_id), onStates,
      { onError: (e) => { for (const m of models.values()) warnOnce(m, `ws:${e.message}`, `sem conexão com o Home Assistant (${e.message})`); } });
    return () => { clearTimeout(mapTimer); stop(); ha = null; };
  }

  function readDemo(m) {
    const ex = m.sim.extras();
    readExtras(m, (id) => ex.get(id));
  }

  function startDemo() {
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      const dt = Math.min(1, (now - last) / 1000);
      last = now;
      for (const m of models.values()) {
        m.sim.step(dt);
        setState(m, m.sim.state, m.sim.battery);
        setStats(m, ...m.sim.stats());
        const p = metres(m.sim.position());
        const prev = m.raw.pos;
        if (prev && prev.x === p.x && prev.y === p.y && prev.a === p.a) continue; // nothing moved: nothing to say
        m.raw.pos = p;
        projectPos(m);
        emit(m.id, 'pos');
      }
    };
    for (const m of models.values()) { readDemo(m); m.raw.pos = metres(m.sim.position()); ingestMap(m, m.sim.map()); setState(m, m.sim.state, m.sim.battery); }
    const timer = setInterval(tick, 500);
    // the map (the path walked so far) as often as the real one: faster, to be seen
    const maps = setInterval(() => { if (anyWorking()) fetchAll(); }, 2500);
    return () => { clearInterval(timer); clearInterval(maps); };
  }

  async function call(domain, service, data) {
    let line = ha;
    let borrowed = false;
    if (!line) { line = await access.use('vacuum-command'); borrowed = true; }
    try {
      await line.call({ type: 'call_service', domain, service, service_data: data });
    } finally {
      if (borrowed) access.release('vacuum-command');
    }
  }

  /* ---------- what the rest of the app uses ---------- */

  const api = {
    demo,
    available: demo || Boolean(access?.available),
    models,
    list: () => [...models.values()],
    get: (id) => models.get(id),
    working, shown,
    /** `fn({ id, what: 'state' | 'pos' | 'map', model })`; returns the way to stop. */
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    /** Starts reading (counted: the model and the tile may both ask); returns the way to stop. */
    run() {
      if (users++ === 0) stopAll = demo ? startDemo() : startReal();
      return () => { if (--users === 0) { stopAll?.(); stopAll = null; } };
    },

    /** Reads while `el` (the 3D view, the panel's tile) is on screen and the page is visible. */
    attach(el) {
      if (!api.available || !models.size) return;
      whileVisible(el, api.run);
    },

    /** The user's own choice to show the path and the blocked areas when it is not working. */
    setManual(id, on) {
      const m = models.get(id);
      if (!m || m.manual === Boolean(on)) return;
      m.manual = Boolean(on);
      writeManual(id, m.manual);
      emit(id, 'state');
      if (m.manual && !working(m)) fetchMap(m); // fresh when it is turned on
    },

    /** 'start' (also resumes), 'pause', 'return' or 'locate'. */
    async command(id, name) {
      const m = models.get(id);
      if (!m || !SERVICE[name]) return;
      if (m.sim) { m.sim.command(name); setState(m, m.sim.state, m.sim.battery); return; }
      await call('vacuum', SERVICE[name], { entity_id: m.cfg.entity });
    },

    /** Presses one of the dock's buttons ('empty', 'wash', 'washStop', 'dry', 'dryStop').
     *  In the demo nothing is sent: it says so by returning 'demo'. */
    async press(id, key) {
      const m = models.get(id);
      const b = m?.station[key];
      if (!b?.available) return null;
      if (m.sim) return 'demo';
      await call('button', 'press', { entity_id: b.entity });
      return 'sent';
    },

    /** Picks `option` (the raw value) on one of the selects: 'mode', 'fan', 'water' or 'route'. */
    async select(id, key, option) {
      const m = models.get(id);
      const sel = m?.selects[key];
      if (!sel || !sel.options.includes(option) || sel.value === option) return;
      if (m.sim) { m.sim.setSelect(sel.entity, option); readDemo(m); return; }
      await call('select', 'select_option', { entity_id: sel.entity, option });
    },

    /** Cleans only these rooms (the robot's own ids; default: the ones picked). */
    async cleanRooms(id, ids = null) {
      const m = models.get(id);
      const want = (ids || [...pickedSet(id)]).filter((rid) => m?.rooms.some((r) => r.id === rid));
      if (!m || !want.length) return;
      if (m.sim) { m.sim.cleanRooms(want); setState(m, m.sim.state, m.sim.battery); m.queue = want; emit(id, 'state'); return; }
      await call('xiaomi_vac', 'clean_segment', { entity_id: m.cfg.entity, segments: want });
      m.queue = want; // what was asked for, until the cleaning ends (the robot does not report its queue)
      emit(id, 'state');
    },

    /** The rooms picked to clean (the robot's ids), shared with the 3D model. */
    selection: {
      get: (id) => [...pickedSet(id)],
      has: (id, rid) => pickedSet(id).has(rid),
      set(id, ids) {
        const m = models.get(id);
        const next = new Set((ids || []).filter((rid) => !m || m.rooms.some((r) => r.id === rid)));
        const cur = pickedSet(id);
        if (next.size === cur.size && [...next].every((x) => cur.has(x))) return;
        picked.set(id, next);
        emitSel(id);
      },
      toggle(id, rid) {
        const cur = new Set(pickedSet(id));
        if (cur.has(rid)) cur.delete(rid); else cur.add(rid);
        api.selection.set(id, [...cur]);
      },
      clear: (id) => api.selection.set(id, []),
      /** `fn({ id, ids })`; returns the way to stop. */
      on(fn) { selListeners.add(fn); return () => selListeners.delete(fn); },
    },
  };
  return api;
}
