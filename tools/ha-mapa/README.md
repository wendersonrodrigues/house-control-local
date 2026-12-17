# Card "Mapa 3D HomeOs" (`custom:homeos-mapa-card`)

A maquete 3D da casa como card do Lovelace, redimensionável. Usa o modo `?embed=map` do app
(`/local/homeos/index.html?embed=map[&room=<id>]`): só a maquete, interativa, sem cabeçalho nem painel.

1. Publicar o app: `./scripts/deploy-ha.sh docker://wenderson@192.168.0.11/homeassistant` (da raiz do repo).
2. `./tools/ha-mapa/instalar-card-homeos.sh` (copia o card para /config/www/homeos-cards/ e grava `VERSAO`).
3. Colar `aplicar-card-homeos.js` no console do HA (admin) para criar/atualizar o recurso com `?v=`.
4. Adicionar o card ("Mapa 3D HomeOs" no seletor, ou YAML):

```yaml
type: custom:homeos-mapa-card
height: 360px        # px ou vh (masonry/painel)
room: sala           # opcional: abre enquadrado num cômodo
aspect_ratio: 16/9   # opcional, no lugar de height
```

No layout de seções, arraste a borda do card (colunas x linhas); com `grid_options.rows` o iframe segue a célula.

Economia de memória/WebGL: o iframe só é criado quando o card está perto da tela (margem de 200px). Se ficar fora da
tela, com a aba oculta ou removido do painel por mais de 30 s, o iframe é removido (libera o WebGL) e volta a montar ao
reaparecer. Editar o card (setConfig) sem mudar `room`/`url` não recarrega o mapa.
