import { loadRawConfig, normalize, isLinked, EDITION } from './config.js';
import { createStore } from './store.js';
import { createWorld } from './three/world.js';
import { createPanel } from './ui/panel.js';
import { createAgent } from './agent/tools.js';
import { h, openMenu } from './ui/dom.js';
import { phoneLayout, sameLayout } from './ui/layout.js';
import { icon } from './ui/icons.js';
import { isNative, isPhone, isHA, isTouch, isTablet, setWide, post, call, incoming, haptic, setTransport } from './bridge.js';
import { rawArrangement, adoptArrangement } from './ui/arrange.js';
import { connectHA } from './ha/connection.js';
import { attachHomeAssistant } from './ha/provider.js';
import { createCameraAccess } from './camera/access.js';
import { createVacuum } from './vacuum/live.js';
import { publishWidgets, runWidgetAction } from './widgets.js';

const DEMO_PLANS = [
  { id: 'homeos', name: 'Casa · planta do app' },
  { id: 'home', name: 'Demonstração · Apartamento' },
  { id: 'studio', name: 'Demonstração · Estúdio' },
];

const app = document.getElementById('app');
if (isNative) document.documentElement.classList.add('native');
if (isTouch) document.documentElement.classList.add('ios');
if (isHA) document.documentElement.classList.add('ha');
// ?embed=vacuum&device=<vacuum id>: only the model on the robot and its sheet (the Home Assistant card)
const EMBED = new URLSearchParams(location.search).get('embed') === 'vacuum';
if (EMBED) document.documentElement.classList.add('embed-vacuum');
// ?embed=map[&room=<id>]: only the model filling the window (the Home Assistant card "homeos-mapa-card").
// Not the same as html.embed-map, which is the vacuum embed's "Ver mapa" state.
const EMBED_MAP = new URLSearchParams(location.search).get('embed') === 'map';
if (EMBED_MAP) document.documentElement.classList.add('embed-mapa');

// Added to the Home Screen (iPhone, iPad), iOS can make the page shorter than the screen
// (100% stops short by about the status bar), which leaves a band under the room tabs. When
// the window spans the screen's width it is full screen: its height is the screen's.
function fitStandalone() {
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (!standalone) return;
  const portrait = innerHeight >= innerWidth;
  const [sw, sh] = portrait ? [Math.min(screen.width, screen.height), Math.max(screen.width, screen.height)]
    : [Math.max(screen.width, screen.height), Math.min(screen.width, screen.height)];
  const full = Math.abs(innerWidth - sw) < 2; // not Split View or a Stage Manager window
  document.documentElement.style.setProperty('--app-h', `${full ? Math.max(innerHeight, sh) : innerHeight}px`);
}
fitStandalone();
addEventListener('resize', fitStandalone);
addEventListener('orientationchange', () => setTimeout(fitStandalone, 300));
if (isTablet) document.documentElement.classList.add('tablet');

// ?safeTop=62&safeBottom=34 stands in for a phone's safe areas when its layout is looked at in a browser.
for (const edge of ['top', 'bottom']) {
  const px = Number(new URLSearchParams(location.search).get(edge === 'top' ? 'safeTop' : 'safeBottom'));
  if (isTouch && px) document.documentElement.style.setProperty(`--safe-${edge}-preview`, `${px}px`);
}

// Modo leve, for an older iPad: the 3D view drawn at pixel ratio 1 and without the glow
// (three/world.js). Kept on this device (the menu on a tablet, or ?lite=1).
const LITE_KEY = 'homeos.lite';
function liteMode() {
  if (new URLSearchParams(location.search).get('lite') === '1') return true;
  try { return localStorage.getItem(LITE_KEY) === '1'; } catch { return false; }
}
// (the camera box dims the model without blurring it there: style.css)
if (liteMode()) document.documentElement.classList.add('lite');
function setLiteMode(on) {
  try { if (on) localStorage.setItem(LITE_KEY, '1'); else localStorage.removeItem(LITE_KEY); } catch { /* private mode */ }
}

// "Sempre noite": keeps the model at night instead of following the sun (three/world.js). Per device:
// 'cycle' (default) or 'night'.
const DAYLIGHT_KEY = 'homeos.daylight';
function alwaysNight() {
  try { return localStorage.getItem(DAYLIGHT_KEY) === 'night'; } catch { return false; }
}
function setAlwaysNight(on) {
  try { if (on) localStorage.setItem(DAYLIGHT_KEY, 'night'); else localStorage.removeItem(DAYLIGHT_KEY); } catch { /* private mode */ }
}

