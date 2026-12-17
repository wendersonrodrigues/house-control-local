#!/usr/bin/env python3
"""Gera a cópia em português do card `xiaomi-vac-card` (integração xiaomi_vac).

Uso: traduzir-card.py <card-original.js> <saida.js>

- Troca textos visíveis (literais exatos, listados abaixo). Identificadores, chaves de
  entidade, serviços, translation_keys e valores enviados ao HA não mudam.
- Além da tradução, aplica ajustes de comportamento (seção "Ajustes de comportamento"):
  correção do robô que some ao reconectar, botão de informação no lugar do modelo, seletores
  para potência/água/mapa e confirmação para iniciar/pausar e localizar.
- Renomeia o elemento para `xiaomi-vac-card-ptbr` (e o editor para
  `xiaomi-vac-card-ptbr-editor`), para conviver com o card original.
- Falha (código 1) se algum texto esperado não for encontrado ou aparecer um número
  diferente de vezes: sinal de que a integração mudou e a tabela precisa de revisão.
- Os nomes de opções (potência/água) e estados vêm do HA em inglês/chave bruta; aqui só o
  texto exibido é traduzido, o valor enviado de volta ao HA continua o original.
"""
import re
import sys
from datetime import date

# ---------------------------------------------------------------------------
# Código injetado logo após `const cap = ...` (tradução de estados e opções).
# ---------------------------------------------------------------------------
CAP_LINE = 'const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");\n'
INJECT = r'''
// --- pt-BR (gerado): estados do HA e opções dos selects, só para exibição ---
const _STATE_PT = {
  docked: "Na base", cleaning: "Limpando", returning: "Voltando para a base",
  paused: "Pausado", idle: "Parado", error: "Erro", unknown: "Desconhecido",
  unavailable: "Indisponível", charging: "Carregando",
};
const _OPT_PT = {
  quiet: "Silencioso", silent: "Silencioso", slient: "Silencioso", mode_quiet: "Silencioso",
  standard: "Padrão", mode_standard: "Padrão", basic: "Básico",
  medium: "Médio", medium_gear: "Marcha média", mode_medium: "Médio", middle: "Médio", mid: "Médio",
  strong: "Forte", mode_strong: "Forte", ultra_strong: "Ultraforte", powerful: "Potente",
  turbo: "Turbo", full_speed: "Velocidade máxima", energy_saving: "Econômico",
  off: "Desligado", close: "Desligado",
  low: "Baixo", high: "Alto", height: "Alto",
  low_water_level: "Nível baixo", medium_water_level: "Nível médio", high_water_level: "Nível alto",
  gear_1: "Marcha 1", gear_2: "Marcha 2", gear_3: "Marcha 3",
  level1: "Nível 1", level2: "Nível 2", level3: "Nível 3",
  sweep: "Aspirar", mop: "Passar pano", sweep_mop: "Aspirar e passar pano",
  sweep_before_mopping: "Aspirar antes do pano",
  global: "Casa toda", zone: "Zona", area: "Cômodos", edge: "Bordas", point: "Ponto",
  costum: "Personalizada", custom: "Personalizada", custom_area: "Área personalizada",
  one: "Um", two: "Dois", three: "Três", forth: "Quatro",
};
const _optKey = (o) => String(o).trim().toLowerCase().replace(/[\s-]+/g, "_");
const optPt = (o) => _OPT_PT[_optKey(o)] || cap(o);
const statePt = (s) => _STATE_PT[s] || cap(s);
'''

# ---------------------------------------------------------------------------
# Tabela: (original, tradução, vezes esperadas). Casamento literal exato.
# ---------------------------------------------------------------------------
R = []


def r(old, new, n=1):
    R.append((old, new, n))


# Estado / opções (lógica de exibição)
r(CAP_LINE, CAP_LINE + INJECT)
r('this._toast(cap(next));', 'this._toast(optPt(next));')
r('`Error · fault ${fault}` : cap(state);', '`Erro · falha ${fault}` : statePt(state);')

# Dica de configuração
r('`Set a <b style="color:var(--primary-text-color)">vacuum</b> entity in the card configuration.</div>`',
  '`Defina uma entidade <b style="color:var(--primary-text-color)">vacuum</b> na configuração do card.</div>`')

# Atributos da estrutura (tooltips e aria-labels)
r('aria-label="Vacuum and map — use left and right arrow keys to switch"',
  'aria-label="Aspirador e mapa — use as setas para a esquerda e para a direita para alternar"')
r('title="Draw a cleaning zone" aria-label="Draw a cleaning zone"',
  'title="Desenhar zona de limpeza" aria-label="Desenhar zona de limpeza"')
