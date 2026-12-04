# 05: Mudar a conferência depois da estimativa

**What to build:** na revisão, a Diretoria Administrativa pode alterar a conferência. Regra aprovada em 01/12/2026: mudar só a quantidade recomendada conserva preço unitário e fonte, recalcula o subtotal do item e o total do pedido, sem nova pesquisa; os outros itens não mudam. Frete da loja simulado com outra quantidade passa a **a conferir** (motivo "quantidade alterada"); frete por percentual e ICMS são recalculados. Alterações ficam no histórico com autoria e data. Mudar critérios de busca de um item segue o `research_item` atual. Spec: docs/specs/2026-11-26-compras-fluxo-revisado.md (E3, histórias 23–27). Vocabulário: GLOSSARY.md. Decisões: docs/adr/0001 e 0003.

**Blocked by:** 02, 03.

**Status:** todo

- [ ] Alterar a quantidade recomendada de um item recalcula só esse item e o total, sem criar tarefa de pesquisa
- [ ] Preço unitário, fonte e origem do produto permanecem; o histórico registra a quantidade anterior e a nova
- [ ] Frete da loja simulado com a quantidade antiga vira a conferir; percentual e ICMS são recalculados
- [ ] Recomendação mudada para zero tira o item do total; voltar de zero para um valor sem preço deixa o item pendente com motivo
- [ ] Em `general_review` sem aprovação, a revisão da conferência segue a regra atual e permanece na fila da DG
