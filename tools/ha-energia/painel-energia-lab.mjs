// Roda o painel-energia.js contra o HA do lab (ws://127.0.0.1:8123), com um callWS no lugar do `hass` do navegador.
// Uso: node tools/ha-energia/painel-energia-lab.mjs     (o lab precisa estar de pé: ./tools/lab/homeassistant.sh)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const token = readFileSync(join(aqui, '../lab/.ha/token'), 'utf8').trim();
const ws = new WebSocket('ws://127.0.0.1:8123/api/websocket');
let id = 0;
const pend = new Map();
await new Promise((ok, erro) => {
  ws.onerror = () => erro(new Error('não conectou ao lab em 127.0.0.1:8123'));
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: token }));
    else if (m.type === 'auth_ok') ok();
    else if (m.type === 'auth_invalid') erro(new Error('token recusado'));
    else if (m.type === 'result' && pend.has(m.id)) {
      const [res, rej] = pend.get(m.id);
      pend.delete(m.id);
      m.success ? res(m.result) : rej(m.error);
    }
  };
});
const callWS = (msg) => new Promise((res, rej) => {
  const i = ++id;
  pend.set(i, [res, rej]);
  ws.send(JSON.stringify({ ...msg, id: i }));
});
globalThis.__HOMEOS_HASS__ = { callWS };
// executa o MESMO arquivo que se cola no console (tem await no topo, por isso AsyncFunction)
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
await new AsyncFunction(readFileSync(join(aqui, 'painel-energia.js'), 'utf8'))();
if (process.argv.includes('--prefs')) console.log(JSON.stringify(await callWS({ type: 'energy/get_prefs' }), null, 1));
ws.close();