r('title="Reset zoom" aria-label="Reset zoom"', 'title="Restaurar zoom" aria-label="Restaurar zoom"')
r('title="Start / pause" aria-label="Start or pause"',
  'title="Iniciar / pausar" aria-label="Iniciar ou pausar" aria-haspopup="dialog"')
r('title="Return to dock" aria-label="Return to dock"',
  'title="Voltar para a base" aria-label="Voltar para a base"')
r('title="Locate" aria-label="Locate vacuum"',
  'title="Localizar" aria-label="Localizar aspirador" aria-haspopup="dialog"')
r('title="Suction" aria-label="Cycle suction level"',
  'title="Potência de sucção" aria-label="Escolher potência de sucção" aria-haspopup="dialog"')
r('title="Water level" aria-label="Cycle water level"',
  'title="Nível de água" aria-label="Escolher nível de água" aria-haspopup="dialog"')
r('title="Active map" aria-label="Cycle active map"',
  'title="Mapa ativo" aria-label="Escolher mapa ativo" aria-haspopup="dialog"')
r('title="Consumables" aria-label="Show consumable status"',
  'title="Consumíveis" aria-label="Mostrar estado dos consumíveis"')

# Nomes e rótulos dinâmicos
r('friendly_name) || "Vacuum";', 'friendly_name) || "Aspirador";')
r('vac.attributes.friendly_name || "Vacuum";', 'vac.attributes.friendly_name || "Aspirador";')
r('(m.active ? `<div class="map-badge">Active</div>` : "")',
  '(m.active ? `<div class="map-badge">Ativo</div>` : "")')  # CSS põe em maiúsculas: ATIVO
r('aria-label="${i === 0 ? "Vacuum" : "Map " + i}"', 'aria-label="${i === 0 ? "Aspirador" : "Mapa " + i}"')
r('|| `Room ${p.id}`;', '|| `Cômodo ${p.id}`;')
r('aria-label="Clean ${esc(nm)}"', 'aria-label="Limpar ${esc(nm)}"')
r('tag.textContent = `Clean ${n} room${n > 1 ? "s" : ""}`;',
  'tag.textContent = `Limpar ${n} ${n > 1 ? "cômodos" : "cômodo"}`;')
r('tag.textContent = "Clean this area";', 'tag.textContent = "Limpar esta área";')
r('tag.textContent = "Drag on the map to draw a zone";',
  'tag.textContent = "Arraste no mapa para desenhar uma zona";')
r('this._toast("Cleaning the selected area");', 'this._toast("Limpando a área selecionada");')

# Consumíveis
r('label: "Main brush"', 'label: "Escova principal"')
r('label: "Side brush"', 'label: "Escova lateral"')
r('label: "Filter"', 'label: "Filtro"')
r('label: "Mop pad"', 'label: "Pano de mop"')
r('label: "Dust bag"', 'label: "Saco de pó"')
r('label: "Detergent"', 'label: "Detergente"')

# Editor (rótulos do formulário de configuração)
for old, new in [
    ('vacuum: "Vacuum"', 'vacuum: "Aspirador"'),
    ('map: "Map camera"', 'map: "Câmera do mapa"'),
    ('battery: "Battery sensor entity"', 'battery: "Entidade do sensor de bateria"'),
    ('fan: "Fan speed select entity"', 'fan: "Entidade de seleção da potência de sucção"'),
    ('water: "Water level select entity"', 'water: "Entidade de seleção do nível de água"'),
    ('activeMap: "Active map select entity"', 'activeMap: "Entidade de seleção do mapa ativo"'),
    ('show_vacuum_page: "Show vacuum page"', 'show_vacuum_page: "Mostrar a página do aspirador"'),
    ('show_map: "Show map"', 'show_map: "Mostrar mapa"'),
    ('show_controls: "Show controls"', 'show_controls: "Mostrar controles"'),
    ('show_fan: "Show suction control"', 'show_fan: "Mostrar controle de sucção"'),
    ('show_water: "Show water control"', 'show_water: "Mostrar controle de água"'),
    ('show_active_map: "Show active map control"', 'show_active_map: "Mostrar controle do mapa ativo"'),
    ('show_room_labels: "Show room labels"', 'show_room_labels: "Mostrar nomes dos cômodos"'),
    ('allow_room_cleaning: "Allow room cleaning"', 'allow_room_cleaning: "Permitir limpeza por cômodo"'),
    ('allow_zone_cleaning: "Allow zone (area) cleaning"', 'allow_zone_cleaning: "Permitir limpeza por zona (área)"'),
    ('show_consumables: "Show consumable status button"',
     'show_consumables: "Mostrar botão de estado dos consumíveis"'),
    ('show_zoom: "Allow pinch/wheel zoom on the map"', 'show_zoom: "Permitir zoom com pinça/roda no mapa"'),
    ('max_zoom: "Maximum zoom level"', 'max_zoom: "Nível máximo de zoom"'),
]:
    r(old, new)

