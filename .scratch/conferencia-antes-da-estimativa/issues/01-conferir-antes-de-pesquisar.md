# 01: Conferir antes de pesquisar

**What to build:** a solicitação enviada pelo setor (`pending`) passa primeiro pela conferência administrativa: avaliação das quantidades, completude, pendências, recomendação, prioridade validada e critérios de busca. A pesquisa só começa quando a Diretoria Administrativa salva a conferência e escolhe **Salvar e iniciar estimativa**. Rejeitar e devolver ao setor continuam disponíveis na conferência, antes de qualquer pesquisa. A ponte nunca pesquisa pedido sem conferência salva. Spec: docs/specs/2026-11-26-compras-fluxo-revisado.md (E3, histórias 23–27). Vocabulário: GLOSSARY.md. Decisões: docs/adr/0001 e 0003.

**Blocked by:** None (can start immediately).

**Status:** todo

- [ ] Pedido `pending` sem conferência salva não gera tarefa de estimativa (servidor recusa `research`)
- [ ] **Salvar e iniciar estimativa** grava a conferência e muda para `estimating` na mesma operação, com autoria e data
- [ ] Rejeitar e devolver ao setor funcionam na conferência sem estimativa, com as mesmas garantias atuais
- [ ] Complementação pendente impede iniciar a estimativa
- [ ] Reabertura, reanálise do Master e reapresentação de adiado voltam à conferência antes da pesquisa quando não há estimativa
- [ ] Pedidos já em `estimating` ou `admin_review` na publicação seguem o fluxo atual, sem reprocessar
- [ ] AGENTS.md atualizado onde dizia que a ADM inicia a estimativa direto do `pending`
