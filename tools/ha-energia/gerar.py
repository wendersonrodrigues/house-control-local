#!/usr/bin/env python3
"""Gera o pacote do Home Assistant com o consumo de energia ESTIMADO da casa
(energia_estimada.yaml) e o script do painel de Energia (painel-energia.js).

Nenhum aparelho mede potência: a potência é o estado (ligado/desligado) vezes um valor
configurado num input_number, que o usuário ajusta pela interface do HA.

Uso: python3 tools/ha-energia/gerar.py
Para acrescentar aparelho: edite a TABELA abaixo, gere de novo, instale e reinicie o HA.
"""
import json
import os

# ----------------------------------------------------------------------------------------
# TABELA DE APARELHOS (potências em W; são só os valores padrão, o usuário corrige pela interface)
# ----------------------------------------------------------------------------------------
LUZES = [  # (entidade, nome, W sem a perda, fita?, conta)  -> id = parte depois de "light."
    # fita? True = tem fonte de LED: a potência vira W x (1 + energia_perda_fontes / 100)
    # sala_principal: perfil de 4,74 m + 3,60 m = 8,34 m de fita COB a 10 W/m = 83,4 W
    ("light.sala_principal", "Sala principal", 83.4, True, "8,34 m de fita COB x 10 W/m"),
    # sala_cortina: ~1,2 m de fita Stella a 16 W/m = 19,2 W
    ("light.sala_cortina", "Cortina da Sala", 19.2, True, "~1,2 m de fita Stella x 16 W/m"),
    # plafons Philips de 24 W
    ("light.sala_de_estar_luz_central_1", "Luz central 1 da Sala", 24, False, "plafon Philips 24 W"),
    ("light.sala_de_estar_luz_central_2", "Luz central 2 da Sala", 24, False, "plafon Philips 24 W"),
    # 3 spots PAR20 de 7 W
    ("light.sala_de_estar_spots_da_sala", "Spots da Sala", 21, False, "3 x PAR20 de 7 W"),
    # nada ligado hoje: fica na lista com 0 W
    ("light.sala_de_estar_luz_do_movel", "Luz do móvel", 0, False, "nada ligado hoje"),
    ("light.cozinha_mesa", "Mesa da Cozinha", 48, True, "fita de LED (conta do usuário)"),
    ("light.cozinha_bancada", "Bancada da Cozinha", 48, True, "fita de LED (conta do usuário)"),
    # 5 spots de 7 W
    ("light.cozinha_spots", "Spots da Cozinha", 35, False, "5 x 7 W"),
    ("light.garagem", "Garagem", 24, False, "24 W"),
    ("light.corredor", "Corredor", 50, False, "refletor 50 W"),
    ("light.quintal", "Quintal", 100, False, "refletor 100 W"),
    ("light.home_office_centro", "Centro do Home Office", 24, False, "24 W"),
    ("light.home_office_spots", "Spots do Home Office", 21, False, "3 x 7 W"),
    ("light.home_office_led", "LED do Home Office", 48, True, "fita de LED (conta do usuário)"),
    ("light.suite_led", "LED da Suíte", 48, True, "fita de LED (conta do usuário)"),
    ("light.suite_centro", "Centro da Suíte", 24, False, "24 W"),
    ("light.circulacao_centro", "Centro da Circulação", 24, False, "24 W"),
    ("light.circulacao_led", "LED da Circulação", 30, True, "fita de LED (conta do usuário)"),
]
PERDA_FONTES = 10  # % a mais nos aparelhos com fita (perda das fontes de LED)
ARES = [  # (id, entidade, nome)
    ("ar_sala", "climate.central_sala", "Ar da Sala"),
    ("ar_quarto", "climate.central_quarto", "Ar do Quarto"),
]
# Potências por faixa de cada ar (compressor, secar, ventilação, desligado):
#   ar_quarto: Springer Midea Xtreme Save Connect 12.000 BTU inverter (42AGVCC12M5), ~1065 W nominal
#   ar_sala: Midea AI Ecomaster 18.000 BTU inverter (42EZVCA18M5)
AR_VALORES = {
    "ar_quarto": {"compressor": 650, "secar": 400, "ventilacao": 35, "desligado": 1.5},
    "ar_sala": {"compressor": 950, "secar": 550, "ventilacao": 40, "desligado": 1.5},
}
AR_FAIXAS = [  # (sufixo, nome, máximo, ícone)
    ("compressor", "compressor", 3000, "mdi:air-conditioner"),
    ("secar", "modo secar", 3000, "mdi:water-percent"),
    ("ventilacao", "ventilação", 500, "mdi:fan"),
    ("desligado", "desligado (espera)", 50, "mdi:power-sleep"),
]
ESTADOS_LIGADO = "['on','playing','paused','idle','buffering']"
MONITOR = "media_player.home_office_monitor_lg_webos"
# (id, entidade, nome, W ligado, W espera ou None, ícone, condição "ativo" em Jinja com a variável s)
MIDIAS = [
    ("tv_sala", "media_player.tv_lg", "TV da Sala (LG 55)", 110, 0.5, "mdi:television", f"s in {ESTADOS_LIGADO}"),
    ("monitor_home_office", MONITOR, "Monitor do Home Office (LG 34)", 45, 0.5,
     "mdi:monitor", f"s in {ESTADOS_LIGADO}"),
    ("apple_tv", "media_player.apple_tv", "Apple TV", 4, 0.3, "mdi:apple", f"s in {ESTADOS_LIGADO}"),
    ("alexa_home_office", "media_player.home_office_echo_show_familia", "Alexa do Home Office", 5, None,
     "mdi:amazon-alexa", "s not in ['unavailable','unknown']"),
    # MacBook: não há sensor próprio; vale o monitor ligado com a entrada (source) em "Mac"
    ("macbook", MONITOR, "MacBook Pro (pelo monitor na entrada Mac)", 30, 0.5, "mdi:laptop",
     f"s in {ESTADOS_LIGADO} and state_attr('{MONITOR}', 'source') == 'Mac'"),
]
# Robô aspirador: mede o que sai da tomada da estação. Limpando, gasta a bateria (entra depois como carga).
ASPIRADOR = dict(id="aspirador", nome="Robô aspirador X20 Pro", icone="mdi:robot-vacuum",
                 carregando=24,  # estação 19,6 V x 1,2 A
                 lavando=30,     # lavando o pano na estação
                 espera=3)
