// GERADO por tools/ha-energia/gerar.py: não edite à mão.
// Acrescenta ao painel de Energia do Home Assistant os sensores de energia ESTIMADA de cada aparelho
// (sensor.<id>_energia_estimada) como "dispositivos individuais" e o total estimado como fonte de rede. Mantém tudo o que já existe e não duplica.
// Uso: abrir o HA no navegador logado como administrador, colar este arquivo no console (DevTools) e rodar.
// Pode rodar quantas vezes quiser. Sem token: usa a sessão do HA.
const APARELHOS = [
  {
    "id": "sala_principal",
    "nome": "Sala principal"
  },
  {
    "id": "sala_cortina",
    "nome": "Cortina da Sala"
  },
  {
    "id": "sala_de_estar_luz_central_1",
    "nome": "Luz central 1 da Sala"
  },
  {
    "id": "sala_de_estar_luz_central_2",
    "nome": "Luz central 2 da Sala"
  },
  {
    "id": "sala_de_estar_spots_da_sala",
    "nome": "Spots da Sala"
  },
  {
    "id": "sala_de_estar_luz_do_movel",
    "nome": "Luz do móvel"
  },
  {
    "id": "cozinha_mesa",
    "nome": "Mesa da Cozinha"
  },
  {
    "id": "cozinha_bancada",
    "nome": "Bancada da Cozinha"
  },
  {
    "id": "cozinha_spots",
    "nome": "Spots da Cozinha"
  },
  {
    "id": "garagem",
    "nome": "Garagem"
  },
  {
    "id": "corredor",
    "nome": "Corredor"
  },
  {
    "id": "quintal",
    "nome": "Quintal"
  },
  {
    "id": "home_office_centro",
    "nome": "Centro do Home Office"
  },
  {
    "id": "home_office_spots",
    "nome": "Spots do Home Office"
  },
  {
    "id": "home_office_led",
    "nome": "LED do Home Office"
  },
  {
    "id": "suite_led",
    "nome": "LED da Suíte"
  },
  {
    "id": "suite_centro",
    "nome": "Centro da Suíte"
  },
  {
    "id": "circulacao_centro",
    "nome": "Centro da Circulação"
  },
  {
    "id": "circulacao_led",
    "nome": "LED da Circulação"
  },
  {
    "id": "ar_sala",
    "nome": "Ar da Sala"
  },
  {
    "id": "ar_quarto",
    "nome": "Ar do Quarto"
  },
  {
    "id": "tv_sala",
    "nome": "TV da Sala (LG 55)"
  },
  {
    "id": "monitor_home_office",
    "nome": "Monitor do Home Office (LG 34)"
  },
  {
    "id": "apple_tv",
    "nome": "Apple TV"
  },
  {
    "id": "alexa_home_office",
    "nome": "Alexa do Home Office"
  },
  {
    "id": "macbook",
    "nome": "MacBook Pro (pelo monitor na entrada Mac)"
  },
  {
    "id": "aspirador",
    "nome": "Robô aspirador X20 Pro"
  },
  {
    "id": "servidor_hp",
    "nome": "Servidor HP (EliteBook 8440p, HA)"
  },
  {
    "id": "servidor_dell",
    "nome": "Servidor Dell (Inspiron 5378, Frigate)"
  },
  {
    "id": "geladeira",
    "nome": "Geladeira Electrolux IW43S (389 L)"
  },
  {
    "id": "geladeira_sogro",
    "nome": "Geladeira Panasonic NR-BT47 435 L (casa do sogro)"
  },
  {
    "id": "freezer_sogro",
    "nome": "Freezer Midea MDRC207 145 L (casa do sogro)"
  },
  {
    "id": "rede",
    "nome": "Rede (Wi-Fi e switches)"
  },
  {
    "id": "cameras",
    "nome": "Câmeras e NVR"
  }
];
// Aparelhos de versões antigas, tirados do painel de Energia (o resto é preservado).
const REMOVIDOS = ["sensor.servidor_casa_energia_estimada", "sensor.servidor_cameras_energia_estimada"];
const hass = globalThis.__HOMEOS_HASS__ ?? document.querySelector('home-assistant').hass;
const log = [];
let prefs = {};
try {
  prefs = await hass.callWS({ type: 'energy/get_prefs' });
} catch (e) {
  log.push('energy/get_prefs sem preferências ainda (' + (e && (e.code || e.message) || e) + '): começando vazio');
}
const energy_sources = prefs.energy_sources || [];
// "Rede" ESTIMADA: o consumo total estimado da casa (sensor.casa_energia_estimada) como fonte de rede, com o
// preço do kWh vindo de input_number.energia_preco_kwh, para o painel de Energia mostrar o custo em R$.
// ATENÇÃO: isto NÃO é a medição da Equatorial, é a soma das estimativas dos aparelhos. Quando a geração solar
// (inversor Solis) entrar no painel, esta fonte terá de ser revista (a rede real passa a ser consumo menos solar).
// Dois formatos: o HA 2026.12+ tem fontes de rede "unificadas" (uma por ligação, stat_energy_from na própria
// fonte, várias permitidas); o antigo (até 2026.11) tem UMA fonte com flow_from/flow_to. Tenta o novo e, se o
// HA recusar o formato, usa o antigo (acrescentando o fluxo à fonte de rede que já existir). Nada mais é mexido.
const GRID_STAT = 'sensor.casa_energia_estimada';
const PRICE = 'input_number.energia_preco_kwh';
const GRID_FLOW = { stat_energy_from: GRID_STAT, stat_cost: null, entity_energy_price: PRICE, number_energy_price: null };
const GRID_NEW = { type: 'grid', name: 'Casa (estimado)', stat_energy_from: GRID_STAT, stat_energy_to: null, stat_cost: null,
  entity_energy_price: PRICE, number_energy_price: null, stat_compensation: null, entity_energy_price_export: null,
  number_energy_price_export: null };