# Seletor de cards do Lovelace
r('name: "Xiaomi Vac Card",', 'name: "Xiaomi Vac Card (pt-BR)",')
r('description: "Rich map based vacuum card - swipe between vacuum and map, tap-to-clean rooms.",',
  'description: "Card de aspirador com mapa (pt-BR) - deslize entre o aspirador e o mapa, toque para limpar cômodos.",')

# Renomeação dos elementos (cópia convive com o card original)
r('customElements.get("xiaomi-vac-card")', 'customElements.get("xiaomi-vac-card-ptbr")')
r('customElements.define("xiaomi-vac-card", XiaomiVacCard)', 'customElements.define("xiaomi-vac-card-ptbr", XiaomiVacCard)')
r('document.createElement("xiaomi-vac-card-editor")', 'document.createElement("xiaomi-vac-card-ptbr-editor")')
r('customElements.get("xiaomi-vac-card-editor")', 'customElements.get("xiaomi-vac-card-ptbr-editor")')
r('customElements.define("xiaomi-vac-card-editor", XiaomiVacCardEditor)',
  'customElements.define("xiaomi-vac-card-ptbr-editor", XiaomiVacCardEditor)')
r('type: "xiaomi-vac-card",', 'type: "xiaomi-vac-card-ptbr",')

# ---------------------------------------------------------------------------
# Ajustes de comportamento (além da tradução). Tudo é injetado aqui; a cópia
# gerada nunca é editada à mão.
# ---------------------------------------------------------------------------

# --- 1. O robô some do card depois de reconectar / reconstruir o carrossel ---
# disconnectedCallback destruía a animação (esvazia o .lottie-wrap) mas mantinha
# _animWrap/_animSrc; ao reconectar, _updateAnim via o mesmo wrap+src e saía cedo.
r("""    if (this._ro) { this._ro.disconnect(); this._ro = null; }
    if (this._anim) { this._anim.destroy(); this._anim = null; }
  }
""", """    if (this._ro) { this._ro.disconnect(); this._ro = null; }
    if (this._anim) { this._anim.destroy(); this._anim = null; }
    this._animWrap = null; this._animSrc = null; this._animBusy = null;
    this._xvCloseAll();
  }
""")
# ao reconectar, repinta (o hass só dispara _update quando uma entidade muda)
r("    const gen = this._pollGen = (this._pollGen || 0) + 1;\n",
  "    const gen = this._pollGen = (this._pollGen || 0) + 1;\n    this._xvRevive();\n")
r("""    this._animWrap = null; this._animSrc = null;
    if (this._root) { this.innerHTML = ""; this._root = null; }""",
  """    this._animWrap = null; this._animSrc = null; this._animBusy = null;
    this._xvCloseAll();
    if (this._root) { this.innerHTML = ""; this._root = null; }""")
# _buildPages (rebuild do mapa a cada poll) cria um .lottie-wrap novo só com o SVG reserva:
# religa a animação logo depois, sem esperar o próximo _update.
r("""    requestAnimationFrame(() => { this._w = this._root.querySelector(".vp").clientWidth; this._setX(false); });
  }
  _renderDots() {""", """    requestAnimationFrame(() => { this._w = this._root.querySelector(".vp").clientWidth; this._setX(false); });
    this._xvAfterBuild();
  }
  _renderDots() {""")
# Sem animação (30/11/2026): o lottie (radar em loop, ampliado 3x, sob 4 camadas de vidro) rodava o tempo
# todo, até fora da tela e com o robô na base, e derrubava a página para ~30 quadros/s. O robô agora é uma
# imagem fixa montada das mesmas figuras do lottie, sem os anéis (ROBO_SVG, gerado por robo_svg()), e a
# biblioteca lottie nem é carregada. Sem o JSON do lottie, fica o desenho reserva do próprio card.
r("""  async _updateAnim(state, model) {
    const wrap = this._root && this._root.querySelector(".lottie-wrap");
    if (!wrap) return;
    const src = lottieSrc(model, state);
    if (this._animWrap === wrap && this._animSrc === src) return;
    if (this._anim) { this._anim.destroy(); this._anim = null; }
    this._animWrap = wrap;
    this._animSrc = src;
    wrap.innerHTML = vacuumFallbackSvg();
    const [L, data] = await Promise.all([loadLottie(), fetchLottie(src)]);
    if (!L || !data) return;
    if (!this._root || this._root.querySelector(".lottie-wrap") !== wrap) return;
    wrap.innerHTML = "";
    this._anim = L.loadAnimation({ container: wrap, renderer: "svg", loop: true, autoplay: true, animationData: data });
  }
""", """  _updateAnim(state, model) {
    // imagem fixa: na base com a estação; fora dela, só o robô
    const wrap = this._xvAnimWrap();
    if (!wrap) return;
    const key = ["cleaning", "returning", "paused"].includes(state) ? "livre" : "base";
    if (this._animWrap === wrap && this._animSrc === key && wrap.firstElementChild) return;
    this._animWrap = wrap;
    this._animSrc = key;
    wrap.innerHTML = ROBO_SVG ? ROBO_SVG[key] : vacuumFallbackSvg();
  }
""")
# o desenho reserva (páginas novas do carrossel, clone) também vira o robô fixo
r("const vacuumFallbackSvg = () =>",
  "const vacuumFallbackSvg = () => (ROBO_SVG ? ROBO_SVG.base : _vacuumLineSvg());\nconst _vacuumLineSvg = () =>")

