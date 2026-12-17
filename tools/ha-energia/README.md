# Energia estimada

Pacote do Home Assistant que **estima** o consumo de energia da casa. Nenhum aparelho mede potência:
a potência de cada um é o estado (ligado/desligado) vezes um valor em watts que você configura.
Os números são aproximados, úteis para comparar aparelhos, não para conferir a conta de luz.

Só usa recursos nativos do HA (template, integration, utility_meter, input_number), sem HACS.

## O que aparece
Para cada aparelho: `sensor.<id>_potencia_estimada` (W) e `sensor.<id>_energia_estimada` (kWh, serve de
"dispositivo individual" no painel de Energia). Da casa toda: `sensor.casa_potencia_estimada`,
`sensor.casa_energia_estimada`, `sensor.casa_energia_estimada_hoje` e `_mes`, e o custo em R$
(`sensor.casa_custo_estimado_hoje` e `_mes`) pelo preço em `input_number.energia_preco_kwh`.

### Médias, projeção e ranking do mês
- `sensor.casa_custo_medio_diario` (R$/dia) e `sensor.casa_energia_media_diaria` (kWh/dia): total do mês dividido pelos
  dias decorridos no ciclo, com fração (mínimo de 1 hora). O início do ciclo é o atributo `last_reset` do
  `sensor.casa_energia_estimada_mes` (o medidor pode ter nascido no meio do mês); se faltar, vale o dia 1 às 00:00.
- `sensor.casa_custo_projetado_mes` (R$) e `sensor.casa_energia_projetada_mes` (kWh): média diária x dias do mês corrente.
  No começo do ciclo a projeção é instável (poucas horas de dados).
- `sensor.<id>_energia_estimada_mes` (kWh): um medidor mensal por aparelho ("<Nome> – energia no mês"). Alimentam o card
  "Quem mais gasta no mês" (5 maiores, com kWh e R$) na seção Energia do painel HomeOs (`tools/ha-painel/homeos_dash.js`).
  Logo depois de criados ficam `unknown` até a primeira mudança do sensor de energia (alguns minutos).

