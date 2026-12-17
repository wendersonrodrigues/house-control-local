// Loads and normalises a floor plan ("home.json"). Everything the 3D scene and the UI
// know about the apartment comes from this one document, so swapping the file swaps the home.

import { normalizeStation, normalizeSelect } from './vacuum/summary.js';

const LIGHT_TYPES = ['ceiling', 'pendant', 'spots', 'floor', 'table', 'strip', 'flood'];
const WALLS = ['north', 'south', 'east', 'west'];

export class ConfigError extends Error {}

export const LIGHT_KINDS = LIGHT_TYPES;

// A lamp or an AC is real when it is linked to a device of a connected platform:
// `link: { service, id }` (Home Assistant, Philips Hue, Apple Home) or, for Smart Life,
// `tuya: { deviceId }`. An AC's `sensor: { service, id }` is a thermometer for its room.
export const LINK_FIELDS = ['tuya', 'link', 'sensor'];

export function linkOf(d) {
  if (d?.link?.service && d.link.id) return { service: d.link.service, id: d.link.id };
  if (d?.tuya?.deviceId) return { service: 'smartlife', id: d.tuya.deviceId };
  return null;
}

export const isLinked = (d) => Boolean(linkOf(d));

/** The platforms House Control can link to, in the order the editor lists them. */
export const SERVICES = {
  smartlife: { name: 'Smart Life', short: 'Smart Life' },
  homeassistant: { name: 'Home Assistant', short: 'Home Assistant' },
  hue: { name: 'Philips Hue', short: 'Hue' },
  homekit: { name: 'Apple Home', short: 'Apple Home' },
};
export const FLOOR_KINDS = ['oak', 'walnut', 'tile', 'porcelain', 'stone', 'cement'];

// HomeOs Bar shows Home Assistant only; the rest of House Control stays in the code
// (see core/Sources/HouseCore/Edition.swift, which the Mac passes in the boot payload).
export const EDITION = {
  name: 'HomeOs Bar', platforms: ['homeassistant'], aiAccess: false, phones: false,
  ...(typeof window !== 'undefined' ? window.__HOUSE_BOOT__?.edition : null),
};

