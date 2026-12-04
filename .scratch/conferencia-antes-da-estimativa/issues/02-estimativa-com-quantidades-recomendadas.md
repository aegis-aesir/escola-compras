# 02: Estimativa com quantidades recomendadas

**What to build:** a tarefa de pesquisa e o cálculo da estimativa usam a quantidade recomendada na conferência (`recommendedQuantity_N`; em branco = solicitada). Item recomendado com zero não é pesquisado e aparece como "não recomendado", fora do total. A quantidade solicitada permanece em `items` sem alteração. A simulação de frete leva a quantidade recomendada. Spec: docs/specs/2026-11-26-compras-fluxo-revisado.md (E3, histórias 23–27). Vocabulário: GLOSSARY.md. Decisões: docs/adr/0001 e 0003.

**Blocked by:** 01.

**Status:** todo

- [ ] Ponte simulada recebe a quantidade recomendada na tarefa e no `freightSimulation`
- [ ] Subtotal do item = preço unitário × quantidade recomendada; total do pedido soma só itens recomendados
- [ ] Item com recomendação zero não gera pesquisa e fica fora do total, com a marca "não recomendado"
- [ ] Itens e formulário do setor não mudam
- [ ] Estimativas anteriores (sem conferência prévia) continuam lidas com a quantidade solicitada