r(".lottie-wrap{width:100%;height:100%;transform:scale(3);transform-origin:50% 38%}",
  ".lottie-wrap{width:100%;height:100%;contain:strict}.lottie-wrap svg{width:100%;height:100%}")

# --- 2. Modelo oculto: botão de informação discreto + painel ---
r('<div class="sub">${esc(model || "")}</div></div>',
  '<div class="sub"><button type="button" class="info-btn" title="Informações" aria-label="Informações do aspirador" '
  'aria-expanded="false"><ha-icon icon="mdi:information-outline"></ha-icon></button></div></div>')

# --- 3. Seletor / confirmações no lugar das ações diretas ---
r("""    q(".act-start").onclick = () => {
      const st = this._st(this._config.vacuum);""",
  """    q(".act-start").onclick = () => this._askStart();
    this._doStart = () => {
      const st = this._st(this._config.vacuum);""")
r('    q(".act-locate").onclick = () => this._svc("vacuum", "locate", { entity_id: this._config.vacuum });',
  '    q(".act-locate").onclick = () => this._askLocate();')
r('    q(".cyc-fan").onclick = () => this._cycleFan();',
  '    q(".cyc-fan").onclick = (e) => this._xvPick(this._fanEid(), "Potência de sucção", e.currentTarget);')
r('    q(".cyc-water").onclick = () => this._cycleSelect(this._waterEid());',
  '    q(".cyc-water").onclick = (e) => this._xvPick(this._waterEid(), "Nível de água", e.currentTarget);')
r('    q(".cyc-map").onclick = () => this._cycleSelect(this._activeMapEid());',
  '    q(".cyc-map").onclick = (e) => this._xvPick(this._activeMapEid(), "Mapa ativo", e.currentTarget);')
r("    this.appendChild(this._root);\n\n    const q = (s) => this._root.querySelector(s);\n",
  "    this.appendChild(this._root);\n    this._xvWire();\n\n    const q = (s) => this._root.querySelector(s);\n")