// The plan exactly as written on disk (the editor works on this form).
export async function loadRawConfig() {
  const boot = window.__HOUSE_BOOT__;
  if (boot?.config) return boot.config;
  const plan = (boot?.plan !== 'custom' && boot?.plan) || new URLSearchParams(location.search).get('plan') || 'homeos';
  // no-cache: checked with the server each time (Home Assistant's /local/ is cached for a month)
  const res = await fetch(`./plans/${plan}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new ConfigError(`Planta "${plan}" não encontrada (HTTP ${res.status})`);
  try {
    return await res.json();
  } catch (e) {
    throw new ConfigError(`A planta "${plan}" não é um JSON válido: ${e.message}`);
  }
}

export async function loadConfig() {
  return normalize(await loadRawConfig());
}

function need(cond, msg) {
  if (!cond) throw new ConfigError(msg);
}

const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);

export function normalize(raw) {
  need(raw && typeof raw === 'object', 'A planta precisa ser um objeto JSON');
  need(Array.isArray(raw.rooms) && raw.rooms.length > 0, 'A planta precisa de pelo menos um cômodo em "rooms"');

  const ids = new Set();
  const unique = (id, what) => {
    need(typeof id === 'string' && id, `${what} está sem "id"`);
    need(!ids.has(id), `id repetido "${id}"`);
    ids.add(id);
  };

  const rooms = raw.rooms.map((r) => {
    unique(r.id, 'Um cômodo');
    need(Array.isArray(r.rect) && r.rect.length === 4 && r.rect.every(Number.isFinite),
      `O cômodo "${r.id}" precisa de "rect": [x, z, largura, profundidade]`);
    const [x, z, w, d] = r.rect;
    need(w > 0 && d > 0, `O cômodo "${r.id}" tem "rect" vazio`);
    // `camera`: how the view looks at this room when it is opened (else the home's angles).
    const camera = r.camera && typeof r.camera === 'object' ? {
      azimuth: Number.isFinite(r.camera.azimuth) ? r.camera.azimuth : undefined,
      elevation: Number.isFinite(r.camera.elevation) ? r.camera.elevation : undefined,
      zoom: Number.isFinite(r.camera.zoom) ? r.camera.zoom : undefined,
      pan: isPoint(r.camera.pan) ? r.camera.pan : undefined,
    } : null;
    // `roof`: [x, z, width, depth] of the part of an open area that has a slab over it (a
    // garage roofed up to a strip before the gate), kept inside the room.
    let roof;
    if (Array.isArray(r.roof) && r.roof.length === 4 && r.roof.every(Number.isFinite)) {
      const x0 = Math.max(x, r.roof[0]);
      const z0 = Math.max(z, r.roof[1]);
      const x1 = Math.min(x + w, r.roof[0] + r.roof[2]);
      const z1 = Math.min(z + d, r.roof[1] + r.roof[3]);
      if (x1 - x0 > 0.05 && z1 - z0 > 0.05) roof = { x: x0, z: z0, w: x1 - x0, d: z1 - z0 };
    }
    return { id: r.id, name: r.name || r.id, x, z, w, d, floor: r.floor || 'oak', outdoor: Boolean(r.outdoor), icon: r.icon,
      camera, mergeWith: typeof r.mergeWith === 'string' ? r.mergeWith : undefined, roof };
  });
  const roomIds = new Set(rooms.map((r) => r.id));
  // `mergeWith`: this room shares the other's chip in the panel. Only one level: a room merged
  // into one that is itself merged (or into itself, or into nothing) stays on its own.
  const byRoom = new Map(rooms.map((r) => [r.id, r]));
  for (const r of rooms) {
    const into = byRoom.get(r.mergeWith);
    if (!into || into === r || (into.mergeWith && byRoom.has(into.mergeWith) && into.mergeWith !== into.id)) r.mergeWith = undefined;
  }
  // The panel chip each room belongs to: its own, or the one it is merged into.
  for (const r of rooms) r.tab = r.mergeWith || r.id;

  const openings = (raw.openings || []).map((o, i) => {
    need(isPoint(o.from) && isPoint(o.to), `A abertura nº ${i + 1} precisa dos pontos "from" e "to"`);
    need(o.from[0] === o.to[0] || o.from[1] === o.to[1], `A abertura nº ${i + 1} precisa ficar alinhada a um eixo`);
    return { type: o.type || 'door', from: o.from, to: o.to, sill: o.sill ?? 0.85, head: o.head ?? 2.1 };
  });

  const lights = (raw.lights || []).map((l) => {
    unique(l.id, 'Uma luz');
    need(roomIds.has(l.room), `A luz "${l.id}" aponta para o cômodo desconhecido "${l.room}"`);
    need(LIGHT_TYPES.includes(l.type), `A luz "${l.id}" tem o tipo desconhecido "${l.type}" (use ${LIGHT_TYPES.join(', ')})`);
    need(isPoint(l.pos), `A luz "${l.id}" precisa de "pos": [x, z]`);
    return {
      ...l,
      name: l.name || l.id,
      rot: l.rot || 0,
      capabilities: l.capabilities || [], // plain smart plugs: on/off only
    };
  });

  // A light drawn in more than one place (spots that turn a corner): the extra pieces say
  // `with: <id>` and are only drawn, switched with that light. The panel lists the one light.
  const mainIds = new Set(lights.filter((l) => !l.with).map((l) => l.id));
  const lightParts = lights.filter((l) => l.with && mainIds.has(l.with) && l.with !== l.id);
  const mainLights = lights.filter((l) => !lightParts.includes(l));

  const acs = (raw.acs || []).map((a) => {
    unique(a.id, 'Um ar-condicionado');
    need(roomIds.has(a.room), `O ar "${a.id}" aponta para o cômodo desconhecido "${a.room}"`);
    need(isPoint(a.pos), `O ar "${a.id}" precisa de "pos": [x, z]`);
    need(WALLS.includes(a.wall), `O ar "${a.id}" precisa de "wall": um de ${WALLS.join(', ')}`);
    return { ...a, name: a.name || a.id, y: a.y ?? 2.2, min: a.min ?? 16, max: a.max ?? 30 };
  });

  const scenes = (raw.scenes || []).map((s) => {
    need(typeof s.id === 'string' && s.id, 'Uma cena está sem "id"');
    return { id: s.id, name: s.name || s.id, icon: s.icon || 'sun', lights: s.lights || {}, acs: s.acs || {} };
  });

  // Not on the plan: the gate, the shortcuts (scripts) and the switches of automations,
  // each linked to its Home Assistant entity.
  const extra = (key, what, fill) => (raw[key] || []).map((x) => {
    unique(x.id, what);
    return { ...x, name: x.name || x.id, ...fill(x) };
  });
  const gates = extra('gates', 'Um portão', () => ({}));
  const shortcuts = extra('shortcuts', 'Um atalho', (x) => ({ icon: x.icon || 'sparkles' }));
  const toggles = extra('toggles', 'Uma chave', (x) => ({ icon: x.icon || 'sparkles' }));
  // The gate slides along its wall opening (`from` → `to`) towards `slide` ("to" or "from").
  for (const g of gates) {
    if (!g.from && !g.to) continue;
    need(isPoint(g.from) && isPoint(g.to), `O portão "${g.id}" precisa de "from" e "to"`);
    need(g.from[0] === g.to[0] || g.from[1] === g.to[1], `O portão "${g.id}" precisa ficar alinhado a uma parede`);
    g.slide = g.slide === 'from' ? 'from' : 'to';
    g.height = g.height ?? 2.2;
    g.travel = g.travel ?? 14;
    g.travelMode = g.travelMode === 'manual' ? 'manual' : 'auto';
    // The room it belongs to (the garage): the one just inside its opening, unless the plan says.
    if (!g.room) {
      const [mx, mz] = [(g.from[0] + g.to[0]) / 2, (g.from[1] + g.to[1]) / 2];
      const along = g.from[1] === g.to[1];
      const probe = (d) => rooms.find((r) => {
        const [px, pz] = along ? [mx, mz + d] : [mx + d, mz];
        return px > r.x && px < r.x + r.w && pz > r.z && pz < r.z + r.d && !r.outdoor;
      });
      g.room = (probe(0.3) || probe(-0.3))?.id;
    }
  }
  // A gate not placed on a wall, and not given a room, belongs to the garage if there is one.
  for (const g of gates) {
    if (g.room && !roomIds.has(g.room)) g.room = undefined;
    if (!g.room) g.room = rooms.find((r) => /garag/i.test(`${r.id} ${r.name}`))?.id;
  }
  // TVs stand in a room like a lamp, as the furniture piece "tv" with a screen that lights up.
  const tvs = (raw.tvs || []).map((t) => {
    unique(t.id, 'Uma TV');
    need(roomIds.has(t.room), `A TV "${t.id}" aponta para o cômodo desconhecido "${t.room}"`);
    need(isPoint(t.pos), `A TV "${t.id}" precisa de "pos": [x, z]`);
    // mount "desk": a monitor standing on a desk placed at the same spot, instead of a TV on a rack;
    // "box": a streaming box (Apple TV) on the rack of the TV placed at the same spot, `offset`
    // metres to the side along it; "echo": an Echo Show standing on the desk placed at the same
    // spot, `offset` metres to the side. `picture`: the card's photos (img/<picture>-off/-on.jpg).
    // `alexa`: an Alexa (ui/alexa.js), true or the entities of its extras.
    return { ...t, name: t.name || t.id, rot: t.rot || 0, width: t.width ?? 1.6,
      mount: ['desk', 'box', 'echo'].includes(t.mount) ? t.mount : undefined, offset: t.offset ?? 0.62, picture: t.picture || 'tv' };
  });

  // Security cameras (Frigate, through Home Assistant): not drawn, each belongs to a room,
  // whose strip of camera cards it shows. `ptz: true` marks one that can move (camera/ptz.js);
  // `gateView: "top" | "bottom" | "full"`: its part in the view the gate brings up (panel.js),
  // `gateSlot`: its place in that view from the top (1 first).
  // (`camera`, singular, is the view of the model: a different thing.)
  const cameras = (raw.cameras || []).map((c) => {
    unique(c.id, 'Uma câmera');
    need(roomIds.has(c.room), `A câmera "${c.id}" aponta para o cômodo desconhecido "${c.room}"`);
    need(c.link?.id, `A câmera "${c.id}" precisa de "link": { "service": "homeassistant", "id": "camera.…" }`);
    return { ...c, name: c.name || c.id, ptz: Boolean(c.ptz) };
  });

  // The robot vacuum (vacuum/live.js, three/vacuum.js): shown in `room` (its tile, the dock's
  // room), `entity` its vacuum, `mapEntity` the map camera whose attribute has its live position,
  // `battery` an optional battery sensor. `aliases`: { "robot room name": "plan room id" | [ids] }
  // pairs the robot's map with the plan by name (calibrate.js); `dockOffset` (metres, may be negative)
  // moves the dock and the parked robot along `out`; `transform` {a,b,c,d,e,f}
  // (x' = a·x + b·y + c, z' = d·x + e·y + f) replaces that fit.
  const vacuums = (raw.vacuums || []).map((v) => {
    unique(v.id, 'Um aspirador');
    need(roomIds.has(v.room), `O aspirador "${v.id}" aponta para o cômodo desconhecido "${v.room}"`);
    need(typeof v.entity === 'string' && v.entity.startsWith('vacuum.'), `O aspirador "${v.id}" precisa de "entity": "vacuum.…"`);
    const t = v.transform;
    const transform = t && ['a', 'b', 'c', 'd', 'e', 'f'].every((k) => Number.isFinite(t[k])) ? { a: t.a, b: t.b, c: t.c, d: t.d, e: t.e, f: t.f } : undefined;
    return {
      id: v.id, name: v.name || v.id, room: v.room, entity: v.entity,
      mapEntity: typeof v.mapEntity === 'string' ? v.mapEntity : null,
      battery: typeof v.battery === 'string' ? v.battery : null,
      aliases: v.aliases && typeof v.aliases === 'object' ? v.aliases : {}, transform,
      // metres the dock (and the parked robot) move along the way out of its wall; may be negative
      dockOffset: Number.isFinite(v.dockOffset) ? v.dockOffset : 0,
      // the sheet's pickers (select entities) and the consumables (sensors in %), all optional
      ...Object.fromEntries(['fan', 'water', 'mode', 'sweep', 'route'].map((k) => [k, normalizeSelect(v[k])])),
      // the dock's buttons (Aspirar pó, Limpar o esfregão, Secar): { empty, wash, washStop, dry, dryStop }
      station: normalizeStation(v.station),
      consumables: Array.isArray(v.consumables)
        ? v.consumables.filter((c) => c && typeof c.entity === 'string').map((c) => ({ entity: c.entity, label: c.label || c.entity, icon: c.icon || null }))
        : [],
    };
  });

  const minX = Math.min(...rooms.map((r) => r.x));
  const minZ = Math.min(...rooms.map((r) => r.z));
  const maxX = Math.max(...rooms.map((r) => r.x + r.w));
  const maxZ = Math.max(...rooms.map((r) => r.z + r.d));

  return {
    name: raw.name || 'Home',
    wallHeight: raw.wallHeight ?? 2.6,
    interiorWallHeight: raw.interiorWallHeight ?? 1.25,
    // zoom: the distance, 1 framing the whole home (smaller is closer); pan: [x, z] the view
    // is slid by from the home's centre.
    camera: {
      azimuth: raw.camera?.azimuth ?? 34, elevation: raw.camera?.elevation ?? 47,
      zoom: raw.camera?.zoom ?? 1, pan: Array.isArray(raw.camera?.pan) ? raw.camera.pan : [0, 0],
    },
    outdoorTemp: raw.outdoorTemp ?? 27,
    rooms,
    openings,
    furniture: raw.furniture || [],
    lights: mainLights,
    lightParts,
    acs,
    scenes,
    gates,
    shortcuts,
    toggles,
    tvs,
    vacuums,
    cameras,
    // the weather entity of the start page's card (ui/weather.js); else the first one found
    weather: typeof raw.weather === 'string' ? raw.weather : null,
    // the cameras' page: general controls (camera/console.js): { actions, switches, selects }
    cameraControls: raw.cameraControls && typeof raw.cameraControls === 'object' ? raw.cameraControls : null,
    bounds: { minX, minZ, maxX, maxZ },
  };
}
