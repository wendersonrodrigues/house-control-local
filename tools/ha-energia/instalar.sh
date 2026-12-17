#!/usr/bin/env bash
# Instala o pacote de energia estimada no Home Assistant (dentro do contêiner, em /config/packages/).
# Guarda um backup se já existir, confere a configuração e NÃO reinicia o HA.
# Pré-requisito: o configuration.yaml tem "homeassistant: packages: !include_dir_named packages".
# Uso: ./tools/ha-energia/instalar.sh [usuario@host] [contêiner]
set -euo pipefail
HOST="${1:-wenderson@192.168.0.11}"
CT="${2:-homeassistant}"
DIR="$(cd "$(dirname "$0")" && pwd)"
ARQ=/config/packages/energia_estimada.yaml

python3 "$DIR/gerar.py"

ssh "$HOST" "docker exec $CT sh -c 'mkdir -p /config/packages && if [ -f $ARQ ]; then cp $ARQ $ARQ.backup-\$(date +%Y%m%d-%H%M%S); fi'"
ssh "$HOST" "docker exec -i $CT sh -c 'cat > $ARQ'" < "$DIR/energia_estimada.yaml"
echo "Copiado para $CT:$ARQ. Conferindo a configuração..."
ssh "$HOST" "docker exec $CT python -m homeassistant --script check_config -c /config"
echo
echo "Pronto. O HA NÃO foi reiniciado: reinicie quando quiser (Configurações → Sistema → Reiniciar)."
echo "Depois do primeiro reinício, rode tools/ha-energia/painel-energia.js no console do HA para pôr os aparelhos no painel de Energia."