XV_CSS = r"""        /* --- pt-BR (gerado): info, seletor e confirmação --- */
        /* WebKit/Safari: o lottie (scale 3) e o track (will-change) viram camadas compostas que
           passavam por cima das camadas abaixo; isolar o carrossel e compor as camadas por cima. */
        .vp{z-index:0;isolation:isolate}
        .xv-ov,.xv-info{will-change:transform}
        .info-btn{width:34px;height:34px;margin-top:2px;border:0;border-radius:50%;background:none;color:var(--xv-muted);
          opacity:.42;display:inline-grid;place-items:center;cursor:pointer;transition:opacity .2s,background .2s;
          -webkit-tap-highlight-color:transparent}
        .info-btn ha-icon{--mdc-icon-size:18px}
        .info-btn:hover,.info-btn[aria-expanded="true"]{opacity:.85;background:color-mix(in srgb,var(--xv-ink) 8%,transparent)}
        .info-btn:focus-visible{outline:2px solid var(--xv-accent);outline-offset:1px;opacity:.9}
        .xv-info{position:absolute;left:50%;top:64px;transform:translateX(-50%);z-index:9;box-sizing:border-box;
          width:min(300px,calc(100% - 28px));padding:8px 14px;border-radius:16px;color:var(--xv-ink);
          background:color-mix(in srgb,var(--xv-card) 97%,transparent);
          backdrop-filter:blur(22px) saturate(180%);-webkit-backdrop-filter:blur(22px) saturate(180%);
          border:.5px solid color-mix(in srgb,var(--xv-ink) 8%,transparent);box-shadow:0 8px 30px rgba(0,0,0,.18);
          animation:xv-fade .16s ease-out}
        .xv-info-t{padding:4px 0 6px;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--xv-muted)}
        .xv-info-r{display:flex;justify-content:space-between;gap:14px;padding:6px 0;font-size:13px}
        .xv-info-r+.xv-info-r{border-top:1px solid color-mix(in srgb,var(--xv-ink) 8%,transparent)}
        .xv-info-r span{color:var(--xv-muted);flex:0 0 auto}
        .xv-info-r b{font-weight:600;text-align:right;overflow-wrap:anywhere}
        .xv-ov{position:absolute;inset:0;z-index:30;display:flex;justify-content:center;box-sizing:border-box;padding:14px;
          background:rgba(0,0,0,.38);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);
          cursor:pointer;animation:xv-fade .16s ease-out}
        .xv-ov.xv-list{align-items:flex-end}
        .xv-ov.xv-conf{align-items:center}
        .xv-sheet{cursor:default;width:100%;max-width:340px;max-height:100%;overflow:auto;box-sizing:border-box;padding:8px;
          background:color-mix(in srgb,#14171c 86%,transparent);color:#fff;
          backdrop-filter:blur(22px) saturate(180%);-webkit-backdrop-filter:blur(22px) saturate(180%);
          border:.5px solid rgba(255,255,255,.16);border-radius:18px;box-shadow:0 12px 40px rgba(0,0,0,.4);
          animation:xv-pop .18s cubic-bezier(.32,.72,0,1)}
        .xv-t{padding:8px 10px 6px;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:rgba(255,255,255,.62)}
        .xv-opts{display:flex;flex-direction:column;gap:3px}
        .xv-opt{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:46px;padding:0 14px;
          border:0;border-radius:12px;background:transparent;color:#fff;font:inherit;font-size:15px;font-weight:500;
          text-align:left;cursor:pointer;-webkit-tap-highlight-color:transparent}
        .xv-opt:hover{background:rgba(255,255,255,.09)}
        .xv-opt.cur{background:color-mix(in srgb,var(--xv-accent) 40%,transparent);font-weight:600}
        .xv-opt ha-icon{--mdc-icon-size:20px;color:#fff}
        .xv-q{padding:14px 12px 16px;font-size:16px;font-weight:600;line-height:1.35;text-align:center}
        .xv-btns{display:flex;gap:8px}
        .xv-btn{flex:1 1 0;min-height:46px;border:0;border-radius:12px;background:rgba(255,255,255,.12);color:#fff;
          font:inherit;font-size:15px;font-weight:600;cursor:pointer;-webkit-tap-highlight-color:transparent}
        .xv-btn:hover{background:rgba(255,255,255,.2)}
        .xv-btn.pri{background:var(--xv-accent)}
        .xv-btn.pri:hover{filter:brightness(1.08)}
        .xv-opt:focus-visible,.xv-btn:focus-visible{outline:2px solid #fff;outline-offset:-2px}
        @keyframes xv-fade{from{opacity:0}to{opacity:1}}
        @keyframes xv-pop{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}
        @media (prefers-reduced-motion:reduce){.xv-ov,.xv-sheet,.xv-info{animation:none}}
"""
MARC_CSS = "        @media (prefers-reduced-motion:reduce){.track.anim{transition:none}"
r(MARC_CSS, XV_CSS + MARC_CSS)

