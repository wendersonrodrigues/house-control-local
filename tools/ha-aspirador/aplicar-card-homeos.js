// Registra o card homeos-aspirador-card no Home Assistant e o põe no TOPO da aba "x20-pro" do painel
// "homeos-aspirador". Uso: abrir o HA já logado como administrador, colar este arquivo no console
// (DevTools) e rodar. Idempotente (não duplica). Sem token: usa a sessão do HA. Não apaga nada.
// O instalar-card-homeos.sh atualiza a linha VERSAO abaixo a cada instalação.
const VERSAO = 'f8c472e4ed';
const ARQ = '/local/homeos-cards/homeos-aspirador-card.js';
const PAINEL = 'homeos-aspirador', VISAO = 'x20-pro';
const TIPO = 'custom:homeos-aspirador-card';
const CARD = { type: TIPO, entity: 'vacuum.x20_pro', battery: 'sensor.x20_pro_bateria', name: 'Aspirador' };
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

// (b) Painel: insere o card no topo da visão (se ainda não existir), sem tocar no resto.
const config = await hass.callWS({ type: 'lovelace/config', url_path: PAINEL, force: true });
const visao = (config.views || []).find((v) => v.path === VISAO);
if (!visao) throw new Error(`visão "${VISAO}" não encontrada no painel ${PAINEL}`);
const tem = (c) => !!c && typeof c === 'object' &&
  (c.type === TIPO || (Array.isArray(c.cards) && c.cards.some(tem)));
const existe = (visao.cards || []).some(tem) || (visao.sections || []).some((s) => (s.cards || []).some(tem));
if (existe) log.push(`painel ${PAINEL}/${VISAO}: card já existe, nada a fazer`);
else {
  if (Array.isArray(visao.sections) && visao.sections.length) {
    const sec = visao.sections[0];
    sec.cards = [{ ...CARD, grid_options: { columns: 'full' } }, ...(sec.cards || [])];
  } else visao.cards = [CARD, ...(visao.cards || [])];
  await hass.callWS({ type: 'lovelace/config/save', url_path: PAINEL, config });
  log.push(`painel ${PAINEL}/${VISAO}: card inserido no topo`);
}

log.join('\n') + '\nRecarregue a página com cache limpo (Cmd+Shift+R).';