let sourcesLegacy = null;
const temRede = energy_sources.some((s) => s.type === 'grid'
  && (s.stat_energy_from === GRID_STAT || (s.flow_from || []).some((f) => f.stat_energy_from === GRID_STAT)));
if (temRede) {
  log.push('rede estimada: já estava no painel de Energia');
} else {
  const legacy = JSON.parse(JSON.stringify(energy_sources));
  const g = legacy.find((s) => s.type === 'grid' && Array.isArray(s.flow_from));
  if (g) g.flow_from.push(GRID_FLOW);
  else legacy.push({ type: 'grid', flow_from: [GRID_FLOW], flow_to: [], cost_adjustment_day: 0 });
  sourcesLegacy = legacy;
  energy_sources.push(GRID_NEW);
  log.push('rede estimada: fonte de rede criada (' + GRID_STAT + ')');
}
const device_consumption = [];
for (const d of prefs.device_consumption || []) {
  if (REMOVIDOS.includes(d.stat_consumption)) log.push('removido: ' + d.stat_consumption);
  else device_consumption.push(d);
}
const device_consumption_water = prefs.device_consumption_water || [];
const ja = new Set(device_consumption.map((d) => d.stat_consumption));
for (const a of APARELHOS) {
  const stat = `sensor.${a.id}_energia_estimada`;
  if (ja.has(stat)) continue;
  device_consumption.push({ stat_consumption: stat, name: a.nome });
  ja.add(stat);
  log.push('adicionado: ' + stat + ' (' + a.nome + ')');
}
if (log.every((l) => !l.startsWith('adicionado') && !l.startsWith('removido') && !l.includes('criada') && !l.includes('acrescentada'))) log.push('nada a mudar: todos já estavam no painel de Energia');
try {
  await hass.callWS({ type: 'energy/save_prefs', energy_sources, device_consumption, device_consumption_water });
} catch (e) {
  if (!sourcesLegacy || (e && e.code) !== 'invalid_format') throw e;
  await hass.callWS({ type: 'energy/save_prefs', energy_sources: sourcesLegacy, device_consumption, device_consumption_water });
  log.push('rede estimada: HA antigo, gravada no formato flow_from');
}
console.log(log.join('\n'));
