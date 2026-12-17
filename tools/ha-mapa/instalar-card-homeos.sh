#!/usr/bin/env bash
# Instala o card homeos-mapa-card no Home Assistant (/config/www/homeos-cards/).
#
#   ./tools/ha-mapa/instalar-card-homeos.sh
#
# Copia homeos-mapa-card.js pelo contêiner (www é do root), confere o HTTP 200 e atualiza a
# linha VERSAO do aplicar-card-homeos.js. Não reinicia o HA. Registrar o recurso e pôr o card no
# painel exige o login do HA: veja aplicar-card-homeos.js (colar no console do navegador).
# Variáveis opcionais: HA_SSH (padrão wenderson@192.168.0.11), HA_CONTAINER (homeassistant), HA_URL.
set -euo pipefail
cd "$(dirname "$0")"

HA_SSH="${HA_SSH:-wenderson@192.168.0.11}"
HA_CONTAINER="${HA_CONTAINER:-homeassistant}"
HA_URL="${HA_URL:-http://192.168.0.11:8123}"
DEST_DIR="/config/www/homeos-cards"
DEST_NAME="homeos-mapa-card.js"

[[ -s "$DEST_NAME" ]] || { echo "$DEST_NAME não encontrado." >&2; exit 1; }
if command -v node >/dev/null; then node --check "$DEST_NAME"; echo "Sintaxe do JS conferida (node --check)."; fi
stamp="$(shasum -a 256 "$DEST_NAME" | cut -c1-10)"

echo "Instalando em $DEST_DIR/$DEST_NAME ..."
ssh "$HA_SSH" "docker exec -i $HA_CONTAINER sh -c 'mkdir -p $DEST_DIR && cat > $DEST_DIR/$DEST_NAME'" < "$DEST_NAME"

code="$(curl -s -o /dev/null -w '%{http_code}' -m 10 "$HA_URL/local/homeos-cards/$DEST_NAME" || true)"
echo "Servido em $HA_URL/local/homeos-cards/$DEST_NAME -> HTTP $code"

sed -i.bak "s|^const VERSAO = .*|const VERSAO = '$stamp';|" aplicar-card-homeos.js && rm -f aplicar-card-homeos.js.bak

cat <<MSG

Recurso do Lovelace (tipo "Módulo JavaScript"):
  /local/homeos-cards/$DEST_NAME?v=$stamp

Card:
  type: custom:homeos-mapa-card
  height: 360px

Para registrar o recurso, cole
tools/ha-mapa/aplicar-card-homeos.js no console do HA (logado como admin) e rode.
Depois recarregue com cache limpo (Cmd+Shift+R).
MSG