XV_JS = r'''  /* ---- pt-BR (gerado): painel de informação, seletor e confirmação ---- */
  _xvWire() {
    this._root.addEventListener("click", (e) => {
      const b = e.target && e.target.closest && e.target.closest(".info-btn");
      if (b) { e.preventDefault(); this._xvInfoToggle(); }
    });
  }
  // Elemento .lottie-wrap da página REAL do aspirador (não o clone do carrossel).
  _xvAnimWrap() {
    const tr = this._root && this._root.querySelector(".track");
    if (!tr) return null;
    const pg = tr.children[this._pages.length > 1 ? 1 : 0];
    return (pg && pg.querySelector(".lottie-wrap")) || tr.querySelector(".lottie-wrap");
  }
  _xvAfterBuild() {
    if (!this._hass || this._hint || !this._root) return;
    try {
      const vac = this._st(this._config.vacuum);
      this._updateAnim(this._effState(vac), vac && vac.attributes.model);
    } catch (e) { console.error("[xiaomi-vac-card]", e); }
  }
  _xvRevive() {
    if (!this._root || this._hint || !this._hass) return;
    this._animRetry = 0;
    try {
      const vp = this._root.querySelector(".vp");
      if (vp && vp.clientWidth) { this._w = vp.clientWidth; this._setX(false); }
      this._update();
    } catch (e) { console.error("[xiaomi-vac-card]", e); }
  }
  _xvCloseAll() { this._xvClose(true); this._xvInfoClose(); }

  _xvInfoRows() {
    const eid = this._config.vacuum, vac = this._st(eid), at = (vac && vac.attributes) || {};
    const ent = this._hass && this._hass.entities && this._hass.entities[eid];
    const dev = ent && ent.device_id && this._hass.devices && this._hass.devices[ent.device_id];
    const pick = (...ks) => { for (const k of ks) if (at[k] != null && at[k] !== "") return at[k]; return null; };
    return [
      ["Nome", at.friendly_name || (dev && (dev.name_by_user || dev.name)) || null],
      ["Modelo", at.model || (dev && dev.model) || null],
      ["Entidade", eid],
      ["Firmware", pick("firmware_version", "firmware", "fw_version", "sw_version") || (dev && dev.sw_version) || null],
      ["IP", pick("ip", "ip_address", "host", "local_ip")],
    ].filter((r) => r[1] != null && r[1] !== "");
  }
  _xvInfoToggle() {
    if (this._xvInfo) return this._xvInfoClose();
    this._xvClose(true);
    const p = document.createElement("div");
    p.className = "xv-info";
    p.setAttribute("role", "dialog");
    p.setAttribute("aria-label", "Informações do aspirador");
    p.innerHTML = `<div class="xv-info-t">Informações</div>` +
      this._xvInfoRows().map(([k, v]) => `<div class="xv-info-r"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("");
    this._root.appendChild(p);
    this._xvInfo = p;
    this._root.querySelectorAll(".info-btn").forEach((b) => b.setAttribute("aria-expanded", "true"));
    // composedPath: o card vive dentro de shadow roots do HA, e o target é reajustado no document
    this._xvInfoDown = (e) => {
      const path = e.composedPath ? e.composedPath() : [];
      if (path.includes(p) || path.some((n) => n.classList && n.classList.contains("info-btn"))) return;
      this._xvInfoClose();
    };
    this._xvInfoKey = (e) => { if (e.key === "Escape") this._xvInfoClose(); };
    document.addEventListener("pointerdown", this._xvInfoDown, true);
    document.addEventListener("keydown", this._xvInfoKey, true);
  }
  _xvInfoClose() {
    const p = this._xvInfo;
    if (!p) return;
    this._xvInfo = null;
    p.remove();
    document.removeEventListener("pointerdown", this._xvInfoDown, true);
    document.removeEventListener("keydown", this._xvInfoKey, true);
    if (this._root) this._root.querySelectorAll(".info-btn").forEach((b) => b.setAttribute("aria-expanded", "false"));
  }

  // Camada modal DENTRO do card (um por vez). Fecha com Esc, tocando fora ou pelos botões.
  _xvOpen(o) {
    this._xvClose(true);
    this._xvInfoClose();
    const ov = document.createElement("div");
    ov.className = "xv-ov " + (o.cls || "");
    ov.innerHTML = `<div class="xv-sheet" role="dialog" aria-modal="true" aria-label="${esc(o.label)}">${o.html}</div>`;
    ov.addEventListener("click", (e) => { if (e.target === ov) this._xvClose(); });
    const sheet = ov.firstElementChild;
    this._xvKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this._xvClose(); return; }
      const fs = [...sheet.querySelectorAll("button")];
      if (!fs.length) return;
      const i = fs.indexOf(ov.getRootNode().activeElement);
      if (e.key === "Tab") {
        e.preventDefault();
        fs[e.shiftKey ? (i <= 0 ? fs.length - 1 : i - 1) : (i + 1) % fs.length].focus();
      } else if (o.cls === "xv-list" && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        fs[e.key === "ArrowDown" ? (i + 1) % fs.length : (i <= 0 ? fs.length - 1 : i - 1)].focus();
      }
    };
    document.addEventListener("keydown", this._xvKey, true);
    this._root.appendChild(ov);
    this._xv = { el: ov, opener: o.opener || null };
    const f = (o.focus && sheet.querySelector(o.focus)) || sheet.querySelector("button");
    if (f) {
      try { f.focus({ preventScroll: true }); } catch (_) {}
      if (o.focus === ".cur" && f.scrollIntoView) f.scrollIntoView({ block: "center" });
    }
    return ov;
  }
  _xvClose(silent) {
    const x = this._xv;
    if (!x) return;
    this._xv = null;
    x.el.remove();
    document.removeEventListener("keydown", this._xvKey, true);
    if (!silent && x.opener && x.opener.isConnected) { try { x.opener.focus({ preventScroll: true }); } catch (_) {} }
  }
  _xvConfirm(title, okLabel, onOk, opener) {
    const ov = this._xvOpen({
      label: title, cls: "xv-conf", opener, focus: ".pri",
      html: `<div class="xv-q">${esc(title)}</div><div class="xv-btns">` +
        `<button type="button" class="xv-btn" data-a="c" aria-label="Cancelar">Cancelar</button>` +
        `<button type="button" class="xv-btn pri" data-a="o" aria-label="${esc(okLabel)}">${esc(okLabel)}</button></div>`,
    });
    ov.querySelector('[data-a="c"]').onclick = () => this._xvClose();
    ov.querySelector('[data-a="o"]').onclick = () => { this._xvClose(true); onOk(); };
  }
  _xvPick(eid, title, opener) {
    const e = this._st(eid);
    const opts = (e && e.attributes.options) || [];
    if (!opts.length) return;
    const cur = this._pendSel[eid] != null ? this._pendSel[eid] : e.state;
    const ov = this._xvOpen({
      label: title, cls: "xv-list", opener, focus: ".cur",
      html: `<div class="xv-t">${esc(title)}</div><div class="xv-opts" role="listbox" aria-label="${esc(title)}">` +
        opts.map((o, i) => `<button type="button" role="option" class="xv-opt${o === cur ? " cur" : ""}" data-i="${i}" ` +
          `aria-selected="${o === cur ? "true" : "false"}"><span>${esc(optPt(o))}</span>` +
          `${o === cur ? '<ha-icon icon="mdi:check"></ha-icon>' : ""}</button>`).join("") + `</div>`,
    });
    ov.querySelectorAll(".xv-opt").forEach((b) => {
      b.onclick = () => {
        const o = opts[Number(b.dataset.i)];
        this._xvClose();
        if (o !== cur) this._setSelect(eid, o);   // a atual só fecha, sem enviar nada
      };
    });
  }
  _setSelect(eid, next) {
    this._pendSel[eid] = next;
    clearTimeout(this._pendSelT[eid]);
    this._pendSelT[eid] = setTimeout(() => { delete this._pendSel[eid]; }, 6000);
    this._toast(optPt(next));
    this._svc("select", "select_option", { entity_id: eid, option: next });
  }
  _askLocate() {
    this._xvConfirm("Fazer o robô apitar para localizar?", "Apitar",
      () => this._svc("vacuum", "locate", { entity_id: this._config.vacuum }),
      this._root.querySelector(".act-locate"));
  }
  _askStart() {
    const st = this._st(this._config.vacuum);
    const state = st && st.state;
    const n = this._sel.size;
    let title, ok;
    if (state === "cleaning") { title = "Pausar a limpeza?"; ok = "Pausar"; }
    else if (n) { title = `Limpar ${n} ${n > 1 ? "cômodos selecionados" : "cômodo selecionado"}?`; ok = "Limpar"; }
    else if (state === "paused") { title = "Continuar a limpeza?"; ok = "Continuar"; }
    else { title = "Iniciar a limpeza?"; ok = "Iniciar"; }
    this._xvConfirm(title, ok, () => this._doStart(), this._root.querySelector(".act-start"));
  }

  /* ---------------- controls ---------------- */
'''
r("  /* ---------------- controls ---------------- */\n", XV_JS)