// The HA edition's loading screen (put in app.html by scripts/deploy-ha.sh): a line of what
// it is doing, then it fades out once the panel is on screen.
const splash = document.getElementById('splash');
const splashSays = (text) => { const el = splash?.querySelector('.splash-text'); if (el) el.textContent = text; };
function hideSplash() {
  if (!splash) return;
  splash.classList.add('gone');
  setTimeout(() => splash.remove(), 450);
}

// The plan the Mac sent to Home Assistant (menu → Enviar para o Home Assistant), kept in the
// config of a hidden dashboard. None yet, or not reachable: the plan bundled with the app.
const SYNCED_AT = 'homeos:synced-at';
async function syncedPlan(ha) {
  if (new URLSearchParams(location.search).get('plan')) return null; // ?plan= picks a file on purpose
  try {
    const data = (await ha.call({ type: 'lovelace/config', url_path: 'homeos-dados' }))?.homeos;
    return data?.plan?.rooms ? data : null;
  } catch {
    return null;
  }
}

function fatal(title, error, message = 'Não foi possível carregar a planta. Corrija o arquivo e recarregue, ou escolha outra planta pelo ícone da barra de menu.') {
  hideSplash();
  console.error(error);
  app.replaceChildren(h('div.fatal', h('h1', title), message,
    h('code', String(error?.message || error))));
  post('ready', { error: String(error?.message || error) });
}

// WebGL can be refused for a moment (page in the background, too many contexts, little GPU
// memory). Show a notice over the page and try again: when the page comes back to the screen,
// and on a growing delay while it is visible. Resolves with the world once one is born.
function createWorldRetrying(make) {
  const DELAYS = [2000, 5000, 15000, 30000, 60000];
  return new Promise((resolve) => {
    let overlay = null;
    let timer = 0;
    let attempt = 0;
    let lastTry = 0;
    const events = [[document, 'visibilitychange'], [window, 'pageshow'], [window, 'focus']];
    function attemptNow(force = false) {
      clearTimeout(timer);
      timer = 0;
      if (document.hidden && !force) return; // the next visibilitychange tries again (the first try runs even hidden: the Mac boots its panel unseen)
      if (!force && performance.now() - lastTry < 800) return schedule(); // focus + pageshow arrive together
      lastTry = performance.now();
      let created;
      try {
        created = make();
      } catch (error) {
        console.error(error);
        show(error);
        post('ready', { error: String(error?.message || error) });
        schedule();
        return;
      }
      for (const [target, type] of events) target.removeEventListener(type, onSign);
      overlay?.remove();
      resolve(created);
    }
    const onSign = () => attemptNow();
    function schedule() {
      clearTimeout(timer);
      if (document.hidden) return;
      timer = setTimeout(attemptNow, DELAYS[Math.min(attempt++, DELAYS.length - 1)]);
    }
    function show(error) {
      hideSplash();
      const box = h('div.fatal', h('h1', 'Mapa 3D indisponível'),
        'O navegador não liberou o 3D agora. Isso costuma passar sozinho; o mapa tenta de novo quando a página volta para a tela.',
        h('code', String(error?.message || error)),
        h('button', { type: 'button', onclick: () => { attempt = 0; attemptNow(true); } }, 'Tentar de novo'));
      if (overlay) overlay.replaceChildren(box);
      else { overlay = h('div.fatal-wrap', box); document.body.append(overlay); }
    }
    for (const [target, type] of events) target.addEventListener(type, onSign);
    attemptNow(true);
  });
}

