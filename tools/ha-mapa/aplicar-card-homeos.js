// Registra o recurso do card homeos-mapa-card no Home Assistant (Módulo JavaScript, com ?v=).
// Uso: abrir o HA já logado como administrador, colar este arquivo no console (DevTools) e rodar.
// Idempotente. Sem token: usa a sessão do HA. NÃO mexe em nenhum painel: o card se adiciona pelo
// seletor "Adicionar card" (ou por YAML). O instalar-card-homeos.sh atualiza a linha VERSAO.
const VERSAO = '7b6178cac1';
const ARQ = '/local/homeos-cards/homeos-mapa-card.js';
const hass = document.querySelector('home-assistant').hass;
const log = [];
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
log.join('\n') + '\nRecarregue a página com cache limpo (Cmd+Shift+R).';