## Mudar as potências
Pela interface, sem mexer em YAML: Configurações → Dispositivos e serviços → Ajudantes, procure
`energia_w_` (ex.: "Spots da Sala – potência ligada (W)"). Os ares têm uma potência por faixa
(compressor, secar, ventilação, desligado). O valor fica guardado entre reinícios.
Os valores da tabela só são gravados na primeira vez. **Para reaplicar a tabela inteira depois de instalar
uma versão nova, desligue `input_boolean.energia_padroes_aplicados`** ("Energia – potências padrão já
aplicadas"): isso sobrescreve as suas correções.

## Aparelhos e contas (valores padrão)
**Luzes** (W da fita/lâmpada, sem a perda). As marcadas com fita têm potência = W x (1 + perda/100), com a
perda em `input_number.energia_perda_fontes` ("Perda das fontes de LED (%)", 0 a 30, padrão 10).

| Aparelho | W | Conta |
|---|---|---|
| Sala principal | 83,4 (fita) | perfil de 4,74 m + 3,60 m = 8,34 m de fita COB x 10 W/m |
| Cortina da Sala | 19,2 (fita) | ~1,2 m de fita Stella x 16 W/m |
| Luz central 1 e 2 da Sala | 24 cada | plafon Philips 24 W |
| Spots da Sala | 21 | 3 x PAR20 de 7 W |
| Luz do móvel | 0 | nada ligado hoje (fica na lista) |
| Mesa e Bancada da Cozinha | 48 cada (fita) | fita de LED |
| Spots da Cozinha | 35 | 5 x 7 W |
| Garagem | 24 | |
| Corredor | 50 | refletor |
| Quintal | 100 | refletor |
| Home Office: centro / spots / LED | 24 / 21 / 48 (fita) | spots: 3 x 7 W |
| Suíte: LED / centro | 48 (fita) / 24 | |
| Circulação: centro / LED | 24 / 30 (fita) | |

**Ares** (compressor / secar / ventilação / desligado, em W; usam `hvac_action`):
- Ar do Quarto (Springer Midea Xtreme Save Connect 12.000 BTU inverter, 42AGVCC12M5, ~1065 W nominal): 650 / 400 / 35 / 1,5.
- Ar da Sala (Midea AI Ecomaster 18.000 BTU inverter, 42EZVCA18M5): 950 / 550 / 40 / 1,5.

**MacBook Pro (pelo monitor na entrada Mac)**: ligado (30 W, `energia_w_macbook`) quando
`media_player.home_office_monitor_lg_webos` está ligado (on/playing/paused/idle/buffering) **e** o atributo
`source` é "Mac"; senão espera de 0,5 W (`energia_w_macbook_espera`). Não precisa de sensor no Mac.

**Robô aspirador X20 Pro** (`aspirador`): mede o que sai da tomada da estação.
`sensor.robo_aspirador_charging_status` = `charging` → carregando 24 W (estação 19,6 V x 1,2 A); senão
`sensor.robo_aspirador_state` = `station_cleaning` → lavando o pano 30 W; senão (inclusive indisponível) →
espera 3 W. Limpando, ele gasta a bateria, que entra depois como carga.

**Aparelhos 24 h (constantes)**, cada parte com o seu ajudante e UM sensor de potência (a soma) por aparelho:
- Servidor HP (EliteBook 8440p, HA) 16 W · Servidor Dell (Inspiron 5378, Frigate) 20 W.
- Geladeira Electrolux IW43S (389 L): 45 W (≈32 kWh/mês, estimativa da linha inverter AAA+; a etiqueta do modelo não foi achada).
- Rede (Wi-Fi e switches) = 23 W: roteador Archer AX72 10 + mesh EX511 8 + switch LS1005G 2 + switch TL-SG108 3.
- Câmeras e NVR = 27 W: NVR Anbiux 8 canais (sem HD) 5 + 3 câmeras Wi-Fi duplas 15 (5 W cada) + 2 câmeras Wi-Fi internas 7 (3,5 W cada).

Os ids antigos `servidor_casa` e `servidor_cameras` saíram; o `painel-energia.js` os tira do painel de Energia
(lista `REMOVIDOS` em `gerar.py`).

## Acrescentar aparelho
1. Edite a TABELA no topo de `gerar.py`.
2. `python3 tools/ha-energia/gerar.py` (gera `energia_estimada.yaml` e `painel-energia.js`).
3. `./tools/ha-energia/instalar.sh` (copia para `/config/packages/`, confere a configuração; não reinicia).
4. Reinicie o HA. Aparelho novo começa com potência 0 até você ajustá-la nos Ajudantes
   (ou desligue `input_boolean.energia_padroes_aplicados` para regravar a tabela inteira).

## Pôr no painel de Energia
Com o HA aberto no navegador, logado como administrador: cole `painel-energia.js` no console e rode.
Ele acrescenta os aparelhos como dispositivos individuais, tira os da lista `REMOVIDOS` (e imprime o que tirou),
sem apagar mais nada que já exista nem duplicar.
Pode rodar de novo depois de acrescentar aparelhos.

**Fonte de rede estimada.** O script também põe `sensor.casa_energia_estimada` como fonte de **rede (grid)**, com o
preço lido de `input_number.energia_preco_kwh`, para o painel de Energia mostrar o custo em R$ (esquema:
`{type:'grid', flow_from:[{stat_energy_from, stat_cost:null, entity_energy_price:'input_number.energia_preco_kwh',
number_energy_price:null}], flow_to:[], cost_adjustment_day:0}`). **Atenção: essa "rede" é o TOTAL ESTIMADO da casa,
não a medição da Equatorial.** Quando a geração solar (inversor Solis) entrar no painel, isso terá de ser revisto
(a rede real passa a ser consumo menos solar). O HA só aceita uma fonte de rede: se já existir uma, o fluxo é acrescentado
a ela; se o stat já estiver lá, nada muda. As outras fontes são preservadas. As estatísticas começam a aparecer na hora seguinte.

## Lab
`./tools/lab/homeassistant.sh` já carrega o pacote. `node tools/ha-energia/painel-energia-lab.mjs`
roda o `painel-energia.js` contra o lab.

## Atenção
- Entidade indisponível nunca zera os sensores: usa a potência de espera (ou 0 quando não há espera).