# Textos que de propósito ficam como estão (aparecem no relatório final)
KEPT = [
    "Xiaomi Vac Card (nome da marca/integração, no seletor de cards)",
    "nomes dos cômodos e dos mapas: vêm do aparelho, já no idioma configurado nele",
    "nomes das opções de mapa ativo (select): vêm do aparelho",
    "friendly_name do aspirador: vem do HA",
    'console.error/warn "[xiaomi-vac-card]": só log do console',
    "chaves de configuração do card (vacuum, map, fan, water...): são YAML, não mudam",
]


def robo_svg(lottie_path):
    """Monta o robô fixo (SVG) a partir do lottie "charging" do card, sem as camadas animadas (os anéis).

    Devolve {"base": robô + estação, "livre": só o robô}, recortados no enquadramento que o card
    usava (o lottie de 360x360 ampliado 3x a partir de 50% 38%: viewBox 120 77 120 120).
    """
    import json
    with open(lottie_path, encoding="utf-8") as f:
        d = json.load(f)
    assets = {a["id"]: a for a in d.get("assets", []) if a.get("p", "").startswith("data:image")}
    fixos = []
    for l in d.get("layers", []):
        ks = l.get("ks", {})
        if l.get("ty") != 2 or l.get("refId") not in assets or l.get("parent") is not None:
            continue
        if any(ks.get(k, {}).get("a") for k in ("p", "a", "s", "r", "o")):
            continue  # animada (os anéis do radar): fica de fora
        fixos.append(l)
    if not fixos:
        raise SystemExit("robo_svg: nenhuma camada fixa no lottie")
    robo = max(fixos, key=lambda l: assets[l["refId"]]["w"] * assets[l["refId"]]["h"])

    def img(l):
        ks, a = l["ks"], assets[l["refId"]]
        px, py = ks["p"]["k"][:2]
        ax, ay = ks["a"]["k"][:2]
        sx, sy = (v / 100 for v in ks["s"]["k"][:2])
        rot = ks.get("r", {}).get("k", 0)
        op = ks.get("o", {}).get("k", 100) / 100
        return (f'<image href="{a["p"]}" width="{a["w"]}" height="{a["h"]}" opacity="{op:g}" '
                f'transform="translate({px:g} {py:g}) rotate({rot:g}) scale({sx:g} {sy:g}) translate({-ax:g} {-ay:g})"/>')

    abre = '<svg class="xv-robo" viewBox="120 77 120 120" preserveAspectRatio="xMidYMid meet" aria-hidden="true">'
    base = abre + "".join(img(l) for l in reversed(fixos)) + "</svg>"   # lottie: 1ª camada fica por cima
    livre = abre + img(robo) + "</svg>"
    return {"base": base, "livre": livre}