# Constantes 24 h: (id, nome, ícone, [(sufixo, nome da parte, W)]). Com uma parte só o input é energia_w_<id>;
# com várias, energia_w_<id>_<sufixo>, e o aparelho tem UM sensor de potência (soma) e UM de energia.
CONSTANTES = [
    ("servidor_hp", "Servidor HP (EliteBook 8440p, HA)", "mdi:server", [(None, "potência constante", 16)]),
    ("servidor_dell", "Servidor Dell (Inspiron 5378, Frigate)", "mdi:server-network",
     [(None, "potência constante", 20)]),
    # ≈32 kWh/mês, estimativa da linha inverter AAA+ (a etiqueta do modelo não foi achada)
    ("geladeira", "Geladeira Electrolux IW43S (389 L)", "mdi:fridge", [(None, "potência média", 45)]),
    # Na energia desta casa, mas ficam na casa ao lado (do sogro). Etiquetas fotografadas em 08/12/2026.
    # Panasonic NR-BT47BD2WA, 435 L frost free, 127 V, 2017, sem inverter: consumo do PBE não achado;
    # ~50 kWh/mês (frost free 435 L classe A antiga + idade) ≈ 70 W médios.
    ("geladeira_sogro", "Geladeira Panasonic NR-BT47 435 L (casa do sogro)", "mdi:fridge-outline",
     [(None, "potência média", 70)]),
    # Midea MDRC207SLA011, 145 L, degelo manual: etiqueta Inmetro 27,8 kWh/mês ≈ 39 W médios.
    ("freezer_sogro", "Freezer Midea MDRC207 145 L (casa do sogro)", "mdi:snowflake",
     [(None, "potência média", 39)]),
    ("rede", "Rede (Wi-Fi e switches)", "mdi:router-network", [
        ("roteador", "roteador Archer AX72", 10), ("mesh", "mesh EX511", 8),
        ("switch_ls1005g", "switch LS1005G", 2), ("switch_sg108", "switch TL-SG108", 3)]),
    ("cameras", "Câmeras e NVR", "mdi:cctv", [
        ("nvr", "NVR Anbiux 8 canais (sem HD)", 5), ("wifi_duplas", "3 câmeras Wi-Fi duplas (5 W cada)", 15),
        ("wifi_internas", "2 câmeras Wi-Fi internas (3,5 W cada)", 7)]),
]
# ids que existiam em versões antigas: o painel-energia.js os tira do painel de Energia
REMOVIDOS = ["servidor_casa", "servidor_cameras"]
PRECO_KWH = 0.93  # fatura Equatorial 10/2026: 0,933002 R$/kWh com tributos (tarifa 0,737796 sem)
# ----------------------------------------------------------------------------------------

