#!/usr/bin/env bash
# Gera e instala a cópia em pt-BR do card do aspirador (integração xiaomi_vac) no Home Assistant.
#
#   ./tools/ha-aspirador/instalar-card-ptbr.sh
#
# Busca o card original no servidor, traduz localmente (traduzir-card.py) e grava em
# /config/www/homeos-cards/xiaomi-vac-card-ptbr.js (servido em /local/homeos-cards/...).
# Não mexe em /config/custom_components e não reinicia o HA. Registrar o recurso e trocar o
# card do painel exige o login do HA: veja aplicar-no-ha.js (colar no console do navegador).
# Variáveis opcionais: HA_SSH (padrão wenderson@192.168.0.11), HA_CONTAINER (homeassistant),
# HA_URL (http://192.168.0.11:8123).
set -euo pipefail
cd "$(dirname "$0")"

HA_SSH="${HA_SSH:-wenderson@192.168.0.11}"
HA_CONTAINER="${HA_CONTAINER:-homeassistant}"
HA_URL="${HA_URL:-http://192.168.0.11:8123}"
ORIG="/config/custom_components/xiaomi_vac/www/xiaomi-vac-card.js"
DEST_DIR="/config/www/homeos-cards"
DEST_NAME="xiaomi-vac-card-ptbr.js"

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT

echo "Buscando o card original em $HA_SSH ..."
ssh "$HA_SSH" "docker exec $HA_CONTAINER cat $ORIG" > "$tmp/original.js"
[[ -s "$tmp/original.js" ]] || { echo "Card original vazio ou não encontrado." >&2; exit 1; }
versao="$(ssh "$HA_SSH" "docker exec $HA_CONTAINER cat /config/custom_components/xiaomi_vac/manifest.json" \
  | python3 -c 'import sys,json; print(json.load(sys.stdin).get("version","desconhecida"))' 2>/dev/null || echo desconhecida)"
echo "Integração xiaomi_vac versão $versao"

# Robô fixo (sem animação): as figuras vêm do lottie "charging" do próprio card (modelo X20 Pro = shape 3).
ssh "$HA_SSH" "docker exec $HA_CONTAINER cat /config/custom_components/xiaomi_vac/www/lottie/shape-3-charging.json" > "$tmp/robo.json"
ROBO_LOTTIE="$tmp/robo.json" XIAOMI_VAC_VERSION="$versao" python3 traduzir-card.py "$tmp/original.js" "$tmp/$DEST_NAME"
if command -v node >/dev/null; then node --check "$tmp/$DEST_NAME"; echo "Sintaxe do JS conferida (node --check)."; fi

# Versão para o cache do navegador: muda só quando o conteúdo muda.
stamp="$(shasum -a 256 "$tmp/$DEST_NAME" | cut -c1-10)"

echo "Instalando em $DEST_DIR/$DEST_NAME ..."
ssh "$HA_SSH" "docker exec -i $HA_CONTAINER sh -c 'mkdir -p $DEST_DIR && cat > $DEST_DIR/$DEST_NAME'" < "$tmp/$DEST_NAME"

url="/local/homeos-cards/$DEST_NAME?v=$stamp"
code="$(curl -s -o /dev/null -w '%{http_code}' -m 10 "$HA_URL/local/homeos-cards/$DEST_NAME" || true)"
echo "Servido em $HA_URL/local/homeos-cards/$DEST_NAME -> HTTP $code"

# Deixa o snippet do console já com a versão nova.
sed -i.bak "s|^const VERSAO = .*|const VERSAO = '$stamp';|" aplicar-no-ha.js && rm -f aplicar-no-ha.js.bak

cat <<EOF

Recurso do Lovelace (Configurações > Painéis > ⋮ > Recursos), tipo "Módulo JavaScript":
  $url

Card do painel:
  type: custom:xiaomi-vac-card-ptbr
  vacuum: vacuum.x20_pro
  grid_options:
    columns: full

Para fazer isso automaticamente, abra o HA logado como admin, cole o conteúdo de
tools/ha-aspirador/aplicar-no-ha.js no console do navegador e rode.
Depois, recarregue a página com cache limpo (Cmd+Shift+R).
EOF