def main():
    if len(sys.argv) != 3:
        sys.exit("uso: traduzir-card.py <card-original.js> <saida.js>")
    src_path, out_path = sys.argv[1], sys.argv[2]
    with open(src_path, encoding="utf-8") as f:
        text = f.read()

    problemas = []
    total = 0
    for old, new, n in R:
        found = text.count(old)
        if found != n:
            problemas.append(f"esperado {n}x, achado {found}x: {old[:90]!r}")
            continue
        text = text.replace(old, new)
        total += found
    if problemas:
        print("ERRO: o card original mudou; revise a tabela em traduzir-card.py:", file=sys.stderr)
        for p in problemas:
            print("  - " + p, file=sys.stderr)
        sys.exit(1)

    # Versão da integração (se o caminho vizinho existir, não obrigatório): vem por env
    import os, json
    versao = os.environ.get("XIAOMI_VAC_VERSION", "desconhecida")
    cabecalho = (
        "/* ARQUIVO GERADO - NAO EDITE A MAO.\n"
        " * Cópia em pt-BR do xiaomi-vac-card (integração xiaomi_vac, versão %s).\n"
        " * Gerado por tools/ha-aspirador/traduzir-card.py em %s.\n"
        " * Elemento: xiaomi-vac-card-ptbr (o original xiaomi-vac-card segue intacto).\n"
        " * Para regerar: tools/ha-aspirador/instalar-card-ptbr.sh\n"
        " */\n" % (versao, date.today().isoformat())
    )
    # Isola o escopo: se o recurso for carregado como script clássico, os const/class
    # de topo não colidem com os do card original.
    robo_path = os.environ.get("ROBO_LOTTIE")
    robo = robo_svg(robo_path) if robo_path else None
    text = "const ROBO_SVG = %s;\n" % (json.dumps(robo, ensure_ascii=False) if robo else "null") + text
    text = cabecalho + "(() => {\n" + text + "\n})();\n"

    with open(out_path, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"ok: {total} substituições em {len(R)} regras -> {out_path}")

    # Relatório: textos com cara de inglês que sobraram (heurística)
    ingles = re.compile(
        r"\b(the|and|or|show|clean|cleaning|vacuum|room|rooms|zone|water|fan|speed|level|"
        r"start|pause|dock|return|locate|reset|set|select|active|battery|brush|filter|"
        r"dust|bag|error|fault|drag|draw|allow|enable|disable|toast|loading|failed|entity|in|on|to)\b", re.I)
    achados = []
    for i, linha in enumerate(text.splitlines(), 1):
        s = linha.strip()
        if s.startswith(("//", "*", "/*")) or "var(--" in s and "{" in s and ":" in s and '"' not in s:
            continue
        for m in re.finditer(r'(?<![\w.-])"([^"\n]{3,})"|`([^`\n]{3,})`', linha):
            lit = m.group(1) or m.group(2)
            if re.search(r"[{};]|^[/.#]|--xv|^\w+[.:]\w+$|^[a-z_]+$", lit):
                continue  # css, caminhos, identificadores, chaves de config
            if " " in lit and ingles.search(lit):
                achados.append((i, lit[:100]))
    print("\nTextos com aparência de inglês que ficaram (revisar; esperado: só nomes técnicos/marca):")
    if achados:
        for i, lit in achados:
            print(f"  linha {i}: {lit}")
    else:
        print("  (nenhum)")
    print("\nMantidos de propósito em inglês/origem externa:")
    for k in KEPT:
        print("  - " + k)


if __name__ == "__main__":
    main()