AQUI = os.path.dirname(os.path.abspath(__file__))
T = " – "  # travessão usado nos nomes


def num(v):
    return repr(float(v)) if float(v) != int(v) else str(int(v))


def montar():
    """Lista única de aparelhos: id, nome, entradas (input_numbers) e o template do estado."""
    aps = []
    for ent, nome, w, fita, _conta in LUZES:
        i = ent.split(".", 1)[1]
        inp = f"input_number.energia_w_{i}"
        valor = f"states('{inp}') | float(0)"
        if fita:
            valor = f"({valor}) * (1 + states('input_number.energia_perda_fontes') | float(0) / 100)"
            valor = f"({valor}) | round(2)"
        aps.append(dict(
            id=i, nome=nome, icone="mdi:lightbulb",
            inputs=[(f"energia_w_{i}", f"{nome}{T}potência ligada (W)", w, 200, "mdi:lightbulb")],
            state=f"{{{{ {valor} if is_state('{ent}', 'on') else 0 }}}}"))
    for i, ent, nome in ARES:
        ins = [(f"energia_w_{i}_{suf}", f"{nome}{T}potência {n} (W)", AR_VALORES[i][suf], mx, ic)
               for suf, n, mx, ic in AR_FAIXAS]
        v = {suf: f"states('input_number.energia_w_{i}_{suf}') | float(0)" for suf, *_ in AR_FAIXAS}
        state = (
            f"{{%- set s = states('{ent}') -%}}\n"
            f"{{%- set a = state_attr('{ent}', 'hvac_action') -%}}\n"
            f"{{%- if s in ['unavailable','unknown'] -%}}{{{{ {v['desligado']} }}}}\n"
            f"{{%- elif a in ['cooling','heating'] -%}}{{{{ {v['compressor']} }}}}\n"
            f"{{%- elif a == 'drying' -%}}{{{{ {v['secar']} }}}}\n"
            f"{{%- elif a in ['fan','idle'] -%}}{{{{ {v['ventilacao']} }}}}\n"
            f"{{%- elif a == 'off' -%}}{{{{ {v['desligado']} }}}}\n"
            f"{{%- elif s in ['cool','heat','auto','heat_cool'] -%}}{{{{ {v['compressor']} }}}}\n"
            f"{{%- elif s == 'dry' -%}}{{{{ {v['secar']} }}}}\n"
            f"{{%- elif s == 'fan_only' -%}}{{{{ {v['ventilacao']} }}}}\n"
            f"{{%- else -%}}{{{{ {v['desligado']} }}}}\n"
            f"{{%- endif -%}}")
        aps.append(dict(id=i, nome=nome, icone="mdi:air-conditioner", inputs=ins, state=state, multi=True))
    for i, ent, nome, w, esp, ic, cond in MIDIAS:
        ins = [(f"energia_w_{i}", f"{nome}{T}potência ligado (W)", w, 500, ic)]
        fora = "0"
        if esp is not None:
            ins.append((f"energia_w_{i}_espera", f"{nome}{T}potência em espera (W)", esp, 50, "mdi:power-sleep"))
            fora = f"states('input_number.energia_w_{i}_espera') | float(0)"
        state = (f"{{%- set s = states('{ent}') -%}}\n"
                 f"{{{{ states('input_number.energia_w_{i}') | float(0) if ({cond}) else {fora} }}}}")
        aps.append(dict(id=i, nome=nome, icone=ic, inputs=ins, state=state, multi=True))
    A = ASPIRADOR
    i = A["id"]
    ins = [(f"energia_w_{i}", f"{A['nome']}{T}potência carregando (W)", A["carregando"], 500, "mdi:battery-charging"),
           (f"energia_w_{i}_lavando", f"{A['nome']}{T}potência lavando o pano (W)", A["lavando"], 500, "mdi:water"),
           (f"energia_w_{i}_espera", f"{A['nome']}{T}potência em espera (W)", A["espera"], 100, "mdi:power-sleep")]
    state = (f"{{%- set c = states('sensor.robo_aspirador_charging_status') -%}}\n"
             f"{{%- set e = states('sensor.robo_aspirador_state') -%}}\n"
             f"{{%- if c == 'charging' -%}}{{{{ states('input_number.energia_w_{i}') | float(0) }}}}\n"
             f"{{%- elif e == 'station_cleaning' -%}}{{{{ states('input_number.energia_w_{i}_lavando') | float(0) }}}}\n"
             f"{{%- else -%}}{{{{ states('input_number.energia_w_{i}_espera') | float(0) }}}}\n"
             f"{{%- endif -%}}")
    aps.append(dict(id=i, nome=A["nome"], icone=A["icone"], inputs=ins, state=state, multi=True))
    for i, nome, ic, partes in CONSTANTES:
        ins, termos = [], []
        for suf, pn, w in partes:
            key = f"energia_w_{i}" if suf is None else f"energia_w_{i}_{suf}"
            rot = f"{nome}{T}{pn} (W)" if suf is None else f"{nome}{T}{pn} (W)"
            ins.append((key, rot, w, 1000, ic))
            termos.append(f"states('input_number.{key}') | float(0)")
        aps.append(dict(id=i, nome=nome, icone=ic, inputs=ins,
                        state="{{ " + " + ".join(termos) + " }}"))
    return aps


