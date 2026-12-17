// Colourful weather icons (sun, moon, clouds, rain...) with volume, in the style of the phone
// widgets. One SVG element per call, viewBox 0 0 64 64, legible from 18px to 64px.
// Gradient ids are unique per instance, so many icons can share a page.

let seq = 0;
const NS = 'http://www.w3.org/2000/svg';

// a cloud 48 x 32 (local box); tone 'light' (white/blue) or 'dark' (storm grey)
const CLOUD = 'M13 32C6 32 2 27.5 2 22C2 16.5 6.5 12.5 12 12.5C13.5 6 19 2 25.5 2C32.5 2 37.5 6.5 38.5 12.8C43.5 13.5 47 17.5 47 22.5C47 28 43 32 37.5 32Z';

function defs(u, tone) {
  const c = tone === 'dark'
    ? ['#c3cedc', '#7d8ca2']
    : ['#ffffff', '#b4c8e0'];
  return `
  <linearGradient id="c${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient>
  <radialGradient id="s${u}" cx="0.38" cy="0.34" r="0.8"><stop offset="0" stop-color="#fff2a8"/><stop offset="0.45" stop-color="#ffc83d"/><stop offset="1" stop-color="#ff8f1f"/></radialGradient>
  <radialGradient id="h${u}" cx="0.38" cy="0.34" r="0.8"><stop offset="0" stop-color="#ffe08a"/><stop offset="0.45" stop-color="#ff8a2a"/><stop offset="1" stop-color="#e5261f"/></radialGradient>
  <linearGradient id="m${u}" x1="0.1" y1="0" x2="0.9" y2="1"><stop offset="0" stop-color="#f4f1ff"/><stop offset="0.55" stop-color="#cfd2f5"/><stop offset="1" stop-color="#8d94d6"/></linearGradient>
  <linearGradient id="d${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd0ff"/><stop offset="1" stop-color="#3a86f0"/></linearGradient>
  <linearGradient id="b${u}" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#fff29a"/><stop offset="1" stop-color="#ff9e1b"/></linearGradient>
  <linearGradient id="n${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#bfe3ff"/></linearGradient>
  <filter id="f${u}" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.6" flood-color="#06162c" flood-opacity="0.35"/></filter>`;
}

const cloud = (u, x, y, s = 1) => `
  <g transform="translate(${x} ${y}) scale(${s})" filter="url(#f${u})">
    <path d="${CLOUD}" fill="url(#c${u})"/>
    <path d="${CLOUD}" fill="none" stroke="#fff" stroke-opacity="0.55" stroke-width="0.9"/>
    <path d="M9 14.5C12 11 17 10.5 20 12" fill="none" stroke="#fff" stroke-opacity="0.85" stroke-width="1.6" stroke-linecap="round"/>
  </g>`;

function sun(u, cx, cy, r, hot) {
  const g = hot ? `h${u}` : `s${u}`;
  const ray = hot ? '#ff7a2a' : '#ffb52e';
  let rays = '';
  for (let i = 0; i < 8; i++) {
    rays += `<line x1="${cx}" y1="${cy - r - 4}" x2="${cx}" y2="${cy - r - 4 - (hot ? 7 : 5.5)}" transform="rotate(${i * 45} ${cx} ${cy})"/>`;
  }
  return `
  <g stroke="${ray}" stroke-width="${hot ? 3.6 : 3.2}" stroke-linecap="round">${rays}</g>
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${g})"/>
  <circle cx="${cx}" cy="${cy}" r="${r - 0.5}" fill="none" stroke="#fff" stroke-opacity="0.45" stroke-width="1"/>
  <ellipse cx="${cx - r * 0.35}" cy="${cy - r * 0.45}" rx="${r * 0.38}" ry="${r * 0.22}" fill="#fff" fill-opacity="0.5" transform="rotate(-30 ${cx - r * 0.35} ${cy - r * 0.45})"/>`;
}

// crescent opening to the upper right, centred near (cx, cy), radius r
function moon(u, cx, cy, r) {
  const p = `M${cx + r * 0.35} ${cy - r}A${r} ${r} 0 1 0 ${cx + r} ${cy + r * 0.35}A${r * 0.78} ${r * 0.78} 0 0 1 ${cx + r * 0.35} ${cy - r}Z`;
  return `
  <path d="${p}" fill="url(#m${u})" filter="url(#f${u})"/>
  <path d="${p}" fill="none" stroke="#fff" stroke-opacity="0.5" stroke-width="0.9"/>
  <circle cx="${cx - r * 0.35}" cy="${cy + r * 0.2}" r="${r * 0.14}" fill="#8d94d6" fill-opacity="0.45"/>
  <circle cx="${cx - r * 0.05}" cy="${cy + r * 0.55}" r="${r * 0.09}" fill="#8d94d6" fill-opacity="0.4"/>`;
}

const drops = (u, xs, y, len = 8, w = 3) => xs.map((x, i) =>
  `<line x1="${x + 2}" y1="${y + (i % 2) * 3}" x2="${x - 1}" y2="${y + (i % 2) * 3 + len}" stroke="url(#d${u})" stroke-width="${w}" stroke-linecap="round"/>`).join('');

const star = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#fff" fill-opacity="0.85"/>`;

