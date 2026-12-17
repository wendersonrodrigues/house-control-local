#!/usr/bin/env bash
# Aplica traduzir-integracao.py no pt-BR.json da integração xiaomi_robot_vacuum, dentro do contêiner do HA
# (custom_components é do root). Guarda um backup do arquivo antes. Depois: reiniciar o HA.
# Uso: ./tools/ha-aspirador/instalar-integracao-ptbr.sh [usuario@host] [contêiner]
set -euo pipefail
HOST="${1:-wenderson@192.168.0.11}"
CT="${2:-homeassistant}"
ARQ=/config/custom_components/xiaomi_robot_vacuum/translations/pt-BR.json
DIR="$(cd "$(dirname "$0")" && pwd)"

ssh "$HOST" "docker exec $CT sh -c 'test -f $ARQ.original || cp $ARQ $ARQ.original'"
ssh "$HOST" "docker exec -i $CT python3 - $ARQ" < "$DIR/traduzir-integracao.py"
echo "Feito. Reinicie o Home Assistant para ele recarregar as traduções."
