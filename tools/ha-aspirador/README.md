# Card do aspirador em pt-BR

O card do aspirador (`xiaomi-vac-card`, da integração `xiaomi_vac`) vem com todos os textos em
inglês. Esta pasta gera uma **cópia traduzida** dele, o `xiaomi-vac-card-ptbr`.

## Por que uma cópia
Editar o arquivo da integração (`/config/custom_components/xiaomi_vac/www/`) não adianta: a
próxima atualização da integração apaga a mudança. A cópia fica em `/config/www/homeos-cards/`
(servida em `/local/homeos-cards/`), usa outro nome de elemento e convive com o card original.

## Além da tradução: ajustes de comportamento
O `traduzir-card.py` também injeta mudanças de comportamento no card (seção "Ajustes de
comportamento" do script). Tudo entra pelo gerador, nunca na cópia:
- **Robô que sumia**: ao reconectar o card (troca de aba/painel) ou reconstruir o carrossel do mapa,
  a animação não voltava. Agora a animação é religada, o SVG reserva fica se o lottie não carregar,
  e a página real do aspirador (não o clone do carrossel) é a que recebe a animação.
- **Modelo oculto**: no lugar de `xiaomi.vacuum.d102gl` há um botão discreto de informação (ícone
  `mdi:information-outline`) que abre/fecha um painel com nome, modelo, entidade, firmware e IP
  (os que existirem). Fecha tocando fora, em Esc ou no botão de novo.
- **Seletores**: Potência de sucção, Nível de água e Mapa ativo abrem uma lista dentro do card com a
  opção atual marcada. Só envia `select.select_option` ao escolher outra opção; tocar na atual ou fora fecha.
- **Confirmações** (diálogo dentro do card, Cancelar / tocar fora / Esc): Iniciar, Pausar, Continuar,
  Limpar N cômodos e Localizar. Voltar à base continua direto.

Como o gerador falha se o original mudar, uma atualização da integração que mexa nesses trechos
é avisada na hora (mensagem lista o que sumiu).

## Arquivos
- `traduzir-card.py`: aplica a tabela de traduções (textos exatos) no JS original. Se a integração
  mudar algum texto esperado, ele falha e lista o que sumiu, para a tabela ser revisada.
- `instalar-card-ptbr.sh`: busca o card original no servidor, traduz, confere a sintaxe e instala.
- `aplicar-no-ha.js`: colar no console do navegador (HA logado como admin). Cria/atualiza o
  recurso do Lovelace e troca o card do painel `homeos-aspirador` (visão `mapa`) para o traduzido.

## Depois de atualizar a integração
1. `./tools/ha-aspirador/instalar-card-ptbr.sh`
2. Abrir o HA, colar `tools/ha-aspirador/aplicar-no-ha.js` no console e rodar (atualiza o `?v=`
   do recurso; só é preciso se o arquivo mudou). Recarregar a página com Cmd+Shift+R.

Se o passo 1 falhar com "o card original mudou", abrir `traduzir-card.py`, ajustar as linhas
listadas e rodar de novo. Não editar a cópia gerada à mão.

## Tradução da integração Xiaomi Vacuum (xiaomi_robot_vacuum)
Os seletores "xiaomi_*" da integração não têm tradução (o HA mostra one_time, daily, less_collisions…) e o
pt-BR.json dela usa termos de Portugal ("A carregar"). `traduzir-integracao.py` completa e corrige só os textos
exibidos; `instalar-integracao-ptbr.sh` aplica no servidor (guarda `pt-BR.json.original` na primeira vez).
Depois de atualizar a integração: rodar o instalador de novo e **reiniciar o HA** (as traduções só carregam no início).

## Card HomeOs do aspirador (`homeos-aspirador-card`)
Card próprio (JS puro) com o visual do tema HomeOs: resumo compacto (imagem `vacuum-dock.png` do robô na base, com halo
azul pulsando quando trabalha; estado em pt-BR; pílulas pequenas de bateria e de cômodo; botões de ação compactos
"Iniciar limpeza"/Pausar/Continuar, "Base" e "Controles"; Iniciar/Pausar com confirmação de dois passos dentro do card,
Base direto) e, ao tocar no card ou em "Controles", um iframe com o modo embutido do app web
(`/local/homeos/index.html?embed=vacuum&device=aspirador`). O iframe só existe expandido; recolher o remove.
Config: `entity` (vacuum.x20_pro), `battery` (opcional), `url`, `height` (máximo do iframe; sem ele, 900), `name`, `expanded`.
- **Altura automática (30/11/2026)**: o app embutido avisa a altura que precisa com
  `parent.postMessage({ type: 'homeos-embed-height', height }, '*')` sempre que o conteúdo muda (mapa aparecendo/sumindo,
  subfolha aberta...). O card ouve a mensagem (só do próprio iframe, `event.source === iframe.contentWindow`) e ajusta a
  altura entre 320 e o máximo, sem barra de rolagem.
- **Modo embutido**: o mapa 3D só aparece enquanto o robô trabalha (some sozinho ao terminar); parado, a folha ocupa tudo
  e o botão "Ver mapa" no cabeçalho mostra/esconde o mapa à mão (o que foi aberto à mão fica até a próxima limpeza).
  Sem barra de rolagem.
- **Folha nova do app (Mac, web, embutido)**: status numa linha (imagem, estado, bateria), ações em pílulas e três botões
  que abrem subfolhas: **Modos** (Modo, Sucção, Saída de água, Caminho em botões redondos; "Confirmar" envia só o que mudou),
  **Área** (Casa inteira / Cômodo, com "Marcar no mapa"; vale para o Iniciar; "Personalizar área" fica "Em breve") e
  **Estação** (Aspirar pó, Limpar o esfregão, Secar, cada um com confirmação; Parar lavagem/secagem; consumíveis).
  Planta: campos novos `route` (select do caminho: `select.robo_aspirador_xiaomi_sweep_route`) e `station`
  (`empty`, `wash`, `washStop`, `dry`, `dryStop`: entidades `button.*`). O `sweep` ("tipo de varredura", estado interno)
  saiu da tela. Depois de copiar o app novo (`scripts/deploy-ha.sh`), a planta que o Mac envia ao painel oculto
  `homeos-dados` precisa ter `route` e `station` (já gravados em `plan.json`; cópia em `plan.json.bak-20261130`).
- `homeos-aspirador-card.js`: o card.
- `instalar-card-homeos.sh`: copia para `/config/www/homeos-cards/` (via `docker exec`), confere HTTP 200
  e atualiza a `VERSAO` do snippet abaixo.
- `aplicar-card-homeos.js`: colar no console do HA logado. Cria/atualiza o recurso do Lovelace e põe o
  card no topo da aba `x20-pro` do painel `homeos-aspirador` (idempotente, não apaga o resto).
