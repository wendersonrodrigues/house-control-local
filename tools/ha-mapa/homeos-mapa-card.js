// Card Lovelace "homeos-mapa-card": a maquete 3D da casa (modo embutido ?embed=map do app HomeOs)
// num iframe que preenche o card. JS puro, sem build. Redimensionável no layout de seções do HA.
//
//   type: custom:homeos-mapa-card
//   height: 360px          # px ou vh (padrão 360px); no layout de seções vale o tamanho da célula (grid_options.rows)
//   room: sala             # opcional: abre enquadrado num cômodo (id da planta)
//   aspect_ratio: 16/9     # opcional: no lugar de height (ex.: 16/9, 4:3, 1.5)
//   url: /local/homeos/index.html?embed=map   # opcional
const URL_PADRAO = '/local/homeos/index.html?embed=map';
const ALTURA_PADRAO = '360px';
const LINHA_PX = 56; // altura de uma linha do layout de seções (56px + 8px de espaço)
const ATRASO_MS = 30000; // fora da tela / aba oculta / card removido por tanto tempo: desmonta o iframe (libera o WebGL)

const CSS = `
:host{display:block;height:100%}
ha-card{height:100%;box-sizing:border-box;overflow:hidden;border-radius:var(--ha-card-border-radius,24px);
  background:var(--ha-card-background,#07131f);border:1px solid rgba(145,204,255,.13);box-shadow:none;position:relative}
iframe{display:block;width:100%;height:100%;border:0;background:#040d17}
.vazio{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#040d17;
  color:rgba(200,220,240,.35);font:500 13px/1 system-ui,sans-serif;letter-spacing:.04em}
`;

function altura(v) {
  if (v == null || v === '') return ALTURA_PADRAO;
  if (typeof v === 'number') return `${v}px`;
  const m = /^\s*(\d+(?:\.\d+)?)\s*(px|vh)?\s*$/.exec(String(v));
  if (!m) throw new Error('"height" deve ser px ou vh (ex.: 360px, 50vh).');
  return `${m[1]}${m[2] || 'px'}`;
}
function proporcao(v) {
  if (v == null || v === '') return null;
  const m = /^\s*(\d+(?:\.\d+)?)\s*[:/]?\s*(\d+(?:\.\d+)?)?\s*$/.exec(String(v));
  if (!m) throw new Error('"aspect_ratio" deve ser como 16/9, 4:3 ou 1.5.');
  const r = m[2] ? `${m[1]} / ${m[2]}` : m[1];
  return r;
}

class HomeOsMapaCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._config = null;
    this._card = null;      // <ha-card> (criado uma vez)
    this._vazio = null;     // texto "Mapa 3D" mostrado enquanto o iframe não está montado
    this._iframe = null;    // só existe enquanto o card está perto da tela
    this._visivel = false;  // IntersectionObserver
    this._io = null;
    this._tDesmonta = null; // timer: card fora da tela / aba oculta -> desmonta
    this._tDesconecta = null; // timer: card removido do DOM -> desmonta
    this._onVis = () => this._avaliar();
  }

  static getStubConfig() { return { height: ALTURA_PADRAO }; }

  setConfig(config) {
    if (!config || typeof config !== 'object') throw new Error('Configuração inválida.');
    if (config.room != null && !/^[\w-]+$/.test(String(config.room))) throw new Error('"room" deve ser o id de um cômodo da planta.');
    if (config.url != null && typeof config.url !== 'string') throw new Error('"url" deve ser texto.');
    const cfg = { ...config, _h: altura(config.height), _ar: proporcao(config.aspect_ratio) };
    const u = new URL(config.url || URL_PADRAO, location.href);
    u.searchParams.set('embed', 'map');
    if (config.room) u.searchParams.set('room', String(config.room));
    cfg._src = u.pathname + u.search;
    const srcMudou = !this._config || this._config._src !== cfg._src;
    this._config = cfg;
    this._montaCasca();
    this._aplicaLayout();
    // O HA chama setConfig de novo ao editar/redesenhar: só recria o iframe se o endereço mudou.
    if (srcMudou && this._iframe) this._desmonta();
    this._avaliar();
  }

  // Layout de seções: o usuário redimensiona a célula (linhas x colunas); com `rows` definido o iframe segue a célula.
  getGridOptions() { return { columns: 12, min_columns: 3, rows: 6, min_rows: 2, max_rows: 20 }; }
  // Masonry: cada unidade vale ~50px.
  getCardSize() {
    const h = this._config && this._config._h;
    if (h && h.endsWith('vh')) return Math.max(2, Math.round((parseFloat(h) / 100 * innerHeight) / 50));
    return Math.max(2, Math.round((h ? parseFloat(h) : 360) / 50));
  }

  set hass(hass) { this._hass = hass; } // o app embutido fala com o HA sozinho (login do próprio HA)

  connectedCallback() {
    // O HA desconecta/reconecta o card ao trocar de aba do painel: se o iframe ainda existe, fica como está.
    clearTimeout(this._tDesconecta); this._tDesconecta = null;
    document.addEventListener('visibilitychange', this._onVis);
    if (typeof IntersectionObserver === 'function') {
      if (!this._io) {
        this._io = new IntersectionObserver((es) => {
          const e = es[es.length - 1];
          this._visivel = !!e && e.isIntersecting;
          this._avaliar();
        }, { rootMargin: '200px 0px' });
      }
      this._io.observe(this);
    } else {
      this._visivel = true; // sem IntersectionObserver: comporta-se como antes (monta sempre)
    }
    this._avaliar();
  }

  disconnectedCallback() {
    document.removeEventListener('visibilitychange', this._onVis);
    if (this._io) { this._io.disconnect(); this._io = null; }
    clearTimeout(this._tDesmonta); this._tDesmonta = null;
    // Remoção adiada: reconectar logo (troca de aba, modo de edição) não recarrega o app.
    clearTimeout(this._tDesconecta);
    this._tDesconecta = setTimeout(() => { this._tDesconecta = null; this._desmonta(); }, ATRASO_MS);
  }

  // Estrutura fixa do card (criada uma vez; o iframe entra e sai dela).
  _montaCasca() {
    if (this._card) return;
    const root = this.shadowRoot;
    const style = document.createElement('style'); style.textContent = CSS; root.appendChild(style);
    const card = document.createElement('ha-card'); root.appendChild(card);
    const vazio = document.createElement('div'); vazio.className = 'vazio'; vazio.textContent = 'Mapa 3D';
    card.appendChild(vazio);
    this._card = card; this._vazio = vazio;
  }

  // No layout de seções o HA põe grid_options.rows e o host tem altura própria; nos demais (masonry, painel) vale height/aspect_ratio.
  _aplicaLayout() {
    const c = this._config, card = this._card;
    if (!c || !card) return;
    const secoes = !!(c.grid_options && c.grid_options.rows != null);
    card.style.aspectRatio = c._ar || '';
    card.style.height = (!c._ar && !secoes) ? c._h : '';
  }

  // Decide se o iframe deve existir: card perto da tela e aba visível. Senão agenda a remoção.
  _avaliar() {
    if (!this._config || !this.isConnected) return;
    if (this._visivel && !document.hidden) {
      clearTimeout(this._tDesmonta); this._tDesmonta = null;
      this._monta();
    } else if (this._iframe && !this._tDesmonta) {
      this._tDesmonta = setTimeout(() => { this._tDesmonta = null; this._desmonta(); }, ATRASO_MS);
    }
  }

  _monta() {
    if (this._iframe || !this._config || !this._card) return;
    const fr = document.createElement('iframe');
    fr.title = 'Mapa da casa'; fr.setAttribute('allow', 'fullscreen'); fr.src = this._config._src;
    this._card.appendChild(fr);
    this._iframe = fr;
    this._vazio.style.display = 'none';
  }

  // Libera o WebGL e a memória do app embutido (about:blank antes de remover ajuda o Safari a soltar o contexto).
  _desmonta() {
    clearTimeout(this._tDesmonta); this._tDesmonta = null;
    const fr = this._iframe;
    if (!fr) return;
    this._iframe = null;
    try { fr.src = 'about:blank'; } catch (e) { /* ignora */ }
    fr.remove();
    if (this._vazio) this._vazio.style.display = '';
  }
}

if (!customElements.get('homeos-mapa-card')) customElements.define('homeos-mapa-card', HomeOsMapaCard);
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === 'homeos-mapa-card'))
  window.customCards.push({ type: 'homeos-mapa-card', name: 'Mapa 3D HomeOs', description: 'A maquete 3D da casa (HomeOs), interativa e redimensionável.' });