def bloco(state, multi, ind):
    """Texto YAML do campo state (template de uma linha entre aspas ou bloco literal)."""
    if not multi:
        return f"{ind}state: \"{state}\"\n"
    corpo = "".join(f"{ind}  {ln}\n" for ln in state.split("\n"))
    return f"{ind}state: >-\n{corpo}"


def yaml_pacote(aps):
    o = []
    w = o.append
    w("# GERADO por tools/ha-energia/gerar.py: não edite à mão, edite a tabela e gere de novo.\n"
      "# Consumo de energia ESTIMADO (nenhum aparelho mede potência): estado ligado/desligado x potência\n"
      "# configurada nos input_number energia_w_*. Só recursos nativos do HA.\n"
      "# Instalar em /config/packages/energia_estimada.yaml (tools/ha-energia/instalar.sh) e reiniciar o HA.\n\n")
    # --- input_number ---
    w("input_number:\n")
    for a in aps:
        for key, nome, val, mx, ic in a["inputs"]:
            w(f"  {key}:\n    name: \"{nome}\"\n    min: 0\n    max: {mx}\n    step: 0.5\n"
              f"    unit_of_measurement: W\n    mode: box\n    icon: {ic}\n")
    w(f"  energia_perda_fontes:\n    name: \"Perda das fontes de LED (%)\"\n    min: 0\n    max: 30\n    step: 1\n"
      f"    unit_of_measurement: \"%\"\n    mode: box\n    icon: mdi:power-plug\n")
    w("  energia_preco_kwh:\n    name: \"Energia – preço do kWh (R$)\"\n    min: 0\n    max: 10\n    step: 0.01\n"
      f"    unit_of_measurement: R$/kWh\n    mode: box\n    icon: mdi:currency-brl\n    initial: {PRECO_KWH}\n\n")
    # --- input_boolean + automação dos padrões ---
    w("input_boolean:\n  energia_padroes_aplicados:\n"
      "    name: \"Energia – potências padrão já aplicadas\"\n    icon: mdi:check-decagram\n\n")
    w("automation:\n  - id: energia_aplicar_potencias_padrao\n    alias: \"Energia – aplicar potências padrão\"\n"
      "    description: >-\n"
      "      Na primeira vez (ou quando você desliga \"potências padrão já aplicadas\") grava as potências da\n"
      "      tabela nos ajudantes energia_w_*. Depois disso as suas correções ficam guardadas.\n"
      "    mode: single\n    triggers:\n      - trigger: homeassistant\n        event: start\n"
      "      - trigger: state\n        entity_id: input_boolean.energia_padroes_aplicados\n        to: \"off\"\n"
      "    conditions:\n      - condition: state\n        entity_id: input_boolean.energia_padroes_aplicados\n"
      "        state: \"off\"\n    actions:\n")
    for a in aps:
        for key, nome, val, mx, ic in a["inputs"]:
            w(f"      - action: input_number.set_value\n        target: {{entity_id: input_number.{key}}}\n"
              f"        data: {{value: {num(val)}}}\n")
    w(f"      - action: input_number.set_value\n        target: {{entity_id: input_number.energia_perda_fontes}}\n"
      f"        data: {{value: {PERDA_FONTES}}}\n")
    w("      - action: input_boolean.turn_on\n        target: {entity_id: input_boolean.energia_padroes_aplicados}\n\n")
    nomes_extra = {}
    # --- template: potência ---
    w("template:\n  - sensor:\n")
    for a in aps:
        w(f"      - name: \"{a['nome']}{T}potência estimada\"\n        unique_id: energia_potencia_{a['id']}\n"
          f"        default_entity_id: sensor.{a['id']}_potencia_estimada\n        unit_of_measurement: W\n"
          f"        device_class: power\n        state_class: measurement\n        icon: {a['icone']}\n")
        w(bloco(a["state"], a.get("multi", False), "        "))
    soma = "\n            + ".join(f"states('sensor.{a['id']}_potencia_estimada') | float(0)" for a in aps)
    w(f"      - name: \"Casa{T}potência estimada\"\n        unique_id: energia_potencia_casa\n"
      f"        default_entity_id: sensor.casa_potencia_estimada\n        unit_of_measurement: W\n"
      f"        device_class: power\n        state_class: measurement\n        icon: mdi:flash\n"
      f"        state: >-\n          {{{{ ({soma}) | round(1) }}}}\n")
    for per, nome in (("hoje", "hoje"), ("mes", "no mês")):
        w(f"      - name: \"Casa{T}custo estimado {nome}\"\n        unique_id: energia_custo_casa_{per}\n"
          f"        default_entity_id: sensor.casa_custo_estimado_{per}\n        unit_of_measurement: BRL\n"
          f"        device_class: monetary\n        icon: mdi:currency-brl\n"
          f"        state: >-\n          {{{{ (states('sensor.casa_energia_estimada_{per}') | float(0)\n"
          f"             * states('input_number.energia_preco_kwh') | float(0)) | round(2) }}}}\n")
    # médias e projeção do mês: dias decorridos = (agora - início do ciclo do medidor mensal) em dias,
    # com fração e mínimo de 1 h; o início é o last_reset do utility_meter (o medidor pode ter nascido
    # no meio do mês) ou, se não existir, o dia 1 às 00:00.
    ini = ("{%- set ini = state_attr('sensor.casa_energia_estimada_mes', 'last_reset') -%}\n"
           "          {%- set t = as_datetime(ini) if ini else none -%}\n"
           "          {%- set t = t if t else today_at('00:00').replace(day=1) -%}\n"
           "          {%- set dias = [(now() - t).total_seconds() / 86400, 1 / 24] | max -%}\n")
    dmes = ("          {%- set dmes = ((today_at('00:00').replace(day=28) + timedelta(days=4)).replace(day=1)\n"
            "                          - today_at('00:00').replace(day=1)).days -%}\n")
    for sid, nome, uni, dc, ic, fonte, proj in (
            ("casa_custo_medio_diario", "custo médio por dia", "BRL", "monetary", "mdi:currency-brl",
             "sensor.casa_custo_estimado_mes", False),
            ("casa_custo_projetado_mes", "custo projetado do mês", "BRL", "monetary", "mdi:calendar-month",
             "sensor.casa_custo_estimado_mes", True),
            ("casa_energia_media_diaria", "energia média por dia", "kWh", None, "mdi:flash-triangle",
             "sensor.casa_energia_estimada_mes", False),
            ("casa_energia_projetada_mes", "energia projetada do mês", "kWh", None, "mdi:calendar-month",
             "sensor.casa_energia_estimada_mes", True)):
        expr = f"(states('{fonte}') | float(0) / dias)" + (" * dmes" if proj else "")
        w(f"      - name: \"Casa{T}{nome}\"\n        unique_id: energia_{sid}\n"
          f"        default_entity_id: sensor.{sid}\n        unit_of_measurement: {uni}\n"
          + (f"        device_class: {dc}\n" if dc else "") +  # sem state_class: o HA só aceita "total" em monetary
          f"        icon: {ic}\n"
          f"        state: >-\n          {ini}{dmes if proj else ''}          {{{{ ({expr}) | round(2) }}}}\n")
        nomes_extra[f"sensor.{sid}"] = f"Casa{T}{nome}"
    w("\n")
    # --- integration (kWh) ---
    # O entity_id desses sensores vem do nome (não há default_entity_id na plataforma integration):
    # por isso o name é o próprio id legível e o nome em pt-BR vai no customize abaixo.
    w("sensor:\n")
    nomes = {}
    for a in aps:
        n = f"{a['id']} energia estimada"
        nomes[f"sensor.{a['id']}_energia_estimada"] = f"{a['nome']}{T}energia estimada"
        w(f"  - platform: integration\n    name: \"{n}\"\n    unique_id: energia_kwh_{a['id']}\n"
          f"    source: sensor.{a['id']}_potencia_estimada\n    method: left\n    unit_prefix: k\n    round: 3\n"
          f"    max_sub_interval: {{minutes: 5}}\n")
    nomes["sensor.casa_energia_estimada"] = f"Casa{T}energia estimada"
    w("  - platform: integration\n    name: \"casa energia estimada\"\n    unique_id: energia_kwh_casa\n"
      "    source: sensor.casa_potencia_estimada\n    method: left\n    unit_prefix: k\n    round: 3\n"
      "    max_sub_interval: {minutes: 5}\n\n")
    # --- utility_meter ---
    w("utility_meter:\n")
    for per, cyc, nome in (("hoje", "daily", "hoje"), ("mes", "monthly", "no mês")):
        nomes[f"sensor.casa_energia_estimada_{per}"] = f"Casa{T}energia estimada {nome}"
        w(f"  casa_energia_estimada_{per}:\n    source: sensor.casa_energia_estimada\n    cycle: {cyc}\n"
          f"    unique_id: energia_medidor_casa_{per}\n")
    for a in aps:  # um medidor mensal por aparelho (ranking "Quem mais gasta no mês")
        nomes[f"sensor.{a['id']}_energia_estimada_mes"] = f"{a['nome']}{T}energia no mês"
        w(f"  {a['id']}_energia_estimada_mes:\n    source: sensor.{a['id']}_energia_estimada\n"
          f"    cycle: monthly\n    unique_id: energia_medidor_{a['id']}_mes\n")
    nomes.update(nomes_extra)
    w("\nhomeassistant:\n  customize:\n")
    for eid, nome in nomes.items():
        w(f"    {eid}:\n      friendly_name: \"{nome}\"\n")
    return "".join(o)


