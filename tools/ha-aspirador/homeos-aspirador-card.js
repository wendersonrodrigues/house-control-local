// Card Lovelace "homeos-aspirador-card": resumo do robô aspirador e, ao tocar, a folha completa
// de funções do app HomeOs (modo embutido ?embed=vacuum) dentro de um iframe. JS puro, sem build.
// O iframe só existe enquanto o card está expandido.
//
//   type: custom:homeos-aspirador-card
//   entity: vacuum.x20_pro            # padrão
//   battery: sensor.x20_pro_bateria   # opcional (senão usa o atributo battery_level)
//   url: /local/homeos/index.html?embed=vacuum&device=aspirador
//   height: 900                       # px: o máximo da altura do iframe (ele ajusta a altura sozinho ao conteúdo, mín. 320)
//   name: Aspirador
//   expanded: false
const ESTADOS = {
  docked: 'Na base', cleaning: 'Limpando', returning: 'Voltando para a base', paused: 'Pausado',
  idle: 'Parado', error: 'Erro', unavailable: 'Indisponível', unknown: 'Desconhecido',
};
const IMG_BASE = '/local/homeos/img/vacuum-dock.png'; // o robô na base (fundo transparente); com halo azul quando trabalha
const ALTURA_MIN = 320;
const ALTURA_MAX = 900;
const URL_PADRAO = '/local/homeos/index.html?embed=vacuum&device=aspirador';

const CSS = `
:host{display:block}
ha-card{background:var(--ha-card-background,linear-gradient(165deg,#0d1e2f 0%,#07131f 100%));
  border:1px solid rgba(145,204,255,.13);border-radius:24px;box-shadow:none;overflow:hidden;
  color:var(--primary-text-color,#e9edf2);font-family:var(--ha-font-family-body,-apple-system,BlinkMacSystemFont,'SF Pro Text',Inter,system-ui,sans-serif);
  -webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px)}
.resumo{display:flex;flex-direction:column;gap:14px;padding:16px;cursor:pointer;-webkit-tap-highlight-color:transparent}
.topo{display:flex;align-items:center;gap:14px}
.foto{position:relative;width:52px;height:52px;flex:none;display:grid;place-items:center;color:rgba(233,237,242,.6)}
.foto img{position:relative;z-index:1;width:52px;height:52px;object-fit:contain;display:block;pointer-events:none;filter:drop-shadow(0 6px 8px rgba(0,0,0,.45))}
.foto::before{content:'';position:absolute;inset:-4px;border-radius:50%;opacity:0;transition:opacity .3s;
  background:radial-gradient(closest-side,rgba(47,140,255,.6),rgba(47,140,255,.18) 70%,rgba(47,140,255,0))}
.foto.on::before{opacity:1;animation:pulso 2.6s ease-in-out infinite}
@keyframes pulso{0%,100%{transform:scale(.9);opacity:.6}50%{transform:scale(1.12);opacity:1}}
@media (prefers-reduced-motion:reduce){.foto.on::before{animation:none}}
.foto ha-icon{--mdc-icon-size:34px}
.info{min-width:0;flex:1}
.nome{font-size:17px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.estado{font-size:14px;margin-top:2px;color:rgba(233,237,242,.64)}
.estado.on{color:#5aa2ff}.estado.erro{color:#ff4d4d}
.meta{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;font-size:12px;color:rgba(233,237,242,.7)}
.meta span{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 9px 0 7px;border-radius:12px;font-weight:600;font-variant-numeric:tabular-nums;background:rgba(145,204,255,.1);border:1px solid rgba(145,204,255,.14)}
.meta ha-icon{--mdc-icon-size:15px;color:#6ee7a0}
.meta .baixa ha-icon{color:#ff7b70}.meta .baixa{color:#ffb4ad}
.meta .onde ha-icon{color:#6fb0ff}
.acoes{display:flex;flex-wrap:wrap;gap:8px}
button{font:inherit;font-size:13.5px;font-weight:600;color:#e9edf2;background:rgba(145,204,255,.1);
  border:1px solid rgba(145,204,255,.18);border-radius:999px;padding:0 14px;min-height:40px;cursor:pointer;
  display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:0 1 auto;transition:background .15s}
button:hover{background:rgba(145,204,255,.18)}
button:active{background:rgba(145,204,255,.26)}
button.prim{background:#2f8cff;border-color:#2f8cff;color:#fff}
button.prim:hover{background:#4a9bff}
button:disabled{opacity:.4;cursor:default}
button ha-icon{--mdc-icon-size:17px}
.conf{display:flex;flex-direction:column;gap:10px;padding:12px 14px;border-radius:18px;
  background:rgba(47,140,255,.12);border:1px solid rgba(47,140,255,.35)}
.conf p{margin:0;font-size:14px}
.conf .acoes button{flex:1;min-height:44px}
.cabecalho{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;
  border-bottom:1px solid rgba(145,204,255,.13)}
.cabecalho .t{font-weight:600;font-size:16px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cabecalho button{flex:none}
iframe{display:block;width:100%;border:0;background:#040d17;transition:height .2s ease}
@media (max-width:600px){.resumo{padding:14px}}
`;

class HomeOsAspiradorCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._expanded = false; this._confirm = null; this._hass = null; this._config = null;
    this._chaveResumo = null; this._fotoOk = null; this._frame = null;
    this._aoMensagem = (ev) => this._mensagem(ev);
  }

  static getStubConfig() {
    return { entity: 'vacuum.x20_pro', battery: 'sensor.x20_pro_bateria', name: 'Aspirador' };
  }

  setConfig(config) {
    if (!config || typeof config !== 'object') throw new Error('Configuração inválida.');
    const entity = config.entity || 'vacuum.x20_pro';
    if (typeof entity !== 'string' || !entity.startsWith('vacuum.')) throw new Error('"entity" deve ser uma entidade vacuum.*');
    if (config.battery != null && (typeof config.battery !== 'string' || !config.battery.includes('.'))) throw new Error('"battery" deve ser um id de entidade.');
    if (config.url != null && typeof config.url !== 'string') throw new Error('"url" deve ser texto.');
    const height = config.height == null ? null : Number(config.height);
    if (height != null && (!Number.isFinite(height) || height < 200 || height > 3000)) throw new Error('"height" deve ser um número entre 200 e 3000 (px).');
    this._config = { ...config, entity, height, url: config.url || URL_PADRAO };
    this._expanded = config.expanded === true;
    this._confirm = null;
    this._chaveResumo = null;
    this.shadowRoot.innerHTML = '';
    this._render(true);
  }

  getCardSize() { return this._expanded ? Math.ceil(((this._config.height || 720) + 60) / 50) : 3; }
  getGridOptions() { return { columns: 12, min_columns: 6, rows: 'auto' }; }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    this._render(false);
  }

  _estado() {
    const st = this._hass && this._hass.states[this._config.entity];
    const raw = st ? st.state : 'unavailable';
    const at = (st && st.attributes) || {};
    let bat = at.battery_level;
    const eb = this._config.battery && this._hass.states[this._config.battery];
    if (eb && eb.state !== 'unavailable' && eb.state !== 'unknown' && eb.state !== '') bat = eb.state;
    bat = bat == null || bat === '' || isNaN(Number(bat)) ? null : Math.round(Number(bat));
    const comodo = at.current_room || at.room || at.current_segment_name || at.segment || at.room_name || null;
    return {
      raw, bat, comodo: comodo && typeof comodo !== 'object' ? String(comodo) : null,
      nome: this._config.name || at.friendly_name || 'Aspirador',
    };
  }

  _render(forcar) {
    const root = this.shadowRoot;
    const e = this._hass ? this._estado() : { raw: 'unavailable', bat: null, comodo: null, nome: this._config.name || 'Aspirador' };
    const chave = JSON.stringify([e, this._expanded, this._confirm, this._fotoOk]);
    if (!forcar && chave === this._chaveResumo) return;
    this._chaveResumo = chave;
    // Já expandido e só mudou o estado: atualiza sem recriar o iframe.
    if (this._expanded && root.querySelector('iframe')) {
      const t = root.querySelector('.cabecalho .t'); if (t) t.textContent = e.nome;
      return;
    }
    root.innerHTML = '';
    const style = document.createElement('style'); style.textContent = CSS; root.appendChild(style);
    const card = document.createElement('ha-card'); root.appendChild(card);
    if (this._expanded) this._montaExpandido(card, e); else this._montaResumo(card, e);
  }

  _montaResumo(card, e) {
    const ativo = e.raw === 'cleaning' || e.raw === 'returning';
    const rotulo = ESTADOS[e.raw] || e.raw;
    const resumo = document.createElement('div'); resumo.className = 'resumo';
    resumo.addEventListener('click', () => this._abre());
    const foto = document.createElement('div'); foto.className = 'foto' + (e.raw === 'cleaning' || e.raw === 'returning' ? ' on' : '');
    const icone = () => { foto.innerHTML = '<ha-icon icon="mdi:robot-vacuum"></ha-icon>'; };
    if (this._fotoOk === false) icone();
    else {
      const img = document.createElement('img'); img.alt = ''; img.src = IMG_BASE; img.draggable = false;
      img.addEventListener('error', () => { this._fotoOk = false; this._chaveResumo = null; this._render(true); });
      foto.appendChild(img);
    }
    const topo = document.createElement('div'); topo.className = 'topo';
    const info = document.createElement('div'); info.className = 'info';
    const nome = document.createElement('div'); nome.className = 'nome'; nome.textContent = e.nome;
    const est = document.createElement('div'); est.className = 'estado' + (ativo ? ' on' : '') + (e.raw === 'error' ? ' erro' : '');
    est.textContent = rotulo;
    const meta = document.createElement('div'); meta.className = 'meta';
    if (e.bat != null) {
      const s = document.createElement('span'); if (e.bat < 20) s.className = 'baixa';
      s.innerHTML = `<ha-icon icon="${this._iconeBat(e.bat, e.raw === 'docked')}"></ha-icon>`;
      s.appendChild(document.createTextNode(e.bat + '%')); meta.appendChild(s);
    }
    if (e.comodo) {
      const s = document.createElement('span'); s.className = 'onde'; s.innerHTML = '<ha-icon icon="mdi:map-marker"></ha-icon>';
      s.appendChild(document.createTextNode(e.comodo)); meta.appendChild(s);
    }
    info.append(nome, est, meta); topo.append(foto, info); resumo.appendChild(topo);

    if (this._confirm) {
      const c = document.createElement('div'); c.className = 'conf';
      c.addEventListener('click', (ev) => ev.stopPropagation());
      const p = document.createElement('p'); p.textContent = this._confirm === 'start'
        ? (e.raw === 'paused' ? 'Continuar a limpeza?' : 'Iniciar a limpeza?') : 'Pausar a limpeza?';
      const a = document.createElement('div'); a.className = 'acoes';
      const cancel = this._btn('Cancelar', null, () => { this._confirm = null; this._render(true); });
      const ok = this._btn('Confirmar', null, () => this._executa(this._confirm), 'prim');
      a.append(cancel, ok); c.append(p, a); resumo.appendChild(c);
    } else {
      const a = document.createElement('div'); a.className = 'acoes';
      a.addEventListener('click', (ev) => ev.stopPropagation());
      const indisp = e.raw === 'unavailable';
      const rodando = e.raw === 'cleaning';
      const b1 = this._btn(rodando ? 'Pausar' : (e.raw === 'paused' ? 'Continuar' : 'Iniciar limpeza'),
        rodando ? 'mdi:pause' : 'mdi:play', () => { this._confirm = rodando ? 'pause' : 'start'; this._render(true); }, 'prim');
      const b2 = this._btn('Base', 'mdi:home-import-outline', () => this._executa('dock'));
      b1.disabled = indisp; b2.disabled = indisp || e.raw === 'docked';
      const b3 = this._btn('Controles', 'mdi:tune-variant', () => this._abre());
      a.append(b1, b2, b3); resumo.appendChild(a);
    }
    card.appendChild(resumo);
  }

  _montaExpandido(card, e) {
    const cab = document.createElement('div'); cab.className = 'cabecalho';
    const t = document.createElement('div'); t.className = 't'; t.textContent = e.nome;
    cab.append(t, this._btn('Recolher', 'mdi:chevron-up', () => this._fecha()));
    const fr = document.createElement('iframe');
    fr.title = e.nome; fr.setAttribute('allow', 'fullscreen'); fr.loading = 'eager';
    fr.style.height = `${ALTURA_MIN + 120}px`; // até o app avisar a altura do conteúdo
    fr.src = this._config.url;
    this._frame = fr;
    card.append(cab, fr);
  }

  _btn(texto, icone, fn, cls) {
    const b = document.createElement('button'); b.type = 'button'; if (cls) b.className = cls;
    if (icone) b.innerHTML = `<ha-icon icon="${icone}"></ha-icon>`;
    b.appendChild(document.createTextNode(texto));
    b.addEventListener('click', (ev) => { ev.stopPropagation(); fn(); });
    return b;
  }

  _iconeBat(n, carregando) {
    if (carregando && n < 100) return 'mdi:battery-charging';
    const passo = Math.max(10, Math.min(100, Math.round(n / 10) * 10));
    return passo >= 100 ? 'mdi:battery' : n < 10 ? 'mdi:battery-outline' : `mdi:battery-${passo}`;
  }

  _executa(acao) {
    this._confirm = null;
    const entity_id = this._config.entity;
    if (acao === 'start') {
      const raw = this._hass.states[entity_id] && this._hass.states[entity_id].state;
      this._hass.callService('vacuum', 'start', { entity_id });
    } else if (acao === 'pause') this._hass.callService('vacuum', 'pause', { entity_id });
    else if (acao === 'dock') this._hass.callService('vacuum', 'return_to_base', { entity_id });
    this._render(true);
  }

  _abre() { if (this._expanded) return; this._expanded = true; this._confirm = null; this._render(true); }
  _fecha() { this._expanded = false; this._confirm = null; this._render(true); }
  // O app embutido avisa a altura que precisa (postMessage { type: 'homeos-embed-height', height }):
  // o iframe acompanha, entre ALTURA_MIN e o máximo (config `height`, senão ALTURA_MAX), sem barra de rolagem.
  _mensagem(ev) {
    const fr = this._frame;
    if (!fr || ev.source !== fr.contentWindow) return;
    const d = ev.data;
    if (!d || d.type !== 'homeos-embed-height' || !Number.isFinite(d.height)) return;
    const max = (this._config && this._config.height) || ALTURA_MAX;
    fr.style.height = `${Math.round(Math.max(ALTURA_MIN, Math.min(max, d.height)))}px`;
  }
  connectedCallback() { window.addEventListener('message', this._aoMensagem); }
  disconnectedCallback() { window.removeEventListener('message', this._aoMensagem); this._frame = null; }
}

if (!customElements.get('homeos-aspirador-card')) customElements.define('homeos-aspirador-card', HomeOsAspiradorCard);
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === 'homeos-aspirador-card'))
  window.customCards.push({ type: 'homeos-aspirador-card', name: 'Aspirador HomeOs', description: 'Resumo do robô aspirador com a folha de funções do HomeOs em iframe.' });
