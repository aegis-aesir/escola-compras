# 03: Revisão curta da estimativa

**What to build:** em `admin_review` com conferência já feita antes da pesquisa, a tela mostra só a revisão da estimativa: preços, fontes, a conferir, frete, ICMS, refazer busca de item e **Enviar à Diretoria Geral**. As perguntas da conferência aparecem como resumo somente leitura, com o atalho **Alterar conferência** (ticket 05). Pedidos antigos, conferidos depois da estimativa, mantêm o formulário atual. Spec: docs/specs/2026-11-26-compras-fluxo-revisado.md (E3, histórias 23–27). Vocabulário: GLOSSARY.md. Decisões: docs/adr/0001 e 0003.

**Blocked by:** 01.

**Status:** todo

- [ ] Pedido conferido antes da pesquisa não repete as perguntas da conferência na revisão
- [ ] Enviar à Diretoria Geral usa a conferência salva, sem exigi-la de novo; bloqueios de pendência, a conferir, frete e ICMS permanecem
- [ ] Rejeitar continua disponível na revisão
- [ ] Pedido antigo sem conferência prévia mostra a conferência completa como hoje
