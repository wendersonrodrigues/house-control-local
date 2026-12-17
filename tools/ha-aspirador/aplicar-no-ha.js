// Registra o card em pt-BR no Home Assistant e troca o card do painel "Aspirador" para ele.
// Uso: abrir o HA no navegador já logado como administrador, colar este arquivo no console
// (DevTools) e rodar. Pode rodar quantas vezes quiser (idempotente). Sem token: usa a sessão do HA.
// O instalar-card-ptbr.sh atualiza a linha VERSAO abaixo a cada instalação.
const VERSAO = '96a2a7381e';
const ARQ = '/local/homeos-cards/xiaomi-vac-card-ptbr.js';
const PAINEL = 'homeos-aspirador', VISAO = 'mapa';
const DE = 'custom:xiaomi-vac-card', PARA = 'custom:xiaomi-vac-card-ptbr';
const hass = document.querySelector('home-assistant').hass;
const log = [];

// (a) Recurso do Lovelace: uma única entrada para este arquivo, com ?v= atualizado.
const url = `${ARQ}?v=${VERSAO}`;
const recursos = await hass.callWS({ type: 'lovelace/resources' });
const meus = recursos.filter((r) => r.url.split('?')[0] === ARQ);
if (!meus.length) {
  await hass.callWS({ type: 'lovelace/resources/create', res_type: 'module', url });
  log.push('recurso criado: ' + url);
} else {
  const [primeiro, ...extras] = meus;
  if (primeiro.url !== url || primeiro.type !== 'module') {
    await hass.callWS({ type: 'lovelace/resources/update', resource_id: primeiro.id, res_type: 'module', url });
    log.push('recurso atualizado: ' + primeiro.url + ' -> ' + url);
  } else log.push('recurso já estava certo: ' + url);
  for (const e of extras) {
    await hass.callWS({ type: 'lovelace/resources/delete', resource_id: e.id });
    log.push('recurso duplicado removido: ' + e.url);
  }
}

// (b) Painel: troca custom:xiaomi-vac-card por custom:xiaomi-vac-card-ptbr na visão "mapa".
const config = await hass.callWS({ type: 'lovelace/config', url_path: PAINEL, force: true });
const visao = (config.views || []).find((v) => v.path === VISAO);
if (!visao) throw new Error(`visão "${VISAO}" não encontrada no painel ${PAINEL}`);
let trocados = 0, jaPtbr = 0;
const troca = (c) => {
  if (!c || typeof c !== 'object') return;
  if (c.type === DE) { c.type = PARA; trocados++; } else if (c.type === PARA) jaPtbr++;
  for (const k of ['cards']) if (Array.isArray(c[k])) c[k].forEach(troca);
};
(visao.cards || []).forEach(troca);
for (const s of visao.sections || []) (s.cards || []).forEach(troca);
if (trocados) {
  await hass.callWS({ type: 'lovelace/config/save', url_path: PAINEL, config });
  log.push(`painel ${PAINEL}/${VISAO}: ${trocados} card(s) trocado(s) para ${PARA}`);
} else log.push(`painel ${PAINEL}/${VISAO}: nada a trocar (${jaPtbr} já em ${PARA})`);

log.join('\n') + '\nRecarregue a página com cache limpo (Cmd+Shift+R).';