const ART = {
  sun: (u) => sun(u, 32, 32, 12),
  hot: (u) => sun(u, 32, 32, 13, true),
  moon: (u) => moon(u, 30, 33, 17) + star(47, 16, 1.6) + star(53, 30, 1.1) + star(40, 9, 1),
  cloudSun: (u) => sun(u, 24, 24, 10) + cloud(u, 12, 24, 0.95),
  cloudMoon: (u) => moon(u, 26, 25, 13) + star(48, 12, 1.3) + cloud(u, 12, 26, 0.95),
  cloud: (u) => cloud(u, 3, 10, 0.62).replace('<g ', '<g opacity="0.75" ') + cloud(u, 10, 20, 1.05),
  drizzle: (u) => cloud(u, 8, 8, 1) + drops(u, [22, 32, 42], 44, 7, 2.8),
  rain: (u) => cloud(u, 8, 6, 1) + drops(u, [18, 26, 34, 42], 42, 10, 3) + drops(u, [22, 30, 38, 46], 50, 7, 3),
  storm: (u) => cloud(u, 8, 6, 1) + `<path d="M34 36L24 50H31L28 62L41 45H33.5L37 36Z" fill="url(#b${u})" stroke="#fff" stroke-opacity="0.6" stroke-width="0.8" stroke-linejoin="round"/>`
    + drops(u, [17, 46], 44, 7, 2.8),
  wind: (u) => `<g fill="none" stroke="url(#n${u})" stroke-width="4" stroke-linecap="round" filter="url(#f${u})">
    <path d="M8 24H38C45 24 47 14 40 13.5C37 13.3 35.5 15 35 17"/>
    <path d="M8 34H48C55 34 56 44 49 44.5C46 44.7 44.5 43 44 41"/>
    <path d="M14 44H30C35 44 36 51 31 51.5C29 51.7 28 50.5 27.7 49"/></g>`,
  fog: (u) => cloud(u, 8, 6, 1).replace('<g ', '<g opacity="0.9" ')
    + `<g stroke="#cfe0f2" stroke-width="3.4" stroke-linecap="round"><line x1="12" y1="44" x2="46" y2="44"/><line x1="20" y1="51" x2="54" y2="51"/><line x1="12" y1="58" x2="40" y2="58"/></g>`,
  snow: (u) => cloud(u, 8, 6, 1) + [20, 32, 44].map((x, i) => {
    const y = 48 + (i % 2) * 6;
    return `<g stroke="#eaf5ff" stroke-width="2.4" stroke-linecap="round"><line x1="${x - 3.5}" y1="${y}" x2="${x + 3.5}" y2="${y}"/><line x1="${x}" y1="${y - 3.5}" x2="${x}" y2="${y + 3.5}"/><line x1="${x - 2.5}" y1="${y - 2.5}" x2="${x + 2.5}" y2="${y + 2.5}"/><line x1="${x - 2.5}" y1="${y + 2.5}" x2="${x + 2.5}" y2="${y - 2.5}"/></g>`;
  }).join(''),
  hail: (u) => cloud(u, 8, 6, 1) + [[20, 48], [32, 54], [44, 48]].map(([x, y]) =>
    `<circle cx="${x}" cy="${y}" r="3.6" fill="url(#n${u})" stroke="#8fd0ff" stroke-width="1"/>`).join(''),
  alert: (u) => `<path d="M32 8C34 8 35.4 9 36.4 10.8L55.6 45C57.8 49 55 54 50.4 54H13.6C9 54 6.2 49 8.4 45L27.6 10.8C28.6 9 30 8 32 8Z" fill="url(#b${u})" filter="url(#f${u})"/>
    <path d="M32 8C34 8 35.4 9 36.4 10.8L55.6 45C57.8 49 55 54 50.4 54H13.6C9 54 6.2 49 8.4 45L27.6 10.8C28.6 9 30 8 32 8Z" fill="none" stroke="#fff" stroke-opacity="0.55" stroke-width="1"/>
    <line x1="32" y1="24" x2="32" y2="38" stroke="#7a3a00" stroke-width="4.2" stroke-linecap="round"/><circle cx="32" cy="46" r="2.8" fill="#7a3a00"/>`,
};

/** names: sun, hot, moon, cloudSun, cloudMoon, cloud, drizzle, rain, storm, wind, fog, snow, hail, alert */
export const WEATHER_ICONS = Object.keys(ART);

export function weatherIcon(name, size = 24) {
  const u = `wx${++seq}`;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('wx-icon');
  const dark = ['rain', 'storm', 'drizzle'].includes(name);
  svg.innerHTML = `<defs>${defs(u, dark ? 'dark' : 'light')}</defs>${(ART[name] || ART.alert)(u)}`;
  return svg;
}

const NIGHT_SWAP = { sun: 'moon', cloudSun: 'cloudMoon', hot: 'moon' };

/** icon name for an HA weather condition; `night` swaps sun for moon, `temp` >= 32 heats the sun */
export function iconNameFor(cond, night = false, temp = null) {
  let n = {
    'clear-night': 'moon', cloudy: 'cloud', exceptional: 'alert', fog: 'fog', hail: 'hail',
    lightning: 'storm', 'lightning-rainy': 'storm', partlycloudy: 'cloudSun', pouring: 'rain',
    rainy: 'drizzle', snowy: 'snow', 'snowy-rainy': 'snow', sunny: 'sun', windy: 'wind', 'windy-variant': 'wind',
  }[cond] || 'cloud';
  if (n === 'sun' && !night && typeof temp === 'number' && temp >= 32) n = 'hot';
  return night && NIGHT_SWAP[n] ? NIGHT_SWAP[n] : n;
}