async function boot() {
  let config;
  let raw;
  // The tablet edition reaches Home Assistant by itself (it may first go to HA's login page),
  // and takes the plan the Mac sent there, if any.
  splashSays(isHA ? 'Conectando ao Home Assistant…' : 'Carregando…');
  const haReady = isHA ? connectHA() : null;
  let synced = null;
  if (haReady) {
    try { synced = await syncedPlan(await haReady); } catch { /* the states will say what is wrong */ }
  }
  splashSays('Montando a casa…');
  try {
    raw = synced?.plan || await loadRawConfig();
    // Devices added to the bundled plan after the Mac last sent its own (the Apple TV): added too.
    if (synced?.plan) {
      try {
        const bundled = await loadRawConfig();
        const rooms = new Set((raw.rooms || []).map((r) => r.id));
        const have = new Set((raw.tvs || []).map((t) => t.id));
        const extra = (bundled.tvs || []).filter((t) => !have.has(t.id) && rooms.has(t.room));
        if (extra.length) raw = { ...raw, tvs: [...(raw.tvs || []), ...extra] };
        if (!raw.weather && bundled.weather) raw = { ...raw, weather: bundled.weather };
        // the vacuum (and how its map is matched) follows the bundled plan too
        if (!raw.vacuums && bundled.vacuums) raw = { ...raw, vacuums: bundled.vacuums.filter((v) => rooms.has(v.room)) };
        // the cameras' page: its controls and the cameras' zones follow the bundled plan
        if (bundled.cameraControls) raw = { ...raw, cameraControls: bundled.cameraControls };
        if (raw.cameras?.length) {
          const zones = new Map((bundled.cameras || []).filter((c) => c.zones).map((c) => [c.id, c.zones]));
          raw = { ...raw, cameras: raw.cameras.map((c) => (!c.zones && zones.has(c.id) ? { ...c, zones: zones.get(c.id) } : c)) };
        }
      } catch { /* the plan as sent */ }
    }
    // A plan sent from the Mac before the gate's camera view existed: taken from the bundled plan.
    if (synced?.plan && raw.cameras?.length && !raw.cameras.some((c) => c.gateView)) {
      try {
        const views = new Map(((await loadRawConfig()).cameras || []).filter((c) => c.gateView).map((c) => [c.id, c]));
        raw = { ...raw, cameras: raw.cameras.map((c) => (views.has(c.id)
          ? { ...c, gateView: views.get(c.id).gateView, gateSlot: views.get(c.id).gateSlot } : c)) };
      } catch { /* the gate shows its room's camera then */ }
    }
    // A plan sent from the Mac before the cameras existed: they come from the bundled plan.
    if (synced?.plan && !raw.cameras) {
      try {
        const rooms = new Set((raw.rooms || []).map((r) => r.id));
        raw = { ...raw, cameras: ((await loadRawConfig()).cameras || []).filter((c) => rooms.has(c.room)) };
      } catch { /* no cameras then */ }
    }
    config = normalize(structuredClone(raw));
  } catch (error) {
    fatal('Não foi possível abrir esta casa', error);
    return;
  }
  if (synced?.arrangement) {
    // the cards as arranged on the Mac, once per sending (rearranging here still sticks)
    let seen = 0;
    try { seen = Number(localStorage.getItem(SYNCED_AT)) || 0; } catch { /* private mode */ }
    if (synced.savedAt > seen) {
      adoptArrangement(config.name, synced.arrangement);
      try { localStorage.setItem(SYNCED_AT, String(synced.savedAt)); } catch { /* private mode */ }
    }
  }
  const store = createStore(config);
  const linked = [...config.lights, ...config.acs].some(isLinked);
  // Never invent a starting state for real hardware: it reports its own.
  if (!store.restored && !linked) {
    // First launch: start with something worth looking at.
    const first = config.scenes.find((s) => s.id === 'cozy') || config.scenes[1] || config.scenes[0];
    if (first) store.applyScene(first.id);
    if (config.acs[0]) store.setAC(config.acs[0].id, { on: true, target: 23 });
  }

  let world;
  // the cameras' line to Home Assistant: the page's own on the HA edition, Swift's token in the apps
  const cameraAccess = createCameraAccess({ ha: haReady });
  // The robot vacuum. Without Home Assistant (the dev server) a made-up one plays, or with
  // ?vacuumDemo anywhere.
  const vacuum = config.vacuums.length ? createVacuum({
    config, access: cameraAccess,
    demo: new URLSearchParams(location.search).has('vacuumDemo') || (import.meta.env.DEV && !cameraAccess.available),
  }) : null;
  const panel = createPanel(app, config, store, {
    cameraAccess, vacuum,
    onFocus: (target) => world?.focus(target),
    onMenu: (anchor, reason) => {
      if (reason === 'escape') post('close');
      else if (reason === 'agent') post('openAgent');
      else if (isPhone && !isTablet) post('openSettings'); // plans, sync and sign-in are native screens there
      else planMenu(anchor);
    },
  });

  world = await createWorldRetrying(() => createWorld(panel.canvas, config, store, {
      lite: liteMode(),
      alwaysNight: alwaysNight(),
      vacuum: vacuum?.available ? vacuum : null,
      onHover: panel.showTooltip,
      onPin: panel.placePin,
      onPick(target) {
        if (!target) return;
        // the map card has no sheets: lamps (their pin) and rooms only
        if (EMBED_MAP && !['light', 'room'].includes(target.kind)) return;
        if (['light', 'ac', 'tv', 'gate', 'vacuum'].includes(target.kind)) { haptic('light'); panel.show(target); }
        else if (target.kind === 'room') panel.pickRoom(target.id);
      },
  }));
  // Leaving the page for good frees the GL context at once (matters inside HA's iframes);
  // a page kept in the back/forward cache (persisted) must stay alive.
  window.addEventListener('pagehide', (ev) => { if (!ev.persisted) world?.dispose(); });

  panel.attach(world);
  // read while the model is on screen and the page is visible
  if (vacuum?.available) vacuum.attach(panel.canvas);
  hideSplash();
  if (EMBED_MAP) {
    const room = new URLSearchParams(location.search).get('room');
    if (room && config.rooms.some((r) => r.id === room)) panel.pickRoom(room);
  }

  if (haReady) {
    // Commands wait for the connection; the states arrive as soon as it is up.
    const send = haReady.then((ha) => attachHomeAssistant(ha, config, store, {
      onStatus: (status, error) => { if (status === 'error') panel.toast(`Home Assistant: ${error?.message || error}`); },
    }));
    send.catch((error) => panel.toast(`Sem conexão com o Home Assistant: ${error?.message || error}`));
    setTransport(async (type, payload) => (await send)(type, payload));
  }

  // A phone stacks the stage over the controls; a wide or folded one (iPhone Duo) may put
  // them side by side or break them at the fold (ui/layout.js). The native app reports
  // the fold whenever the hinge moves.
  const root = document.documentElement;
  // The tablet's header is a floating glass bar whose height follows its text: the controls
  // and the sheets start just below it. Only its height is measured here (--head-h); where it
  // sits comes from the safe area in style.css (--head-bottom), so the iPad's status bar
  // arriving late or a rotation moving the bar never leaves the panel under it.
  // (the Mac too: its expanded window takes the tablet's layout)
  {
    const head = app.querySelector('.card .top');
    const setHead = () => head && root.style.setProperty('--head-h', `${Math.round(head.offsetHeight)}px`);
    if (head) new ResizeObserver(setHead).observe(head);
    setHead();
  }
  // ?fold=455,0,40,669 stands in for a half-folded iPhone Duo's fold (x,y,width,height) in a browser.
  const [fx, fy, fw, fh] = (new URLSearchParams(location.search).get('fold') || '').split(',').map(Number);
  let fold = window.__HOUSE_BOOT__?.fold || (fh ? { x: fx, y: fy, width: fw, height: fh } : null);
  let layout = null;
  let wasWide = innerWidth >= 600;
  function applyLayout() {
    if (EMBED || EMBED_MAP) return; // the embed lays itself out in CSS: the model and the sheet, split or stacked
    if (!isTouch) {
      // the Mac's window back in the menu bar: the card as it always was
      if (layout) {
        layout = null;
        root.classList.remove('split', 'table');
        root.style.removeProperty('--split-start');
        root.style.removeProperty('--split-end');
      }
      return;
    }
    const next = phoneLayout(innerWidth, innerHeight, fold, { tablet: isTablet });
    const wide = innerWidth >= 600;
    // Opening a Duo replays the sweep the panel plays when it appears.
    if (layout && wide && !wasWide) world.intro();
    wasWide = wide;
    if (sameLayout(layout, next)) return;
    const moved = layout && layout.kind !== next.kind;
    layout = next;
    root.classList.toggle('split', next.kind === 'split');
    root.classList.toggle('table', next.kind === 'table');
    for (const [name, px] of [['--split-start', next.start], ['--split-end', next.end]]) {
      if (px == null) root.style.removeProperty(name);
      else root.style.setProperty(name, `${Math.round(px)}px`);
    }
    if (moved) { panel.relayout(); applyInsets(); }
  }
  incoming.setFold = (rect) => { fold = rect || null; applyLayout(); };
  window.addEventListener('resize', applyLayout);
  applyLayout();

  // The map lives in its own rounded box (the .stage's --map-* edges in style.css), below the
  // header and clear of the controls: nothing covers it, so the camera needs no insets.
  function applyInsets() { world.setInsets(0, 0); }
  applyInsets();
  new ResizeObserver(() => (isTouch ? applyInsets() : world.resize())).observe(panel.canvas);

  const show = () => { world.setRunning(true); world.intro(); };
  const hide = () => { world.setRunning(false); };
  incoming.shown = show;
  incoming.hidden = () => { hide(); panel.closeSheet(); if (panel.room !== 'all') panel.selectRoom('all'); };
  incoming.setNotch = (x) => panel.setNotch(x);
  incoming.setDetached = (on) => panel.setDetached(on);
  // The Mac: the panel opened as a window of its own (the expand button), or back under the
  // menu bar. The window takes the iPad's layout lying down (style.css: html.ios.tablet.split).
  function setExpanded(on) {
    on = Boolean(on);
    setWide(on);
    root.classList.toggle('ios', on);
    root.classList.toggle('tablet', on);
    root.classList.toggle('expanded', on);
    applyLayout();
    applyInsets();
    panel.setExpanded(on);
    world.resize();
  }
  incoming.setExpanded = setExpanded;
  if (window.__HOUSE_BOOT__?.expanded) setExpanded(true);
  if (isTouch) {
    // Swiping in from the left edge goes back from a device sheet, as it does everywhere on iOS
    // (beside the 3D stage, from the sheet's own left edge).
    let edge = null;
    window.addEventListener('pointerdown', (ev) => {
      const left = layout?.kind === 'split' ? layout.end : 0;
      edge = ev.clientX >= left && ev.clientX - left < 28 ? { x: ev.clientX, y: ev.clientY } : null;
    }, true);
    window.addEventListener('pointerup', (ev) => {
      const swiped = edge && ev.clientX - edge.x > 56 && Math.abs(ev.clientY - edge.y) < 80;
      edge = null;
      if (swiped && panel.closeSheet()) haptic('light');
    }, true);
    window.addEventListener('pointercancel', () => { edge = null; }, true);
  }
  incoming.applyRemote = (update) => store.applyRemote(update);
  incoming.adopt = (state) => store.adopt(state);
  incoming.share = () => store.share();
  // Widgets and controls: what they changed while the app was away is run here, where it
  // reaches the devices; a widget's tap on a lamp or a scene opens that in the panel.
  incoming.widget = (actions) => {
    store.source = 'Widget';
    try {
      for (const action of [].concat(actions)) runWidgetAction(store, config, action);
    } finally {
      store.source = null;
    }
  };
  incoming.openDevice = (id) => {
    if (store.acCfg.has(id)) panel.openSheet({ kind: 'ac', id });
    else if (store.lightCfg.has(id)) panel.openSheet({ kind: 'light', id });
    else if (store.tvCfg.has(id)) panel.openSheet({ kind: 'tv', id });
    else if (config.rooms.some((r) => r.id === id)) { panel.closeSheet(); panel.selectRoom(id); }
  };
  // AI Access: an AI assistant's requests are run here, where the state of every device lives.
  const agent = createAgent({
    store, config, raw,
    render: (room) => renderShot(config, store, room),
    onAction: ({ client, summary }) => { if (summary) panel.toast(summary, client || 'AI'); },
  });
  incoming.agent = async (request) => {
    store.source = request.client || 'AI'; // the other views say who made the change
    try {
      return JSON.stringify(await agent.handle(request));
    } finally {
      store.source = null;
    }
  };
  incoming.agentLive = (live) => panel.setAgentLive(Boolean(live));
  panel.setAgentLive(Boolean(window.__HOUSE_BOOT__?.agentLive));
  // 'on', 'off' or 'needsApproval' (switched on, waiting to be allowed in System Settings).
  let openAtLogin = window.__HOUSE_BOOT__?.openAtLogin || 'off';
  incoming.openAtLogin = (state) => { openAtLogin = state; };

  store.onDeviceError = (id, message) => {
    const name = store.lightCfg.get(id)?.name || store.acCfg.get(id)?.name || id;
    panel.toast(`${name}: ${message}`);
    haptic('error');
  };
  // The loop pauses whenever the page is hidden; any sign of life resumes it.
  const resume = () => { if (!document.hidden) world.setRunning(true); };
  document.addEventListener('visibilitychange', () => (document.hidden ? hide() : resume()));
  for (const type of ['focus', 'pageshow', 'pointermove', 'pointerdown']) window.addEventListener(type, resume, { passive: true });

  function planMenu(anchor) {
    const current = window.__HOUSE_BOOT__?.plan ?? (new URLSearchParams(location.search).get('plan') || 'homeos');
    if (isTablet) {
      const full = document.fullscreenElement || document.webkitFullscreenElement;
      const canFull = isHA && (document.fullscreenEnabled || document.webkitFullscreenEnabled);
      openMenu(panel.anchorMenu, anchor, [
        { label: 'Editar os cartões', icon: icon('edit', 16, 2), action: () => panel.edit() },
        { label: 'Organizar o painel…', action: () => panel.organize() },
        {
          label: 'Cômodos no menu inferior',
          icon: panel.roomsAt === 'bottom' ? icon('check', 16, 2.4) : null,
          action: () => panel.setRoomsAt(panel.roomsAt === 'bottom' ? 'top' : 'bottom'),
        },
        {
          label: 'Modo leve (aparelho antigo)',
          icon: liteMode() ? icon('check', 16, 2.4) : null,
          action: () => { setLiteMode(!liteMode()); world.setLite(liteMode()); },
        },
{
          label: 'Sempre noite (sem ciclo dia/noite)',
          icon: alwaysNight() ? icon('check', 16, 2.4) : null,
          action: () => { setAlwaysNight(!alwaysNight()); world.setAlwaysNight(alwaysNight()); },
        },
        // the iOS app: the editor and the connection are native screens
        isPhone ? '-' : null,
        isPhone ? { label: 'Editar casa…', action: () => post('openEditor') } : null,
        isPhone ? { label: 'Ajustes…', action: () => post('openSettings') } : null,
        canFull ? '-' : null,
        canFull ? {
          label: full ? 'Sair da tela cheia' : 'Tela cheia',
          action: () => {
            const el = document.documentElement;
            if (full) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
            else (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
          },
        } : null,
        isHA ? { label: 'Recarregar', action: () => location.reload() } : null,
      ].filter(Boolean));
      return;
    }
    const items = DEMO_PLANS.map((p) => ({
      label: p.name,
      selected: p.id === current,
      icon: p.id === current ? icon('check', 16, 2.4) : null,
      action: () => {
        if (isNative) post('selectPlan', { plan: p.id });
        else location.search = `?plan=${p.id}`;
      },
    }));
    if (window.__HOUSE_BOOT__?.hasCustomPlan) {
      items.unshift({
        label: 'Minha casa · salva no editor',
        selected: current === 'custom',
        icon: current === 'custom' ? icon('check', 16, 2.4) : null,
        action: () => post('selectPlan', { plan: 'custom' }),
      });
    }
    // Editar: move, resize, hide and tag the cards (kept here, out of the way).
    items.push('-', { label: 'Editar os cartões', icon: icon('edit', 16, 2), action: () => panel.edit() });
    items.push({
        label: 'Sempre noite (sem ciclo dia/noite)',
        icon: alwaysNight() ? icon('check', 16, 2.4) : null,
        action: () => { setAlwaysNight(!alwaysNight()); world.setAlwaysNight(alwaysNight()); },
      },);
    if (isNative) {
      items.push(
        { label: 'Organizar o painel…', action: () => panel.organize() },
        {
          label: 'Cômodos no menu inferior',
          icon: panel.roomsAt === 'bottom' ? icon('check', 16, 2.4) : null,
          action: () => panel.setRoomsAt(panel.roomsAt === 'bottom' ? 'top' : 'bottom'),
        },
        { label: 'Editar casa…', action: () => post('openEditor') },
        EDITION.aiAccess ? { label: 'Acesso por IA…', action: () => post('openAgent') } : null,
        { label: 'Carregar planta…', action: () => post('loadPlan') },
        EDITION.platforms.includes('homeassistant') ? { label: 'Enviar para o Home Assistant…', action: sendToHA } : null,
        { label: 'Mostrar arquivo da planta', action: () => post('revealPlan') },
        '-',
        {
          label: openAtLogin === 'needsApproval' ? 'Abrir ao iniciar sessão — permitir nos Ajustes…' : 'Abrir ao iniciar sessão',
          icon: openAtLogin === 'on' ? icon('check', 16, 2.4) : null,
          action: () => post('setOpenAtLogin', { on: openAtLogin !== 'on' }),
        },
        { label: 'Ajustes…', action: () => post('openSettings') },
        { label: `Sair do ${EDITION.name}`, action: () => post('quit') });
    }
    openMenu(panel.anchorMenu, anchor, items);
  }

  // The plan in view and how its cards are arranged on this Mac go to Home Assistant, where
  // the HA edition (the iPad) reads them the next time it opens.
  function sendToHA() {
    panel.confirm({
      title: 'Enviar para o Home Assistant?',
      text: `A planta “${config.name}” e a organização dos cartões deste Mac vão para o Home Assistant. O painel do iPad passa a usar esta versão quando for aberto de novo.`,
      ok: 'Enviar',
    }, async () => {
      panel.toast('Enviando para o Home Assistant…', null, 'info');
      try {
        await call('sendToHA', { plan: raw, arrangement: rawArrangement(config.name) });
        panel.toast('Enviado. Recarregue o painel no iPad para ver.', null, 'info');
      } catch (error) {
        panel.toast(`Não foi possível enviar: ${error.message}`);
      }
    });
  }

  // ⌘, opens the Mac's Settings window, as in every Mac app (the panel has no menu bar of its own).
  if (isNative && !isPhone) {
    window.addEventListener('keydown', (ev) => {
      if (ev.metaKey && ev.key === ',') { ev.preventDefault(); post('openSettings'); }
    });
  }

  // the embed always shows a vacuum's sheet: the one named, else the first
  const opened = window.__HOUSE_BOOT__?.openDevice || new URLSearchParams(location.search).get('device')
    || (EMBED ? config.vacuums[0]?.id : null);
  if (store.acCfg.has(opened)) panel.openSheet({ kind: 'ac', id: opened });
  else if (store.lightCfg.has(opened)) panel.openSheet({ kind: 'light', id: opened });
  else if (store.tvCfg.has(opened)) panel.openSheet({ kind: 'tv', id: opened });
  else if (vacuum?.available && config.vacuums.some((v) => v.id === opened)) panel.openSheet({ kind: 'vacuum', id: opened });

  if (!isNative) show();
  post('ready', { summary: store.summary() });
  if (isNative) publishWidgets(config, store);
  window.__house = { store, world, panel, config, vacuum }; // handy in the dev console
}

// A still of the 3D model for an AI checking its own edit: a second, off-screen world
// rendered once and thrown away, so the panel's own view is left as it is.
async function renderShot(config, store, room) {
  const canvas = h('canvas', { style: { width: '100%', height: '100%', display: 'block' } });
  const holder = h('div', { style: { position: 'fixed', left: '-4000px', top: '0', width: '880px', height: '660px', pointerEvents: 'none' } }, canvas);
  document.body.append(holder);
  let shot;
  try {
    shot = createWorld(canvas, config, store, { onHover() {}, onPick() {} });
    shot.setInsets(0, 0);
    if (room) shot.focus({ kind: 'room', id: room });
    shot.settle(8);
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    shot?.dispose();
    holder.remove();
  }
}

const mode = window.__HOUSE_BOOT__?.mode || new URLSearchParams(location.search).get('mode') || 'panel';
if (mode === 'editor') {
  document.documentElement.classList.add('mode-editor');
  import('./editor/editor.js').then((m) => m.bootEditor(app)).catch((e) => fatal('O editor não conseguiu abrir', e));
} else if (mode === 'agent') {
  import('./agent/console.js').then((m) => m.bootConsole(app)).catch((e) => fatal('AI Access failed to start', e));
} else if (mode === 'island') {
  document.documentElement.classList.add('mode-island');
  import('./island/island.js').then((m) => m.bootIsland(app)).catch((e) => console.error(e));
} else {
  boot();
}
