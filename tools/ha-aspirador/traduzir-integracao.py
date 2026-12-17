#!/usr/bin/env python3
"""Completa a tradução pt-BR da integração Xiaomi Vacuum (matteocelani, domínio `xiaomi_robot_vacuum`).

Uso: traduzir-integracao.py <pt-BR.json>   (altera o arquivo no lugar; idempotente)

- Os seletores "xiaomi_*" (passadas, rota, obstáculos, tapetes, lavagem do pano...) não têm
  tradução nenhuma na integração: o HA mostrava a chave crua (one_time, daily, less_collisions).
- O pt-BR.json da integração usa termos de Portugal em alguns estados ("A carregar", "A aspirar").
- Só textos exibidos mudam (nome e `state` de cada entidade). Valores enviados ao robô, não.
- Uma atualização da integração reescreve o arquivo: rodar de novo depois (instalar-integracao-ptbr.sh),
  e reiniciar o HA para ele recarregar as traduções.
"""
import json
import re
import sys

# select: translation_key -> (nome, {opção: texto})
SELECTS = {
    "xiaomi_clean_times": ("Passadas", {"one_time": "Uma vez", "two_time": "Duas vezes", "three_time": "Três vezes"}),
    "xiaomi_mop_wash_frequency": ("Frequência de lavagem do pano", {
        "by_room": "Por cômodo", "by_area": "Por área", "by_time": "Por tempo"}),
    "xiaomi_wash_water_output": ("Água na lavagem do pano", {
        "deep": "Profunda", "daily": "Normal", "save_water": "Economizar água"}),
    "xiaomi_drying_time": ("Tempo de secagem", {"hours_2": "2 horas", "hours_3": "3 horas", "hours_4": "4 horas"}),
    "xiaomi_mop_water_no_tank": ("Água do pano (sem tanque)", {"daily": "Normal", "deep": "Profunda"}),
    "xiaomi_mop_wash_area": ("Área entre lavagens", {
        "five_square_meters": "5 m²", "eight_square_meters": "8 m²", "ten_square_meters": "10 m²"}),
    "xiaomi_sweep_route": ("Rota", {"quick": "Rápida", "daily": "Normal", "careful": "Cuidadosa"}),
    "xiaomi_obstacle_strategy": ("Obstáculos", {
        "less_collisions": "Menos batidas", "high_coverage": "Mais cobertura"}),
    "xiaomi_detergent_level": ("Quantidade de detergente", {
        "few": "Pouco", "standard": "Padrão", "many": "Bastante", "lots": "Muito"}),
    "xiaomi_carpet_cleaning_method": ("Tapetes", {
        "self_adaption": "Automático", "avoid": "Evitar", "ignore": "Ignorar", "span": "Atravessar"}),
    "xiaomi_edge_sweep_frequency": ("Limpeza das bordas", {
        "every_time": "Sempre", "seven_sweeps": "A cada 7 limpezas"}),
}
# ajustes em traduções que já existem (só o texto, por chave)
FIX_SELECT_STATES = {
    "cleaning_mode": {"mopping": "Passar pano", "sweeping_and_mopping": "Aspirar e passar pano",
                      "mopping_after_sweeping": "Passar pano depois de aspirar"},
}
# termos de Portugal ("A carregar") -> gerúndio do Brasil, em qualquer estado de entidade
PT_PT = {
    "A adicionar água": "Adicionando água", "A aspirar": "Aspirando", "A aspirar e lavar": "Aspirando e passando pano",
    "A carregar": "Carregando", "A dormir": "Dormindo", "A lavar": "Lavando", "A limpar": "Limpando",
    "A localizar": "Localizando", "A retornar para lavar": "Voltando para lavar", "A secar": "Secando",
}


def main(path):
    with open(path, encoding="utf-8") as f:
        d = json.load(f)
    ent = d.setdefault("entity", {})
    sel = ent.setdefault("select", {})
    n = 0
    for key, (name, states) in SELECTS.items():
        cur = sel.setdefault(key, {})
        if cur.get("name") != name:
            cur["name"] = name; n += 1
        st = cur.setdefault("state", {})
        for k, v in states.items():
            if st.get(k) != v:
                st[k] = v; n += 1
    for key, states in FIX_SELECT_STATES.items():
        st = sel.setdefault(key, {}).setdefault("state", {})
        for k, v in states.items():
            if st.get(k) != v:
                st[k] = v; n += 1

    def walk(o):
        nonlocal n
        if isinstance(o, dict):
            for k, v in list(o.items()):
                if isinstance(v, str) and v in PT_PT:
                    o[k] = PT_PT[v]; n += 1
                else:
                    walk(v)
    walk(ent)
    left = sorted({m for m in re.findall(r'"(A [a-zçãé]+(?:ar|er|ir)\b[^"]*)"', json.dumps(ent, ensure_ascii=False))})
    with open(path, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"{n} textos alterados" + (f"; ainda em pt-PT: {left}" if left else ""))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