def js_painel(aps):
    lista = [{"id": a["id"], "nome": a["nome"]} for a in aps]
    dados = json.dumps(lista, ensure_ascii=False, indent=2)
    rem = json.dumps([f"sensor.{r}_energia_estimada" for r in REMOVIDOS], ensure_ascii=False)
    return f"""// GERADO por tools/ha-energia/gerar.py: não edite à mão.
// Acrescenta ao painel de Energia do Home Assistant os sensores de energia ESTIMADA de cada aparelho
// (sensor.<id>_energia_estimada) como "dispositivos individuais" e o total estimado como fonte de rede. Mantém tudo o que já existe e não duplica.
// Uso: abrir o HA no navegador logado como administrador, colar este arquivo no console (DevTools) e rodar.
// Pode rodar quantas vezes quiser. Sem token: usa a sessão do HA.
const APARELHOS = {dados};
// Aparelhos de versões antigas, tirados do painel de Energia (o resto é preservado).
const REMOVIDOS = {rem};
const hass = globalThis.__HOMEOS_HASS__ ?? document.querySelector('home-assistant').hass;
const log = [];
let prefs = {{}};
try {{
  prefs = await hass.callWS({{ type: 'energy/get_prefs' }});
}} catch (e) {{
  log.push('energy/get_prefs sem preferências ainda (' + (e && (e.code || e.message) || e) + '): começando vazio');
}}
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
const GRID_FLOW = {{ stat_energy_from: GRID_STAT, stat_cost: null, entity_energy_price: PRICE, number_energy_price: null }};
const GRID_NEW = {{ type: 'grid', name: 'Casa (estimado)', stat_energy_from: GRID_STAT, stat_energy_to: null, stat_cost: null,
  entity_energy_price: PRICE, number_energy_price: null, stat_compensation: null, entity_energy_price_export: null,
  number_energy_price_export: null }};
let sourcesLegacy = null;
const temRede = energy_sources.some((s) => s.type === 'grid'
  && (s.stat_energy_from === GRID_STAT || (s.flow_from || []).some((f) => f.stat_energy_from === GRID_STAT)));
if (temRede) {{
  log.push('rede estimada: já estava no painel de Energia');
}} else {{
  const legacy = JSON.parse(JSON.stringify(energy_sources));
  const g = legacy.find((s) => s.type === 'grid' && Array.isArray(s.flow_from));
  if (g) g.flow_from.push(GRID_FLOW);
  else legacy.push({{ type: 'grid', flow_from: [GRID_FLOW], flow_to: [], cost_adjustment_day: 0 }});
  sourcesLegacy = legacy;
  energy_sources.push(GRID_NEW);
  log.push('rede estimada: fonte de rede criada (' + GRID_STAT + ')');
}}
const device_consumption = [];
for (const d of prefs.device_consumption || []) {{
  if (REMOVIDOS.includes(d.stat_consumption)) log.push('removido: ' + d.stat_consumption);
  else device_consumption.push(d);
}}
const device_consumption_water = prefs.device_consumption_water || [];
const ja = new Set(device_consumption.map((d) => d.stat_consumption));
for (const a of APARELHOS) {{
  const stat = `sensor.${{a.id}}_energia_estimada`;
  if (ja.has(stat)) continue;
  device_consumption.push({{ stat_consumption: stat, name: a.nome }});
  ja.add(stat);
  log.push('adicionado: ' + stat + ' (' + a.nome + ')');
}}
if (log.every((l) => !l.startsWith('adicionado') && !l.startsWith('removido') && !l.includes('criada') && !l.includes('acrescentada'))) log.push('nada a mudar: todos já estavam no painel de Energia');
try {{
  await hass.callWS({{ type: 'energy/save_prefs', energy_sources, device_consumption, device_consumption_water }});
}} catch (e) {{
  if (!sourcesLegacy || (e && e.code) !== 'invalid_format') throw e;
  await hass.callWS({{ type: 'energy/save_prefs', energy_sources: sourcesLegacy, device_consumption, device_consumption_water }});
  log.push('rede estimada: HA antigo, gravada no formato flow_from');
}}
console.log(log.join('\\n'));
"""


def main():
    aps = montar()
    with open(os.path.join(AQUI, "energia_estimada.yaml"), "w", encoding="utf-8") as f:
        f.write(yaml_pacote(aps))
    with open(os.path.join(AQUI, "painel-energia.js"), "w", encoding="utf-8") as f:
        f.write(js_painel(aps))
    print(f"{len(aps)} aparelhos: energia_estimada.yaml e painel-energia.js gerados em {AQUI}")


if __name__ == "__main__":
    main()
