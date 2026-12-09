# Google Shopping para estimativas — 09/12/2026

Branch `t3/google-shopping-estimativa`, base `7aad051507e69608339d257beaa83ba40ebdebb1` (hotfix Cocil `2026.12.09.3`). O commit da entrega é o que acrescenta esta seção. Homologação local com ponte em modo de checagem e D1 temporário. Sem migração, publicação ou instalação nos CTs.

- Master e ADM podem marcar **Google Shopping** por item, junto das lojas autorizadas. A pesquisa direta continua primeiro. O resultado de Shopping só entra após abrir e validar a ficha da loja. O cartão fornece apenas o link. Sem frete comprovado pela ficha, o leitor retorna `not_shown`, sem valor.
- Os detalhes recolhíveis registram origem, loja e link seguro quando disponível, além do motivo de descarte. Registram também consulta sem resultados e fonte indisponível. A ponte e o Site filtram os eventos pela autorização do item. O Site anuncia `shopping-v1` apenas para a tarefa que usa a opção.
- Arquivos compartilhados: critérios, resumo e eventos de estimativa em `app/`, fila em `lib/integrations.ts`, transporte Hermes em `integrations/openclaw/` e pesquisador em `integrations/hermes/`. A opção depende dos três componentes nesta versão.

## Acesso e configuração

O caminho atual de Google Search abre `https://www.google.com/search` e seleciona links de títulos da busca comum. A [Merchant API](https://developers.google.com/merchant/api/overview) é voltada ao catálogo do próprio lojista e o [Custom Search JSON API](https://developers.google.com/custom-search/v1/reference/rest/v1/cse/list) oferece páginas e imagens. Não foi encontrada API pública oficial que liste ofertas de terceiros da aba Shopping. Os [termos do Google](https://policies.google.com/terms?hl=pt-BR) restringem automação contrária às instruções de máquina, e o [robots.txt](https://www.google.com/robots.txt) bloqueia rotas de busca e de fichas do Shopping. Não houve consulta automatizada a essas rotas, contratação ou uso de chave de terceiros.

Para habilitar dados reais, é necessário acesso programático autorizado aos resultados brasileiros do Google Shopping, com direito de reutilizar os links diretos dos lojistas. Se a fonte exigir licença, assinatura ou chave, a escola precisa ter esse acesso junto à fonte e configurar a credencial no conector aprovado, fora do projeto. A escola também precisa disponibilizar esse conector ao serviço Hermes por um socket Unix local com acesso restrito, apontado por `CEEA_SHOPPING_SOCKET`. O projeto não inclui provedor de coleta nem credencial. Sem o socket autorizado, a opção relata fonte indisponível.

O contrato é uma mensagem JSON por linha. Pedido `{"source":"google_shopping","query":"…","market":"BR","limit":5}`. Resposta bem-sucedida `{"source":"google_shopping","status":"ok","results":[{"url":"https://loja-autorizada/produto"}]}`. Retornar lista vazia somente após consulta real bem-sucedida sem resultados. Em falhas, retornar erro ou fechar a conexão. Usar links diretos de produto; links intermediários, parâmetros de rastreamento e preços de cartão não integram a evidência.

O leitor abre fichas HTTPS públicas, sem sessão de loja, login, carrinho, checkout, CEP ou contato. Remove parâmetros e fragmentos, verifica a loja autorizada e endereços públicos antes de cada conexão e restringe redirecionamentos à mesma loja. A validação exige oferta principal, produto/variante, unidade/embalagem e total literal em BRL. Alguns layouts podem omitir essa prova no HTML público; nesse caso o resultado é descartado, com motivo.

## Validação

- `node scripts/google-shopping-pilot-test.mjs` executou a ponte `--check` com o pesquisador isolado e um conector de fixture por socket local. A entrada da Glasu branco neve semibrilho 18 L trazia critérios, sem preço ou URL. A fixture confirmou R$ 389,90 na ficha fictícia e ignorou o valor do cartão. Descartou 3,6 L, marfim, branco gelo e preço em parcelas. Confirmou frete ausente, separação entre indisponibilidade e lista vazia e continuidade do catálogo direto.
- `python3 -B -m unittest discover -s integrations/hermes` incluiu a regressão Cocil e os testes de destino privado, redirecionamento, preço relacionado e parcela. `node scripts/research-events-test.mjs` conferiu fila, armazenamento e autorização com D1 temporário. A interface foi verificada em `estimate-criteria-ui-test` e `estimate-redesign-test`. Também foram executados TypeScript, build, testes de fluxo, critérios e ponte/frete.
- **Evidência real de loja**. A [ficha pública da Cocil](https://www.cocil.com.br/tintas-e-acessorios/glasurit-acrilico-semi-brilho/tinta-acrilica-glasurit-semibrilho-branco-neve-18l) mostrou Glasu branco neve semibrilho 18 L, R$ 389,90 e conteúdo da embalagem de 18 L em consulta direta. A leitura atual da loja e o [piloto do hotfix](VALIDACAO-COCIL-PRECO.md) não demonstram descoberta real pelo Shopping. A ficha pública não comprova de forma explícita a unidade comercial de uma lata nem frete para o CEP e a quantidade do pedido.
- **Bloqueio do piloto real pelo Shopping**. O ambiente local não expõe o executor `/opt/ceea-hermes/solicitar.py` nem o socket Hermes `/run/ceea-pesquisa.sock`. Também não havia fonte Shopping autorizada configurada. A única execução pelo fluxo Shopping foi a fixture. Nenhum pedido real, loja autenticada, envio ou serviço de produção foi alterado.

# Pesquisa adaptativa por item (Hermes) — 05/12/2026

Branch **codex/pesquisa-adaptativa**, base `main` 04dd063. Commits: a9f4f1a, bfa8ed3, b908edc, 2dde40c. **Não publicado e não instalado no CT 104.** Sem migração D1.

**Causa do erro:** a consulta enviada ao catálogo juntava a descrição e os mínimos. Na Cocil (consulta pública feita em 04/12/2026):
- "tinta glasu semibrilho branco neve 18 L", com espaço, volta sem resultado;
- a consulta com termos repetidos também volta sem resultado;
- "glasu semibrilho branco neve" lista as latas de 18 L e de 3,6 L.

**O que mudou no Hermes** (`integrations/hermes`):
- Cada loja recebe até 5 consultas, nesta ordem:
  - variantes montadas automaticamente: critérios sem repetição, nome com a medida colada e nome sem a medida;
  - até duas reformulações do gpt-6.2-sol, só com palavras dos critérios;
  - uma navegação por categoria ou filtro.
- Limite de tempo. Depois de duas indisponibilidades seguidas da loja, a pesquisa desiste.
- Nada foi escrito para um produto ou SKU específico.
- Volume citado em um requisito precisa estar na mesma oferta e no título. Uma página de 3,6 L que cita 18 L nos produtos relacionados é recusada. O volume da embalagem não se confunde com a quantidade pedida.
- `store_popups` agora carrega no modo isolado do serviço (`python -I` com runpy). O código da homologação derrubava a pesquisa nesse modo.
- `analysisInstructions.txt` passa a ser versionado.

**Ponte** (`hermes-research.mjs`):
- Repassa a consulta e a etapa (inicial, reformulada ou categoria) só quando o Site anunciou `researchTrace:'query-v1'`. Um Site antigo recusaria esses campos.
- Da consulta, mantém só as palavras dos critérios.

**Site:**
- `claimJob` anuncia `query-v1`.
- O esquema de eventos aceita `query` (só letras, números e espaços) e `step`.
- `completeJob` descarta a consulta se houver palavra fora dos critérios.
- O painel recolhido mostra a etapa e a consulta, só para Master e ADM.

**Testes:**
- Python, 25 testes (`test_adaptive_search.py` e `test_service_loading.py` são novos).
- Ponte, 33 testes.
- Site: `research-events-test`, `estimate-redesign-test`, `workflow-test`, `request-work-test`, `tsc` e build.
- `estimate-store-freight-test` já falhava na `main` (texto da interface antiga) e não tem relação com esta mudança.

**Antes e depois** (catálogo simulado igual ao da Cocil):
- Antes (código do CT 104): uma consulta, nenhuma oferta.
- Depois: a segunda consulta acha a lata de 18 L (R$ 389,90), e a de 3,6 L é recusada.

**Verificação real no CT 104** (pasta temporária, `/opt/ceea-hermes` intocado):
- O navegador de pesquisa do Hermes fica em 10.0.0.59, que estava inacessível ("No route to host").
- A versão nova carregou, reformulou a consulta até "glasu semibrilho branco neve" e terminou como falha que pode ser repetida, com o diagnóstico de cada tentativa.
- A validação real das ofertas na loja fica pendente até o navegador voltar.

**Reversão:** a produção não mudou. Para instalar no futuro, fazer backup de `/opt/ceea-hermes` e da ponte. Para voltar, restaurar o backup.

# Mesa de compras na aba Solicitação e Dashboard de Compras — 05/12/2026

> **Atualização 05/12/2026 — Financeiro com Dashboard (decisão do Victor).** Financeiro e Diretoria Geral têm Dashboard e Resumo Mensal. A DG segue igual (Dashboard, Aprovação Diretoria, Resumo Mensal). O Financeiro passa a ter **Dashboard** como primeiro item (Dashboard, Solicitação, Execução, Resumo Mensal) e abre nele. Para o Financeiro o Dashboard é só de acompanhamento: indicadores **Em acompanhamento**, **Em execução**, **Recebidas** e **Necessidade aprovada no mês**; barras só das etapas posteriores à aprovação da DG (Cotação, Execução, Recebidas); sem pesquisa automática, pesquisas/cotações automáticas, ponte, envio, atividade recente (nomes de usuários), Nova solicitação ou Agente WhatsApp; atalhos só para Solicitação, Execução e Resumo Mensal. Usa apenas os dados que a API já entrega ao perfil (pedidos com `generalApproval`), sem endpoint novo. O resumo de quatro indicadores no topo da Solicitação do Financeiro foi **retirado**: repetia os números do Dashboard; a Solicitação fica como lista. Na mesma tela, o Financeiro deixa de ver o bloco vazio "Precisa da sua ação" (o perfil nunca tem ação) e fica só com "Em acompanhamento". O Setor mantém o resumo (não tem Dashboard). Testes atualizados: `process-navigation-test`, `finance-profile-test`, `purchase-dashboard-test` (Financeiro sem telas operacionais e barras somando só pedidos aprovados). Capturas `10-financeiro-dashboard.png` e `07-financeiro-solicitacao.png` refeitas.

Branch `codex/mesa-dashboard` (worktree `/srv/ia/projetos/ceea-manager/mesa-dashboard`), base `main` `04dd063`. Sem migração, sem endpoint novo, sem mudança na API, nas permissões ou na navegação dos perfis. Não mesclado na main e não publicado.

## O que mudou

- **Aba Solicitação (Master e Diretoria Administrativa)** recebe todo o conteúdo da antiga "Mesa de compras" (que era a tela do menu Dashboard): **Precisa da sua ação**, **Em acompanhamento**, **Ver todas**, **Aguardando decisão da DG (n)**, **Agente WhatsApp** e **Atividade recente**. A lista anterior da aba (pendências, adiadas e rejeitadas) continua disponível no novo filtro **Mostrar → Pendências, adiadas e rejeitadas**; sem filtro, os rejeitados aparecem em **Não aprovadas**. Busca e filtro de status valem para tudo. O nome da aba continua "Solicitação". Regras em `app/request-desk.ts`.
- **Dashboard** (`app/purchase-dashboard.ts` + `app/purchase-dashboard-panel.tsx`): métricas (precisa da sua ação, em andamento, aguardando a DG, prazos em até 7 dias), solicitações por etapa (mesma regra das abas, com atalho para cada fila), com quem está (ADM, DG, setores, pesquisa automática), paradas há mais tempo, prazos vencendo (prazo da etapa e data necessária; vencidos e próximos 7 dias), valores do mês (estimado, necessidade aprovada pela DG e realizado, competência em America/Manaus, mesma base do Resumo Mensal), pesquisas e cotações automáticas (em andamento, conferir, com falha, últimas falhas, contato da ponte e chave de envio; só Master/ADM), atalhos e atividade recente.
- **Diretoria Geral**: não tem a aba Solicitação (regra atual mantida). Por isso as listas da Mesa dela (Precisa da sua ação = fila da DG; Em acompanhamento) continuam no Dashboard, abaixo dos indicadores.
- **Setor**: não tem Dashboard no menu. Ganhou quatro indicadores no topo da Solicitação, calculados só sobre o que já recebe (sem valores). **Financeiro**: ver atualização de 05/12/2026 acima (Dashboard no menu).
- Menu: "Todas as solicitações" fica destacada sob Solicitação para Master/ADM e sob Dashboard para a DG.

## Comparação Mesa × Solicitação (antes)

| Item | Mesa (menu Dashboard) | Solicitação | Agora |
| --- | --- | --- | --- |
| Perfis com acesso | admin, administrativo, geral | admin, administrativo, solicitante, financeiro | iguais (sem mudança) |
| Precisa da sua ação / Em acompanhamento (pedidos ativos) | sim (admin, adm, geral) | só Setor e Financeiro | Solicitação (admin/adm); Dashboard (geral); Setor/Financeiro como antes |
| Pendências, adiadas e rejeitadas (admin/adm) | não (rejeitadas fora) | sim | Solicitação: filtro Mostrar + seção Não aprovadas |
| Busca e filtro de status | não | sim | sim, sobre toda a lista |
| Ver todas / Aguardando decisão da DG | sim | não | Solicitação (admin/adm) e indicadores do Dashboard (geral) |
| Agente WhatsApp (admin/adm) | sim | não (só em Cotação) | Solicitação e atalhos do Dashboard |
| Atividade recente | sim | não | Solicitação (admin/adm) e Dashboard |
| Nova solicitação | sim (admin/adm) | sim | sem mudança |
| Meus rascunhos / Rascunhos e arquivadas (Master) | não | sim | sem mudança |
| Dados da API | mesmos do perfil | mesmos do perfil | sem mudança |

## Testes

- Novo `scripts/purchase-dashboard-test.mjs`: cálculos (etapas, responsáveis, paradas, prazos, valores com competência de Manaus, tarefas) e recorte dos cinco perfis; aba unificada não perde nenhum pedido da Mesa nem da lista anterior.
- Passaram: `tsc --noEmit`, `npm run build`, `workflow-test`, `process-navigation-test`, `request-work-test`, `finance-profile-test`, `estimate-redesign-test`, `unified-archives-test`, `redesign-shell-test`, `request-archive-test`, `local-auth-test`. ESLint de `app/dashboard.tsx` igual à main (0 erros, 11 avisos antigos); arquivos novos sem avisos. `estimate-store-freight-test` já falhava na main (texto antigo da interface).

## Prévia

Homologação isolada, análoga à da porta 5185 (mesmo servidor de perfis fictícios, cópia própria): `http://localhost:5186/homologacao` no navegador interno do T3, escolher um dos cinco perfis. D1/R2 em memória (Miniflare), 13 pedidos fictícios recriados a cada reinício, ponte e conexões externas bloqueadas. Scripts em `~/.cache/ceea-hml-mesa-dashboard/` (`publicar-local.sh` refaz a prévia com o `dist` atual; só mexe na 5186). Capturas locais em `outputs/capturas/` (fora do Git).

## O que falta / decisões

- Victor decidiu em 05/12/2026: Financeiro com Dashboard; Setor continua só com o resumo na Solicitação.
- Coordenador: integrar na main, versão visível e publicação.

---

# E1 ticket 08 — ICMS estimado pela diferença de alíquota — 28/11/2026

Branch **codex/compras**, base **4ba2a04** (v2026.11.28.1). Premissa fiscal do usuário (27/11/2026): a escola paga o DIFAL nas compras de outro estado. **Sem migração D1**: tabela e chave no JSON dos ajustes da escola (`icmsTables`, `icmsEnabled`, histórico em `estimateSettingsHistory`) e o ICMS em `estimate.lines` (`kind:'icms'`; campos `originState`, `originStateVerified`, `originStateSource`, `icmsException`, `icmsInternalRate`, `icmsInterstateRate`, `icmsRate`, `icmsBasis`, `icmsTableFrom`; `EstimateEdit.kind:'icms'` e `action:'icms_table'`). **Ponte não muda** (nenhum arquivo do CT 105).

- Configuração (`app/api/data/route.ts`, ação `icms_settings`; `icmsSettingsSchema` em `app/estimate-icms.ts`): só Master; tabela por vigência (data inicial; interna AM; interestadual por UF de origem, sem AM; até 10 exceções), alíquotas 0–100 com até 2 casas; salvar a mesma data inicial substitui aquela vigência (a anterior fica no histórico), as demais permanecem; a tabela vigente é a de maior data inicial até hoje (Manaus); ligar exige tabela vigente; cada mudança vai ao histórico e à auditoria, com proteção contra alteração concorrente. `estimate_settings` e `settings` preservam esses campos. Tela (`app/estimate-settings-panel.tsx`): valores sugeridos marcados "conferir com o contador" só sem tabela salva (interna AM 20%; 7% SP/RJ/MG/PR/SC/RS; 12% demais; importado 4%) — nunca usados no cálculo; botão ligar/desligar; tabelas salvas e histórico.
- Regra (`withIcmsLines` em `app/estimate-lines.ts`, aplicada por `estimateFromLines` com a política `freightPolicy(r,settings,now)`, que agora leva `icms:{enabled,table}`): chave desligada → `awaiting_accountant`; assinatura → `not_applicable` (serviço digital, sem DIFAL de mercadoria); sem tabela/preço/frete → `pending`; sem UF ou sem alíquota da UF → `to_check` sem valor; UF AM → `not_applicable`; demais → (interna − interestadual ou exceção) × (produto + frete), nunca negativo, com a vigência registrada. UF da pesquisa (`analysis.originState`, opcional) com trecho literal → `automatic`; sem trecho → `to_check` com valor. ICMS manual (valor) permanece; UF manual/aceite permanecem enquanto o cálculo é o mesmo, senão voltam a `to_check` ("Recalculado…").
- Ações da revisão (`app/workflow.ts`, só `admin_review`, ADM/Master): `estimate_icms` (UF + exceção opcional, ou valor + justificativa; exige a chave ligada), `accept_estimate_item` com `kind:'icms'`, `estimate_icms_table` (recalcula pela tabela vigente). Histórico em `estimateEditHistory` e auditoria.
- Total: produtos + frete + ICMS, cada um uma vez (`estimateLinesTotal`); `estimateComposition` ganha `icms`; a **Composição da estimativa** tem colunas ICMS estimado/Origem do ICMS e a linha ICMS estimado. Cabeçalho da estimativa mostra produtos + frete + ICMS.
- Envio à DG: `estimateSendBlockMessage(r,icmsEnabled)` (`admin_review`, `budget_management` com envio e botões) exige ICMS resolvido só com a chave ligada; a decisão da DG continua com `estimatePendingMessage`, sem ICMS.
- Compatibilidade: estimativas sem linha de ICMS continuam lidas; com a chave ligada, antes do envio exigem **Calcular ICMS pela tabela vigente**; formato antigo (sem `lines`) não exige ICMS; pedidos já na DG não passam a exigir.
- Testes: novo `scripts/estimate-icms-test.mjs` (D1 Miniflare + rota real + ponte simulada + interface). Ajustado `scripts/estimate-freight-percent-test.mjs` (composição com `icms` e coluna extra no total geral).

**Para o coordenador / usuário:** publicar o Site. Depois o Master confere a tabela com o contador, salva em Configurações (os valores sugeridos não valem até serem salvos) e liga a chave. Enquanto desligada, nada muda no envio. Ao ligar, pedidos em `admin_review` passam a exigir o ICMS (botão **Calcular ICMS pela tabela vigente**) e, como a ponte atual não identifica a UF da loja, a Diretoria Administrativa informa a UF de origem de cada item (ou o valor) — tarefa futura opcional: a ponte devolver `analysis.originState` + `originStateQuote` (contrato já aceito pelo Site).

---

# E1 ticket 07 (complemento) — frete conferido no checkout, sem concluir compra — 27/11/2026

Branch **codex/compras**, base **d49703c** (v2026.11.27.2). Pedido do usuário: "o agente web pode ir até o final da simulação de compra pra verificar o valor real do frete". **Sem migração D1; protocolo `criteria-v1` sem mudança; Site sem mudança obrigatória.** `app/system-version.ts` não foi alterado.

- `integrations/openclaw/mercado-browser.mjs`: `readMercadoPage(ctx)` devolve também `schoolDestination` (booleano); novo `checkoutMercadoStep` (um clique por passo, lista branca "Comprar agora"/"Continuar", rótulos proibidos, parada em pagamento/destino/host/limite, sem preencher nem exportar dados pessoais) e `checkoutFreightLine` (linha "Frete conferido no checkout, sem concluir compra…", ou "a conferir"/"valor ambíguo"); `researchMercadoLivre(item,call,destination,{checkoutFreight})` roda a etapa no máximo uma vez, só sem frete comprovado no anúncio e com destino da escola confirmado, até 3 cliques / 10 avaliações / 45 s, fechando só a própria aba.
- `client.mjs`: `bridgeConfig().checkoutFreight` = `ESTRELAS_BROWSER_CHECKOUT_FREIGHT=true` **e** `ESTRELAS_BROWSER_RESEARCH=true`, nunca em teste local; repassado ao navegador. `ceea-compras-bridge.service`: `ESTRELAS_BROWSER_CHECKOUT_FREIGHT=false` fixo no `ExecStart`.
- `price-evidence.mjs` (`classifyFreight`, compartilhado): trecho com "a conferir"/"ambíguo" → a conferir; trecho "conferido no checkout, sem concluir compra" comprovado ganha esse motivo. `agent-estimator.mjs`: instrução para preferir a linha do checkout e marcar `approximate` quando ambígua.
- Hosts: anúncio em `produto.mercadolivre.com.br`/`www.mercadolivre.com.br`; checkout só `https://www.mercadolivre.com.br/checkout/…` e `/gz/checkout/…` (não conferidos na conta real). Mercado Pago, login, carrinho e conta = parada.
- Testes: novo `integrations/openclaw/checkout-freight.test.mjs` (DOM e transporte fictícios, código da página avaliado de verdade, todos os cliques registrados e restritos à lista branca: caminho feliz, grátis, ambíguo, botões proibidos/fora da lista, tela de pagamento, destino diferente, quantidade diferente, limite de cliques e de tempo, host fora da lista, chave desligada, aba fechada). Rodados: `node --test integrations/openclaw/*.test.mjs scripts/agent-routing-test.mjs`, `mercado-browser-test`, `price-evidence-test`, `workflow-test`, `estimate-store-freight-test`, `estimate-freight-percent-test`, `tsc --noEmit`, `npm run build`.

**Para o coordenador:** copiar para o CT 105 `integrations/openclaw/mercado-browser.mjs`, `client.mjs`, `price-evidence.mjs`, `agent-estimator.mjs` e `ceea-compras-bridge.service` (este com `systemctl daemon-reload`), e reiniciar a ponte. Com a unidade versionada a etapa continua **desligada** (e o navegador também). Ligar só com autorização do usuário, seguindo `PONTE-LINUX.md` ("Frete conferido no checkout"), depois de confirmar que a conta `compras` não tem cartão salvo nem compra com 1 clique. Publicar o Site só é necessário para o motivo novo do frete comprovado (sem publicar, o Site usa o motivo genérico). Nada foi exercitado no Mercado Livre real.

---

# Publicação da estimativa E1 — 26/11/2026

Publicada a versão **2026.11.26.2** do CEEA Manager, SHA `21d0a9c1f319217fa7e001ed57529d9b45b41918`, versão Sites **74**, ambiente **9**, implantação `appgdep_6b082efcb8b0819180c7a8435a21bd5d`. O projeto existente, a audiência pública e os vínculos D1 e R2 foram preservados. Nenhuma migração foi aplicada. O CT 110 recebeu HTTP 200 do endpoint de saúde usando a credencial existente.

Após a publicação, somente `price-evidence.mjs`, `client.mjs` e `agent-estimator.mjs` foram atualizados no CT 105. Os hashes coincidiram com o SHA publicado. A unidade da ponte reiniciou às 13h12min33s UTC em menos de um segundo e concluiu o primeiro ciclo às 13h12min39s UTC, sem tarefas na fila. O protocolo `criteria-v1`, a trava de ativação e `ESTRELAS_ENABLE_SEND=false` foram conferidos. O gateway manteve o mesmo processo e respondeu HTTP 200. O monitor leu um sinal gravado depois do reinício, e não houve registro de aviso.

`handler.js` e `select-message.mjs` têm versões anteriores da importação de mensagem selecionada no CT 105. As diferenças foram informadas à coordenação antes da atualização e esses arquivos foram preservados. A validação de uma solicitação real da estimativa fica para uso da coordenação.

---

# E1 ticket 07 — frete da loja até o CEP da escola — 27/11/2026

Branch **codex/compras**, base **6e5a2cd** (v2026.11.27.1). Inclui o ajuste pedido pelo usuário em 27/11/2026, que prevalece sobre o ticket 06 onde conflita: "o frete tem que pegar da estimativa" e "o CEP tem que estar embutido no sistema porque não muda". **Sem migração D1**: campos novos só no JSON (`EstimateLine.freightSource:'store'`, `analysis.freight` na evidência da tarefa; `EstimateEdit` `kind:'freight'` + `action:'research_result'`).

- CEP embutido: `app/school-destination.ts` (`69086-665`, Manaus/AM). Configurações do Master mostram o CEP só para leitura; o percentual continua editável só pelo Master, com histórico. `estimate_settings` ignora CEP enviado; `schoolCep` e o histórico gravados antes ficam preservados, sem uso.
- Protocolo: `claimJob` acrescenta `freightSimulation:{cep,city,state,quantity}` às tarefas `estimate_search` (não às de assinatura/digital; não gravado na tarefa). Ponte: `client.mjs` valida e repassa ao navegador e ao agente; `mercado-browser.mjs` simula quantidade + CEP na página do produto (`simulateMercadoShipping`, melhor esforço, só `evaluate`) e `readMercadoPage(ctx)` exporta o frete com o CEP da escola apenas quando o destino exibido é esse CEP (destino da conta só como booleano; e-mail, CPF, endereço, nome e outros CEPs omitidos); `agent-estimator.mjs` pede `freight:{status,amount,quote,cep,quantity,approximate,reason}` da mesma página do preço.
- Regra compartilhada `classifyFreight` (`price-evidence.mjs`): comprovado (literal, CEP da escola e quantidade pedida no trecho), grátis comprovado = 0, a conferir com motivo (aproximado/deduzido, destino não confirmado, outra quantidade), `null` sem frete utilizável. Site (`lib/integrations.ts`): `freightSchema` em `/complete` (fora do formato → descartado, resultado aceito); `searchOutcomeFreight` cria a linha `freightSource:'store'` na primeira saída e em `projectItemResearch` (nova busca substitui o frete do item, exceto manual). `withFreightLines` mantém o frete da loja enquanto o produto tem a mesma URL; senão percentual (motivo "Frete por percentual — loja não exibiu frete" ou "— preço do produto informado manualmente") ou pendente ("Loja não exibiu frete. Percentual padrão… não configurado…").
- Interface (`app/estimate-review.tsx`): frete comprovado da loja só leitura com link; a conferir da loja com link, aceitar ou substituir; recálculo pelo percentual não alcança frete da loja; texto informa o CEP.
- Compatibilidade: ponte antiga → sem frete → percentual/pendente; ponte nova com Site antigo → `freight` descartado → percentual. Protocolo continua `criteria-v1`; não há novo anúncio nem ordem obrigatória de publicação (recomendado: Site primeiro, depois a ponte, para já aproveitar o frete). Pedidos existentes: aceitos/manuais intactos; to_check por percentual antigos mantêm o motivo anterior.
- Testes novos: `integrations/openclaw/freight-evidence.test.mjs` (regra, privacidade do navegador, simulação, protocolo e agente) e `scripts/estimate-store-freight-test.mjs` (D1 Miniflare + rota real + interface). Ajustado: `scripts/estimate-freight-percent-test.mjs` (CEP não editável, novo motivo e texto).

**Para o coordenador:** publicar o Site; depois copiar para o CT 105 `integrations/openclaw/price-evidence.mjs`, `client.mjs`, `agent-estimator.mjs` e `mercado-browser.mjs` e reiniciar a ponte (sem mudar `criteria-v1`, chaves de envio ou `handler.js`/`select-message.mjs`). A simulação real no Mercado Livre não foi exercitada (nenhuma busca real): na primeira estimativa real, conferir se o frete veio "comprovado" ou "a conferir"; quantidades acima de 6 e a calculadora de CEP dependem do layout atual do site e podem cair em "a conferir". O CT 105 só usa o navegador com `ESTRELAS_BROWSER_RESEARCH=true`; nas páginas públicas (`web_fetch`) não há simulação e o frete exibido fica a conferir.

---

# E1 ticket 06 — frete estimado por percentual — 27/11/2026

Branch **codex/compras**, base **ee85986**. **Sem migração D1**: a configuração fica no JSON dos ajustes da escola (`school.data`: `schoolCep`, `freightPercent`, `estimateSettingsHistory`) e o frete em `estimate.lines` (campos novos `freightPercent`/`freightBasis`; `EstimateEdit.kind:'freight'` e `action:'freight_percent'`). **Ponte não muda** (nenhum arquivo do CT 105): o frete é calculado no Site.

- Configuração (`app/api/data/route.ts`, ação `estimate_settings`, `estimateSettingsSchema` em `app/model.ts`): só Master; CEP `00000-000` (aceita sem hífen), percentual 0–100 com até 2 casas; campo vazio remove o valor; cada mudança entra em `estimateSettingsHistory` (autor, data, antes/depois) e na auditoria; gravação protegida contra alteração concorrente. A ação `settings` existente preserva esses campos. Na leitura, o histórico só vai ao Master. Tela: `app/estimate-settings-panel.tsx` em Configurações. Nenhum CEP/percentual padrão no código; o percentual ainda não foi definido pelo usuário e o CEP 69086-665 só foi usado nos testes locais.
- Regra (`app/estimate-lines.ts`): `withFreightLines` cria/atualiza uma linha de frete por item (percentual × subtotal do produto, `to_check`, motivo "Frete por percentual (X% sobre o valor do produto)"); sem percentual ou sem preço do produto → `pending` com motivo; assinatura digital → `not_applicable`; manual permanece; aceito permanece enquanto o subtotal não muda. `estimateFromLines` aplica a regra quando recebe a política (`freightPolicy`), o que acontece na saída da Estimativa, no resultado de busca refeita, em `research_item` e nas ações `estimate_item`/`accept_estimate_item`. Ações novas: `accept_estimate_item` com `kind:'freight'`, `estimate_freight` (valor ≥ 0, fonte ou justificativa obrigatória, link opcional) e `estimate_freight_percent` (recalcula pelo percentual atual; 409 sem percentual ou sem mudança). Todas Master/ADM, só em `admin_review`, com histórico e auditoria.
- Total: produtos + frete, cada frete uma vez (`estimateLinesTotal`; `estimate.freight` = soma das linhas). `estimateComposition` e a tabela **Composição da estimativa** (`EstimateComposition` em `app/estimate-review.tsx`) mostram produtos, frete por item com origem e total geral para DA, DG e Financeiro.
- Envio à DG: `estimateSendBlockMessage` (pendências e a conferir de produto + frete pendente/a conferir) em `admin_review`, `budget_management` com envio e nos botões; a decisão da DG (`approve`/`decide_need`) continua com `estimatePendingMessage`, sem frete, para não travar pedidos já enviados.
- Compatibilidade: estimativa por item anterior (frete único "não apurado") é lida sem mudança; antes do envio exige frete — o botão **Calcular frete pelo percentual** ou o frete manual converte para linhas por item. Formato antigo sem `lines`: frete único; com frete informado conta como manual; "não apurado" passa a bloquear o envio (refazer a estimativa completa com o frete). Assinaturas nos dois formatos não exigem frete.
- Testes: novo `scripts/estimate-freight-percent-test.mjs` (D1 Miniflare + rota real + interface). Ajustados ao novo bloqueio (o envio agora também exige frete): `estimate-to-check-test`, `estimate-item-fill-test`, `partial-estimate-exit-test`.

**Para o coordenador:** publicar o Site; depois o Master cadastra CEP e percentual em Configurações. Até lá, toda estimativa nova sai com frete pendente por item e a DA precisa informar o frete manualmente antes de enviar à DG (decisão consciente: sem percentual, o frete não é inventado). Pedidos hoje em `admin_review` com estimativa por item vão exigir o frete antes do envio.

---

# E1 ticket 05 — marca "a conferir" — 26/11/2026

Branch **codex/compras**, base **cdeaf5d** (ticket 04). Sem migração D1: só valores novos em campos JSON existentes (`origin:'to_check'|'accepted'`, `EstimateEdit.action:'accept'`).

- Regra compartilhada (`integrations/openclaw/price-evidence.mjs`): nova `classifyEvidence(item,page)` com três desfechos — `verified` (a validação estrita de `extractReference`, sem mudança), `to_check` (preço total em BRL que aparece literalmente na página escolhida, mas com produto parecido, unidade/embalagem diferente, embalagem não confirmada ou trecho literal incompleto; devolve o preço por unidade e o motivo "A conferir: …" + justificativa do agente, até 800 caracteres) e `pending` (sem preço utilizável: moeda/tipo de preço errados, outra URL, `needs_review`, ou preço que não aparece na página — nunca vira valor). A ponte (`client.mjs`) e o Site (`completeJob`, projeções, progresso, painel de integração) usam a mesma função.
- Agente de análise (`agent-estimator.mjs`): instruções pedem `status:"to_check"` quando houver preço com comprovação incompleta; `needs_review` só sem preço. A resposta `to_check` deixou de ser rebaixada a `needs_review`.
- Site (`lib/integrations.ts`): `/complete` aceita `analysis.status` `verified|to_check` (campos de comprovação opcionais, limites de tamanho mantidos); a evidência só é guardada se a regra não a classificar como pendência. A regra de desfecho duplicada entre `projectAutomaticEstimates` e `projectItemResearch` foi extraída para `searchOutcomeLine` (comprovado → `automatic`; a conferir → `to_check` com `reason`; senão `pending`). Notas e auditoria contam os valores a conferir.
- Aceite: ação `accept_estimate_item` (`app/workflow.ts`, regra `acceptEstimateItem` em `app/estimate-lines.ts`), Master/ADM, só em `admin_review`, só linha `to_check`; vira `accepted` com autor/data, mantendo valor, fonte e motivo; entrada `action:'accept'` em `estimateEditHistory` e auditoria. Aceito não é aceito de novo nem substituído por `estimate_item` (409). Substituir por manual já existia (ticket 03).
- Bloqueio: `estimatePendingMessage` passa a contar também `estimateToCheckItems` (a conferir não aceito), então `admin_review`, `budget_management` com envio, `approve` e `decide_need` recusam com 409 e os botões ficam desabilitados com o aviso. `estimatePendingItems` (com `searching`) não mudou.
- Interface: na revisão, bloco destacado (`.estimate-to-check`) por item a conferir com valor, motivo, link, botão "Aceitar valor de …" e "Substituir por valor manual"; painel lista "Valores a conferir"; fontes mostram o motivo; histórico mostra "valor a conferir aceito"; a Diretoria Geral vê "Aceito · autor · data". Durante a Estimativa, o progresso mostra "A conferir" com o motivo.
- Testes: novo `scripts/estimate-to-check-test.mjs` (mesma regra na ponte simulada e no Site; D1 Miniflare + rota real + interface: primeira saída com comprovado/a conferir/pendência, evidência sem preço descartada, bloqueio nos três caminhos, aceite com permissões/etapa/versão/autoria, substituição manual, nova busca com resultado a conferir). `price-evidence-test` cobre os três desfechos, a ponte e as instruções.
- **Falha anterior corrigida:** `price-evidence-test` esperava o agente `coordinator`; desde 17/11/2026 a pesquisa usa `pesquisa-web` (AGENTS.md). O teste agora compara com `RESEARCH_AGENT` de `agent-routing.mjs`, sem mudar o roteamento.

Validação: tipos; build; `estimate-to-check`, `price-evidence`, `estimate-item-research`, `estimate-item-fill`, `estimate-lines`, `partial-estimate-exit`, `partial-estimate-ui`, `workflow`, `automatic-estimate`, `selected-inbox-d1`, `estimate-view`, `estimate-trigger`, `budget-flow`, `budget-records`, `estimate-criteria`, `estimate-criteria-ui`, `general-return-ui`, `request-sections`, `master-reanalysis`, `single-request`, `finance-profile`, `request-archive-storage`, `openclaw` + `agent-routing` (17); HTTP na 5185: `estimate-criteria-http`, `single-request-http`, `master-forward-http`, `general-return-deferred-draft-http`. Sem publicação, ponte, WhatsApp, credenciais ou mensagens.

**Para o coordenador na publicação:** (1) publicar **primeiro o Site** — ele aceita os dois formatos; (2) **depois** atualizar no CT 105 a ponte com `integrations/openclaw/price-evidence.mjs`, `client.mjs` e `agent-estimator.mjs` (instruções novas do agente) e reiniciar pelo procedimento seguro do INTEGRACOES.md/PONTE-LINUX.md. Ponte nova com Site antigo teria o resultado a conferir recusado na validação (tarefa iria para nova tentativa). O protocolo anunciado **não muda** (`researchProtocol: criteria-v1`); não há flag nova. Ponte antiga com Site novo continua funcionando (só nunca produz a conferir).

---

# E1 ticket 04 — refazer a busca de um item na revisão — 26/11/2026

Branch **codex/compras**, base **466cf1d** (ticket 03). Sem migração D1: campos novos opcionais no JSON (`EstimateLine.searchRevision`, `EstimateEdit.action`).

- `research_item` em `admin_review` com estimativa por item (`lines`) segue caminho novo `researchEstimateItem` (`lib/integrations.ts`): a solicitação **continua em `admin_review`**; `adminReview`, as outras linhas e o frete ficam intactos; o item recebe nova revisão de critério (`estimateCriteria` + `estimateCriteriaHistory` com autor/data e `previousEstimate`), a linha vira `pending` com `reason:'Nova busca em andamento'` e `searchRevision` = revisão do critério, e entra em `estimateEditHistory` (`action:'research'`, autor, data, linha anterior). Só a tarefa desse item é enfileirada (montagem extraída para `estimateJob`, também usada por `enqueueSearch`). Sem `lines` (pending/estimating/formato antigo) o comportamento anterior continua: volta a `estimating` e apaga estimativa/parecer.
- Elegibilidade (`eligible`): `estimate_search` em `admin_review` só quando a tarefa é da revisão atual (`isCurrentEstimateJob`) **e** a linha do item ainda tem o mesmo `searchRevision`. Busca anterior do item tem outro id (a revisão do critério entra em `estimateSearchId`): na fila é cancelada no `claimJob`; já em execução, o resultado é gravado na tarefa mas ignorado na revisão.
- Projeção (`projectItemResearch`, chamada por `projectAutomaticEstimates` em `tick`/`completeJob`): para cada linha com `searchRevision`, com desfecho final da tarefa atual (mesma regra do ticket 02), troca a linha por `automatic` (autor Sistema) ou `pending` com o motivo, sem `searchRevision`; recompõe com `estimateFromLines`, guarda de versão das tarefas, `estimateEditHistory` com `action:'research_result'` e auditoria.
- Preço manual durante a busca (`estimate_item`): a linha vira `manual` sem `searchRevision`, então o resultado da busca não a substitui e a tarefa pendente é cancelada ao ser pega pela ponte.
- Interface (`app/estimate-review.tsx`, `workflow-panel.tsx`): item com "Busca em andamento" (na lista de pendências e no formulário, avisando que o preço manual prevalece); botão "Refazer busca de …" por item na revisão (critério salvo ou o padrão do pedido); histórico mostra "nova busca solicitada" / "resultado da nova busca" e linhas sem valor. O botão do painel de critérios ("Salvar critérios e refazer este item") usa o mesmo caminho. Envio à DG continua bloqueado enquanto o item não tem valor.
- Teste novo: `scripts/estimate-item-research-test.mjs` (rota real + ponte simulada no D1 Miniflare + interface). AGENTS.md ganhou uma frase na regra "Gatilho e aprovações".

Validação: tipos; build; `estimate-item-research`, `estimate-item-fill`, `estimate-lines`, `partial-estimate-exit`, `partial-estimate-ui`, `workflow`, `automatic-estimate`, `selected-inbox-d1`, `estimate-view`, `estimate-trigger`, `budget-flow`, `budget-records`, `estimate-criteria`, `estimate-criteria-ui`, `general-return-ui`, `request-sections`, `master-reanalysis`, `single-request`, `finance-profile`, `request-archive-storage`, `openclaw` + `agent-routing` (17); HTTP na 5185: `estimate-criteria-http`, `single-request-http`, `master-forward-http`, `general-return-deferred-draft-http`. Falha anterior conhecida inalterada: `price-evidence-test` (espera `coordinator`, recebe `pesquisa-web`). Sem publicação, ponte, WhatsApp, credenciais ou mensagens.

Para o ticket 05: `projectItemResearch` (resultado de busca refeita) e `projectAutomaticEstimates` (primeira saída) usam a mesma regra de desfecho duplicada — ao introduzir `to_check`, alterar as duas (ou extrair uma função comum). Refazer um item `to_check` já funciona (linha vira busca em andamento). `estimatePendingItems` agora devolve `searching`; o bloqueio de envio por `to_check` não aceito deve conviver com esse campo.

---

# E1 ticket 03 — completar só o que falta — 26/11/2026

Branch **codex/compras**, base **8ab0585** (ticket 02). Sem migração D1: o histórico é um campo novo no JSON do registro.

- Ação nova `estimate_item` (`app/workflow.ts`): Master/Diretoria Administrativa, só em `admin_review`, com `entries:[{itemIndex,unitPrice,sourceName,sourceUrl,researchedOn}]` (`estimateItemsSchema` em `app/model.ts`; fonte e link obrigatórios, data não futura). Regra em `fillEstimateItems` (`app/estimate-lines.ts`): só linhas `pending`, `manual` (correção) ou `to_check` (substituição, para o ticket 05) podem receber preço; `automatic`/`accepted` são recusadas com 409. A linha vira `origin:'manual'` com autor e data; a estimativa é recomposta por `estimateFromLines` (total e `references` coerentes; `method`/`recordedAt`/`notes` mantidos). Cada preenchimento entra em `estimateEditHistory` (`itemIndex`, autor, data, linha anterior e nova) e na auditoria com o nome do item.
- Versão e mês aberto: pela rota genérica (`app/api/data/route.ts`), já existente para todas as transições; testado com versão antiga (409), mês fechado e arquivada.
- Contrato antigo: `estimate` (formulário tudo ou nada) continua aceito sem estimativa ou com estimativa antiga sem `lines` (assinaturas digitais, histórico); sobre estimativa por item responde 409.
- Interface (`app/estimate-review.tsx`, usada em `workflow-panel.tsx`): na revisão, formulário só nos itens com pendência ("Informar preço de …"), correção recolhida dos valores manuais, histórico do preenchimento. Fontes mostram a origem de cada valor (Automático, Manual · autor · data etc.), visível também para a Diretoria Geral. O formulário completo some quando a estimativa é por item. Envio à DG continua bloqueado até não restar pendência e fica liberado quando todos os itens têm valor.
- Teste novo: `scripts/estimate-item-fill-test.mjs` (rota real com D1 Miniflare + transição + interface). AGENTS.md ganhou uma frase na regra "Gatilho e aprovações".

Validação: tipos; build; `estimate-item-fill`, `estimate-lines`, `partial-estimate-exit`, `partial-estimate-ui`, `workflow`, `automatic-estimate` (D1), `selected-inbox-d1` (D1), `estimate-view`, `estimate-trigger`, `budget-flow`, `budget-records`, `estimate-criteria`, `estimate-criteria-ui`, `general-return-ui`, `request-sections`, `master-reanalysis`, `single-request`, `finance-profile`, `request-archive-storage`, `openclaw` + `agent-routing` (17); HTTP na 5185: `estimate-criteria-http`, `single-request-http`, `master-forward-http`, `general-return-deferred-draft-http`. Falha anterior conhecida inalterada: `price-evidence-test` (espera `coordinator`, recebe `pesquisa-web`). Sem publicação, ponte, WhatsApp, credenciais ou mensagens.

Para o ticket 04: refazer a busca de um item em `admin_review` ainda é recusado por `eligible` (`lib/integrations.ts`). Ao refazer, o item deve voltar a "em andamento" sem apagar as outras linhas nem o `estimateEditHistory`; se o item já tiver preço manual, decidir se a nova busca o substitui (sugestão: a linha só é trocada quando o resultado novo chegar, e só se ainda for `pending`/`manual` do item refeito). Para o ticket 05: `fillEstimateItems` já aceita `to_check` como substituível; falta a ação de aceitar (origem `accepted`) e o bloqueio de envio com `to_check` não aceito em `estimatePendingItems`.

---

# E1 ticket 02 — saída parcial da Estimativa — 26/11/2026

Branch **codex/compras**, base **0422368** (ticket 01). Sem migração D1.

- Projeção automática (`lib/integrations.ts`): com desfecho final em todos os itens da revisão atual, a solicitação vai a `admin_review` e grava `estimate.lines`. Desfecho final: preço comprovado (`automatic`), análise concluída sem preço (`pending`, com o `analysisReason`) ou tentativas esgotadas (`failed` → `pending`, com o erro). Fila, execução, nova tentativa e resultado antigo sem análise não contam. Revisões e critérios antigos continuam fora pelo ID da tarefa. Assinaturas continuam fora.
- `app/estimate-lines.ts`: `estimateFromLines` mantém `total`, `freight`, `freightKnown` e `references` coerentes (`references` só é preenchido, alinhado aos itens, quando todos têm preço; senão fica vazio); `reduceEstimate` (redução de escopo pela DG, também para registros antigos, com o mesmo cálculo de antes); `estimatePendingItems`/`estimatePendingMessage`.
- Bloqueio no servidor (409) com pendência: `admin_review`, `budget_management` com envio à DG, `approve` e `decide_need`. Interface: botões de envio desabilitados com o aviso; o painel de estimativas lista cada pendência com o motivo. O frete não apurado continua permitido, como antes.
- Textos atualizados: AGENTS.md (gatilho e aprovações), INTEGRACOES.md (saída parcial) e a descrição da pesquisa no painel.
- Teste novo: `scripts/partial-estimate-exit-test.mjs` (D1 local com ponte simulada). `estimate-lines-test` ganhou casos de montagem e redução.

Validação: tipos; build; `estimate-lines`, `partial-estimate-exit`, `workflow`, `partial-estimate-ui`, `automatic-estimate` (D1), `selected-inbox-d1` (D1), `estimate-view`, `estimate-trigger`, `budget-flow`, `budget-records`, `estimate-criteria`, `estimate-criteria-ui`, `general-return-ui`, `request-sections`, `master-reanalysis`, `single-request`, `finance-profile`, `openclaw`, `agent-routing`; HTTP na 5185: `estimate-criteria-http`, `single-request-http`, `master-forward-http`, `general-return-deferred-draft-http`. Sem publicação, ponte, WhatsApp, credenciais ou mensagens.

Para o ticket 03: preencher a linha `pending` do item (origem `manual`, fonte/link, autor, data) e regravar com `estimateFromLines`, que recompõe `references` quando não restar pendência. A estimativa manual tudo ou nada ainda substitui `lines` pelo formato antigo. "Refazer pesquisa" de um item em `admin_review` ainda é recusado pela etapa (ticket 04).

---

# E1 ticket 01 — estimativa por item com origem — 26/11/2026

Branch **codex/compras**, base **20fd4d6**. Só preparação: nenhum comportamento visível muda e não há migração D1 (a estimativa continua no JSON do registro).

- Novo `app/estimate-lines.ts`: linhas `product`/`freight`/`icms` com `value`, `origin` (`automatic`, `to_check`, `accepted`, `manual`, `not_applicable`, `awaiting_accountant`, `pending`), fonte/link, data da consulta, motivo, autor e data. `readEstimate(request)` é a leitura única; `estimateLinesTotal` soma as linhas; `estimateFreight` soma o frete.
- Formato novo: `estimate.lines` (campo opcional em `Estimate`, `app/model.ts`). Sem `lines`, o registro é lido como formato antigo, sem regravação: uma linha de produto por referência (origem `automatic` com autor Sistema, ou `manual` sem autor, que não era registrado), uma linha de frete única da solicitação (`pending` quando "frete não apurado") e nenhuma linha de ICMS. O total exibido continua o gravado em `estimate.total`.
- `app/workflow-panel.tsx` passa a exibir total, frete e fontes por `readEstimate`. A marcação gerada ficou idêntica à da base em 4 formatos antigos × 3 etapas × 4 perfis (comparação pontual, fora do repositório). O formulário manual tudo ou nada, o resumo mensal, a decisão da DG (`budget-workflow`) e a projeção automática ainda gravam e leem o formato antigo.
- Teste novo: `scripts/estimate-lines-test.mjs` (automática, manual com frete, manual sem frete, registro sem `method`/`freightKnown`, escopo reduzido pela DG e formato novo).

Validação: tipos; `workflow-test`; `estimate-lines-test`; `partial-estimate-ui-test`; `automatic-estimate-test` (D1); `selected-inbox-d1-test` (D1); `estimate-view-test`; `estimate-trigger-test`; `budget-flow-test`; `npm run build`; HTTP na 5185: `estimate-criteria-http-test`, `single-request-http-test`, `master-forward-http-test`. Falhas anteriores a este ticket, iguais na base 20fd4d6: `price-evidence-test` espera o agente `coordinator` e recebe `pesquisa-web`; `smoke-test` recusa (409) o fornecedor fictício de telefone fixo já existente no banco local. Sem publicação, ponte, WhatsApp, credenciais ou mensagens.

Para o ticket 02: gravar `estimate.lines` na projeção e manter `estimate.total` (e, enquanto houver consumidores, `references`/`freight`) coerentes, porque resumo mensal, acesso da DG e redução de escopo ainda leem esses campos.

---

# Estado da ativação — 26/11/2026

Publicada no Site existente a versão 2026.11.26.1, SHA `47dae9ddef8b1408ed453cbec4e1474ab0b4522f`, versão Sites 73 e ambiente 9. A consulta de saúde retornou HTTP 401 sem credencial e HTTP 200 com credencial. O runner do CT 105 foi atualizado e o CT 110 confirmou um sinal recente. O gateway e a ponte ficaram ativos e o envio de WhatsApp permaneceu bloqueado. O timer do CT 110 está ativo e habilitado, com execução automática bem-sucedida a cada 30 segundos. Foi enviado um único teste real. A caixa de entrada confirmou o recebimento por IMAP, mas o Gmail exibiu o login victor@colegioestrelas.com como remetente, apesar de o monitor ter enviado com o From proxmox@colegioestrelas.com. A habilitação do alias em Enviar e-mail como no Gmail segue pendente. Nenhuma queda foi simulada.

# Alerta externo da ponte de Compras — 25/11/2026

Branch **codex/compras**, base **ce73c1d**. O Site recebe um sinal assinado da ponte e expõe apenas o horário do último contato por uma consulta com credencial exclusiva. Um timer Linux fora do CT 105 consulta a cada 30 segundos e envia avisos de queda e recuperação por SMTP. O estado por destinatário evita repetir avisos já aceitos pelo SMTP.

Validação local: testes Node de heartbeat, roteamento e ponte, teste D1 da integração, testes Python com SMTP simulado, tipos, build e validação das unidades systemd. Sem migração, dependências novas ou envio real. Erros de acesso ao Site são registrados no monitor.

A ativação depende da publicação do Site, da atualização do runner no CT e da configuração segura de SMTP e dos destinatários no host do monitor. A ordem e as variáveis estão em [PONTE-LINUX.md](PONTE-LINUX.md).

---

# Entrega atual — preparação da ponte Linux no CT 105

Branch **codex/compras**, base **ea6c4d3**. Instruções e verificação em [PONTE-LINUX.md](PONTE-LINUX.md). A unidade da ponte guarda estado em diretório privado e exige ativação explícita. O comando bloqueia envio, autorização de teste e leitura de pastas de mensagens.

No CT 105, a unidade foi instalada, validada pelo systemd e confirmada como inativa, de partida manual e sem arquivo de ativação. O gateway permaneceu saudável. O arquivo de ambiente contém apenas valores não secretos. As novas credenciais foram instaladas e a assinatura HMAC foi verificada a partir do CT com uma operação diagnóstica que não percorre a fila. Os agentes foram confirmados no gateway e o WhatsApp institucional está ligado em `operacional`. Após autorização, a ponte foi iniciada manualmente no CT 105 com os envios bloqueados. O primeiro ciclo autenticado concluiu às 14h52 UTC em 24/11/2026, com zero tarefas processadas.

Sem migração de banco, mudanças em arquivos compartilhados do aplicativo, alterações no manifesto, publicação ou alteração da conta WhatsApp. A unidade e o guia são os novos arquivos. Validar a unidade com `systemd-analyze verify` e executar `node --test scripts/agent-routing-test.mjs scripts/openclaw-test.mjs` com transporte simulado.

---

# Entrega atual — WhatsApp selecionado, propostas e pesquisa-web — 17/11/2026

Branch **codex/compras**, base **e6a05a5**. SHA final informado ao coordenador após commit. Execução autorizada integralmente; nenhuma ação em runtime/produção, segredo, envio, gateway, tarefa agendada ou publicação nesta worktree. Procedimento completo: [WHATSAPP-SELECIONADO.md](WHATSAPP-SELECIONADO.md).

Implementado: hook sem captura e independente; CLI por mensagem/manifesto explícito; protocolo selected-message-v1 exigido antes de D1/R2; runner preserva backlog legado inclusive JSON inválido e mais de50 arquivos. Conteúdo selecionado associa por código/receipt/correlação concordantes ou único envio confirmado anterior ao recebimento e telefone normalizado. Ambiguidade fica para revisão; contato geral nunca vira fornecedor automaticamente.

Extração conservadora e proposta preliminar editável: itens/quantidades/preços, frete/total, pagamento, prazo/validade/moeda apenas quando expressos. Caso “Registro de mictório a10reais cada. Total de40reais para4registros” mapeia item “Registro para mictório”, q4/preço10/total40, com frete ausente. Dias úteis não viram corridos. Confirmar exige Master/ADM, quoteSchema/transition existentes, etapa/aprovação, fornecedor/telefone, versões e mês aberto; pedido/inbox/auditoria ficam numa transação. Retry após resposta perdida é idempotente; revisão preserva id lógico da proposta do mesmo fornecedor e quoteHistory. Falha forçada na inbox comprovou rollback da atualização do pedido.

UI: caixa compacta agrupada, busca/pedido/estado, pendências selecionadas por padrão, histórico legado separado, originais sob demanda, importação manual sem IDs técnicos e editor completo de proposta. Painel técnico e ajuda legada começam recolhidos. Coordenador validou visualmente e confirmou revisão fictícia48 no mesmo fornecedor, com aviso de sucesso e pendências1→0. Fonte da screenshot fica na main em outputs/releases/2026.11.17.1/inbox-qa.jpg.

Anexos individualmente escolhidos: até20 e5MB somados, hash/assinatura/extensão conferidos, base64 somente transitório; originais privados no R2, D1 só metadados/texto, download restrito ADM/Master. Testados5MB aceitos e5MB+1 recusado, transporte assinado acima do limite antigo64k, protocolo inválido antes deR2. Sem OCR automático: texto extraído opcional é indicado junto do original; upload privado existente preservado.

Pesquisa, navegador e estimativas usam **pesquisa-web**, WhatsApp permanece **operacional +559292017107**, default desativada. Sem mudanças em modelos, cofre, flags, configuração do agente ou pausa. Gateway deve permanecer parado; instalar hook offline e CLI oneshot não exige iniciá-lo. O wrapper DPAPI import-selected-windows.ps1 é responsabilidade do coordenador na main e não foi criado nesta branch.

**Validação:** tipos e build Sites passaram. Testes selected-inbox-test (4), openclaw-test e agent-routing-test somam21 casos Node; inbox-proposals-test, selected-inbox-d1-test, inbox-panel-test, integration-test, quotation-contacts-test, workflow-test, automatic-estimate-test, quotation-message-ui-test e redesign-styles-test passaram. selected-inbox-http-test passou somente127.0.0.1:5185 com fixtures e envio false. Sem mensagens ou transporte real. Sem migrações/dependências novas.

Compartilhados alterados: app/api/data/route.ts, app/dashboard.tsx (somente ajuda recolhida), app/integration-model.ts, app/integration-panel.tsx, app/redesign.css, lib/integrations.ts, lib/integration-endpoint.ts. Novas unidades: app/inbox-panel.tsx, app/inbox-proposals.ts, lib/inbox-selected.ts, app/api/inbox-attachment/route.ts, selected-message.mjs e select-message.mjs. Documentos gerais atualizados sem editar AGENTS/team/system-version coordenados na main.

Instalação: app primeiro; backup privado e substituição offline somente handler.js/HOOK.md no hook instalado; CLI a partir de integrations/openclaw completo, sem segredos no Git. Futuro runner exige runner.mjs+selected-message.mjs atualizados e autorização expressa de retomada. Nenhum backlog deve ser rearmado ou consentido em lote.

Servidor local5185 permanece aberto a pedido do coordenador (sessão37266). Banco exclusivo de fixtures preservado: pedido CE-E50C5158 e fornecedor fictício; não rodar outros testes com estado durante QA. Credenciais fictícias são as documentadas em scripts/local-test-session.mjs; nenhum dado real foi acessado.

---

# Entrega atual — envio normal, aviso de reenvio e Lixeiras — 15/11/2026

Branch **codex/compras**, base **cc962ef4a1f152ec19cd465617648b278419b9af**. SHA final comunicado ao coordenador após commit/push. Pedido humano direto: envio para qualquer contato explicitamente escolhido, excluir contato/cotação concluída para novos testes e aviso quando esse pedido já foi enviado ao contato. Implementado com exclusão recuperável e histórico preservado; reenvio exige confirmação e cria nova identidade. Sem envio nativo ou alterações de produção pelo módulo.

Procedimento, configuração `enableSend` booleana, preflight de fila, testes, limites e revisão: [REENVIO-E-LIXEIRA.md](REENVIO-E-LIXEIRA.md). Coordenador deve publicar/atualizar ponte e habilitar as duas chaves para o envio normal autorizado, sem grant temporário, sem rearmar as sete canceladas ou backlog. Usuário fará os próximos envios/exclusões.

Sem migração/dependência. Compartilhados: modelos, agenda, seleção/mensagem, painel integração/dashboard/workflow, rotas data/contacts, integrações, matching de fornecedores e launcher. Novos helpers de histórico/remoção e modal. API `prepare_openclaw` passa `preparationId` e refs `resendOf`; `retry_integration` WhatsApp passa a recusar e orientar a seleção. Dados antigos/recibos continuam consultáveis.

Testes D1/HTTP5185/UI local, tipos/build e revisão independente passaram; quatro achados reproduzidos RED/GREEN corrigidos, sem P1/P2 remanescentes na rechecagem. Lint novo/UI nova limpo; lint compartilhado contém problemas anteriores. Não declarar publicação ou envio normal ativo até confirmação operacional do coordenador.

---
# Entrega atual — envio único de teste e cancelamento auditado — 14/11/2026

Follow-up da entrega 11af4da: se a aprovação ou elegibilidade mudar antes do claim restrito, recusar o envio preservando o teste bloqueado, sem aplicar o cancelamento automático normal da fila. Regressão RED/GREEN com aprovação retirada; integração, tipos e build novamente aprovados; revisão independente sem bloqueantes. UI local também confirmou cancelamento explícito de dois rascunhos fictícios e preservação do terceiro com envio desativado. SHA do follow-up comunicado após commit/push.

Branch **codex/compras**, base **80abea9d6790f8b4814132c4cab0ed5ef8d7e3b5**; SHA final comunicado ao coordenador após commit/push. Implementado grant pareado de tarefa/versão/destino/prazo, no máximo15min e uma tentativa, mantendo ambas as flags globais false. Somente o rascunho autorizado usa o texto curto atual, com anterior preservado em histórico. Cancelamento lógico em lote explícito no painel/API Master/ADM, motivo obrigatório, versões e auditoria atômicas, recusando tarefas com indícios de envio e pedidos arquivados/competências fechadas.

Procedimento completo, configuração temporária privada, proteções e verificações: [TESTE-ENVIO-RESTRITO.md](TESTE-ENVIO-RESTRITO.md). Última autorização direta recebida pelo coordenador: cancelar somente as sete lojas e preservar ambos os testes. Essa orientação substitui o cancelamento anterior de oito. Preservar os dois não autoriza dois envios; a concessão continua exclusiva de uma tarefa/destino confirmado, sem liberação global. Não há IDs/telefones reais ou segredos nesta entrega. Nenhuma operação/envio em produção pelo módulo.

Sem migração ou dependência nova. Compartilhados: app/api/data/route.ts, integration-model.ts e integration-panel.tsx; lib/integrations.ts e integration-endpoint.ts; client.mjs, runner.mjs e start-windows.ps1. Novo helper test-send-grant.mjs deve acompanhar a instalação da ponte. Conta operacional, idempotência, journal e importação de respostas preservados.

Validação: testes D1 isolados de grant/cancelamento, HTTP5185 (inclui permissões e seleção/preparo fictícios), integração, OpenClaw9casos, runner de contatos, seleção/UI de contatos e workflow passaram; tipos e build aprovados. Revisão independente sem bloqueantes. Lint dirigido tem os mesmos oito erros/oito avisos anteriores, sem novos achados; lint geral não está aprovado. Produção/envio/retorno dependem da operação do coordenador após integrar/publicar/atualizar a ponte.

---
# Entrega atual — mensagem curta de cotação — 14/11/2026

O usuário pediu simplificar o texto para saudação, confirmação e quantidade/item, e confirmou que pode incluir o código do pedido. Modelo gerado:

> Olá, {{contato}}. Tudo bem?
> Pode confirmar pra mim:
> 4 un de Registro para mictório.
>
> Ref.: CE-F18F1D55

Texto gerado dinamicamente por pedido, mantendo a personalização contact-v1. Cada item tem linha própria, unidade sem ponto final antes de “de” e ponto após o nome. Especificações e dados de assinatura permanecem quando informados. Retirados apresentação institucional extensa e parágrafos gerais de condições comerciais do primeiro contato; os dados originais e regras de cotação não mudam.

Arquivos: app/model.ts; expectativas atualizadas em scripts/quotation-suppliers-test.mjs e quotation-contact-selection-test.mjs. Validação: três suítes dirigidas, tipos, build e revisão independente aprovados. Somente dados fictícios e transporte simulado; sem mensagens reais, migração, dependências ou mudança de cliente/ponte. Branch codex/compras, base84f2ec5; SHA final informado ao coordenador após commit/push.

Coordenador revisa/integra/publica. O novo texto vale para modelos gerados e novas tarefas; tarefas já preparadas preservam a mensagem armazenada/idempotência. Não reescrever ou liberar as sete tarefas reais nesta entrega. Ambas as chaves de envio continuam desativadas, sem restart necessário. Conferir somente o modelo na UI, sem clicar Preparar no pedido real.

---

# Histórico — todos os contatos e seleção manual — 14/11/2026

Pedido direto do usuário: na janela Preparar mensagem de cotação, acessar todos os contatos e escolher manualmente; sistema deixa relevantes pré-selecionados. Esta orientação posterior substitui a restrição anterior da janela a fornecedores classificados compatíveis. Implementação na branch **codex/compras**, base b6c730b54f0e61ea825067e8031f99f6396e2e30 (main publicada c4584d5 incorporada). SHA final comunicado ao coordenador após commit/push.

- Lista inclui fornecedores, contatos gerais/sem classificação e última prévia WhatsApp concluída; dedupe por telefone, busca, filtros Todos/Sugeridos/Selecionados e páginas de 25. Fornecedores compatíveis são pré-selecionados até 100; demais disponíveis para escolha manual. Limpar/buscar/paginar não reverte escolhas. Telefones inválidos/própria escola/fora do transporte ficam indisponíveis com motivo.
- Nova API de seleção usa referências verificadas e versões/telefone; contatos da prévia só são salvos se escolhidos ao preparar, mantendo sem classificação. Nenhuma promoção automática ou alteração de categorias/abrangências. Modelo genérico permanece preservado.
- Nova fila manual é explícita e auditada, mantém bloqueios de aprovação/etapa/arquivamento/competência/telefone/duas chaves, dedupe e idempotência; tarefas antigas permanecem intactas. Caminhos legados continuam estritos. Resposta de contato geral tem vínculo próprio, sem fornecedor/proposta inventados.

**Verificação:** 39/39 testes da rodada de regressão passaram, incluindo seleção/agenda/parser/sync/fornecedores/integração/ponte/perfis/workflow; HTTP local 5185 passou com referências forjadas, permissões, prévia, preparação manual e repetição, importação somente dos escolhidos e tarefas anteriores inalteradas. Tipos, lint dirigido e build aprovados. Revisão independente encerrou P2 de normalização legada; testes RED/GREEN cobrem esse caso, repetição da seleção da prévia e fechamento da competência entre preparação e claim/retry.

**UI local:** dados exclusivamente fictícios, 56 contatos em três páginas, oito sugeridos inicialmente selecionados, escolha manual de contato sem classificação e fornecedor fora do segmento/abrangência, limpeza e preservação entre buscas/páginas/filtros. Preparação local de dois contatos devolveu sucesso com envio bloqueado. Celular com 390 × 844, diálogo de 373 px e área rolável de 373 px, sem excesso horizontal. Evidências privadas ignoradas: outputs/cotacao-todos-contatos-desktop.jpg e outputs/cotacao-todos-contatos-mobile.jpg. Nada foi preparado/importado/sincronizado/enviado em produção nesta etapa.

**Compartilhados:** app/dashboard.tsx, quotation-message-form.tsx, integration-model.ts, integration-panel.tsx, api/contacts/route.ts e api/data/route.ts; lib/integrations.ts e contact-agenda.ts. Novos app/quotation-contact-model.ts, quotation-contact-selection.ts, quotation-contacts.css; lib/quotation-contacts.ts; scripts quotation-contacts-test/quotation-contacts-http-test/quotation-contact-selection-test; entrada quotation-message-ui-test.mjs delega ao teste atual, pois a expectativa anterior de ausência de pré-seleção foi substituída pelo pedido do usuário. AGENTS/INTEGRACOES/spec/plano atualizados. Sem dependências ou migração.

**Integração:** coordenador deve revisar/integrar/publicar no Site existente. Cliente da ponte não muda: tarefas continuam whatsapp_quote/contact-v1. Não exige restart/pareamento/liberação de envio. Confirmar ambas as chaves desativadas e as mesmas sete tarefas reais blocked/attempts0 após publicação. Não usar o pedido real para preparar mensagens na validação. Esta worktree não alterou main, hospedagem, instalação ou dados reais.

---

# Histórico — agenda de contatos — 14/11/2026

Usuário aprovou implementar sincronização dos contatos conhecidos do WhatsApp e importação CSV/VCF para completar a agenda. Implementado na branch **codex/compras**, worktree Compras/porta **5185**. Base do trabalho: 0a6055979283d4973e9775eb0a037ffdbdb92e12; SHA final da entrega comunicado diretamente ao coordenador após commit. **Não publicado/instalado em produção por este chat.**

- Cotação → Agenda de contatos: fornecedores existentes e novos contatos gerais, busca por nome/empresa/telefone/categoria, filtros, páginas, cadastro/edição e classificação individual/em lote. Somente Master/ADM.
- CSV UTF-8/VCF 3/4: leitura no navegador, prévia, erros por linha/campo, limites de 5 MB / 5.000 números, lotes de 50, progresso e repetição segura. Importação não sobrescreve cadastros. Telefones não recebem nono dígito por inferência.
- WhatsApp: solicitação explícita, prévia e importação selecionada de conversas conhecidas operacional. Adaptador SQL readonly nas duas fontes nativas verificadas no OpenClaw 2026.10.10; extrai só identidade/nome/telefone, sem mensagens/anexos/transcrições/tokens. Cobertura limitada e avisos parciais visíveis. Conferir INTEGRACOES.md.
- Novos contatos entram sem classificação; só fornecedores com segmento e abrangência confirmados participam da seleção compatível atual. Material de manutenção continua buscando lojas de materiais/homecenter/utilidades; serviço procura prestador. Janela de cotação oferece selecionar todos os compatíveis (até 100 por lote) e limpar. Marcar/importar/classificar não prepara mensagens.
- API administrativa e protocolo contacts-v1 separados da fila comercial, HMAC, lease/páginas idempotentes, limites, versões e auditoria. Não exportar lease no snapshot. Deduplicação também nos caminhos legados de fornecedor e descoberta. Telefone alterado não redireciona tarefa antiga; running/uncertain impedem alteração. Sem dependências ou migrações novas.

## Validação

36/36 testes da rodada de regressão aprovados: contact-import, contact-sync (16 casos), contact-agenda, contact-agenda-ui, contact-runner, supplier-import, integration, openclaw, process-navigation, quotation-suppliers, workflow, finance-profile e maintenance-suppliers. HTTP  local 5185 aprovado: autenticação, perfis proibidos, origem/JSON/lotes, classificação, versão, duplicado por API legada, HMAC, sincronização fake/prévia/importação e ausência de novas tarefas/envios. Tipos, lint dos novos TS/TSX e build aprovados. Revisão independente encontrou2 achados P2 de validação (parser/nomes), ambos corrigidos e revalidados.

Navegador local: busca, prévia/status de cobertura parcial, cadastro e classificação de contato fictício conferidos; desktop e390 × 844 sem rolagem horizontal. Corrigidos conflito da classe supplier e contraste do tema escuro com tokens existentes. Evidências privadas fora do Git: outputs/agenda-desktop.jpg e outputs/agenda-mobile.jpg. **Limitação visual:** upload pelo seletor da extensão Chrome não concluído, pois Allow access to file URLs está desativado; parsers CSV/VCF, lotes/erros e escrita foram testados automaticamente e via HTTP. Não afirmar upload visual aprovado.

Nenhuma produção acessada/modificada para este recurso, nenhum contato real importado, ponte de produção iniciada/reiniciada ou mensagem enviada. As sete cotações reais e as duas chaves de envio não foram alteradas. FixtureHTTP confirmou envio local desativado e nenhuma tarefa comercial criada pelas ações da agenda. Dados do teste anterior CE-F18F1D55 permanecem históricos abaixo.

## Arquivos e integração

Novos: app/contact-model.ts, contact-import.ts, contact-agenda.tsx, contact-agenda-operations.tsx, contact-agenda.css; app/api/contacts/route.ts; lib/contact-agenda.ts, contact-sync.ts, contact-validation.ts; integrations/openclaw/contact-phone.mjs, contact-sync.mjs; seis scripts contact-* de teste e plano/spec. Compartilhados: app/dashboard.tsx, process-navigation.ts, quotation-message-form.tsx, api/data/route.ts; lib/integrations.ts, integration-endpoint.ts, supplier-import.ts; integrations/openclaw/client.mjs, runner.mjs; scripts/process-navigation-test.mjs; AGENTS.md e INTEGRACOES.md. Preservar trabalho simultâneo dos outros módulos ao integrar.

Coordenador deve revisar/integrar/publicar servidor no Site existente e atualizar módulos da ponte instalada; reiniciar a tarefa existente mantendo flags desativadas, journals/cofre, operacional e número exato +559292017107. Verificar agenda com Master/ADM, CSV/VCF e primeiro sync explícito; sem fonte/ponte atualizada mostrar pendência real. Não liberar sete cotações, reenviar teste anterior, confirmar equivalência ou selecionar compra. A ativação da sincronização não exige ativar envio. Sem main merge/push/publicação por este chat.

---

# Histórico — teste no pedido CE-F18F1D55 — 14/11/2026

## Autorização e resultado

O usuário escolheu a solicitação existente **CE-F18F1D55 — Material hidráulico para reposição** e esclareceu: registrar normalmente nesse pedido, usando apenas seu próprio número como lojista. Essa orientação posterior autoriza o registro no pedido escolhido e substitui, para esta nova etapa, o uso exclusivo do protocolo fictício anterior. As sete cotações destinadas a lojas reais devem continuar bloqueadas.

- Conferido o pedido: 4 registros para mictório, em Cotação local, aprovação da necessidade preservada e nenhuma proposta antes do teste.
- Realizado um único envio isolado pelo CLI oficial OpenClaw, conta `operacional`, para o contato confirmado do coordenador. Identificador do envio: `3EB0E4B6674700FC518642`. Nenhuma chave de envio foi alterada, nenhuma das sete tarefas foi liberada e nenhum serviço foi iniciado/reiniciado. O envio isolado não usou o despacho da fila bloqueada.
- Resposta `CE-F18F1D55 — TESTE LOJISTA` recebida em 14/11/2026 às **11:37:54 de Manaus**, identificador nativo `3EB09AA5FC65E6E5277189`; arquivo privado processado como `.json.done` pela ponte existente.
- Vínculo automático confirmado no painel: **Pedido CE-F18F1D55** e **Fornecedor TESTE — Loja do Coordenador — NÃO COMPRAR**, pelo protocolo no texto e telefone cadastrado. Não foi necessário cadastrar outro contato ou alterar a categoria do fornecedor.
- Proposta registrada no próprio **CE-F18F1D55**: 4 × R$ 50,00 = R$ 200,00; frete R$ 20,00; total **R$ 220,00**; outras despesas zero, conferidas pela composição do total; Pix à vista; entrega literal de **5 dias úteis**, preservada nas condições; validade de sete dias desde o recebimento, até 21/11/2026.
- A resposta informa marca/modelo e estoque fictícios e diz expressamente **compatibilidade não confirmada**. Aplicada a regra normal do cadastro: equivalência técnica não confirmada e proposta pendente para comparação/seleção. Garantia, nota fiscal e regularidade não foram presumidas. Não foi selecionada proposta para execução nem registrado pedido de compra ou pagamento.
- Nova mensagem marcada como **Conferida**, com autoria Master, valores, referência à proposta no pedido, identificadores nativos e pendência técnica registrada na nota. As outras mensagens recebidas não foram conferidas por esta operação.
- Inspeção visual final: as sete tarefas de lojas reais permanecem com **Envio desativado** e o servidor continua indicando envio desativado. Aprovação, itens, solicitação, competência e históricos anteriores foram preservados; não houve arquivamento/reanálise do pedido.
- Após o usuário avisar que respondeu, uma leitura final da inbox localizou a mesma mensagem de 11:37:54, sem resposta posterior desse contato com o protocolo naquele momento.

Evidências privadas fora do Git: `outputs/whatsapp-import/ce-f18f1d55-cotacao-registrada.jpg` e `outputs/whatsapp-import/ce-f18f1d55-conferencia-concluida.jpg`. Telefone pessoal, conteúdo privado da inbox e credenciais não foram copiados para o repositório. As restrições do sandbox exigiram execução autorizada do CLI e leitura da mensagem de teste fora do sandbox; nenhum bloqueio de aprovação foi contornado.

Entrega somente documental: `docs/modulos/compras/ENTREGA.md`, branch `codex/compras`, base `ade6c163bca72638486680f6fdc1e5ff3874d705`. SHA final informado ao coordenador. Sem mudanças de código, migrações, dependências ou publicação necessária; validação operacional pela UI e recibos nativos. Preservar a proposta de teste registrada no pedido a pedido do usuário; não repetir envio, liberar as sete tarefas ou confirmar equivalência sem informação técnica.

---

# Histórico — teste de conferência e registro da cotação em pedido fictício — 14/11/2026

## Escopo autorizado e resultado

Após validar a importação, o usuário autorizou testar a conferência da resposta e o registro da cotação, usando somente seu contato e mantendo as sete cotações reais bloqueadas. Executado pelo painel autenticado como Master, sem mudança de funcionalidades, permissões, configuração de envio, serviços ou publicação.

- Criada a solicitação **exclusivamente fictícia CE-A53B0E94**, título `TESTE WA — conferência e cotação — 14/11/2026`, com 4 registros para mictório fictícios, marca Teste T1, e categoria exclusiva `TESTE COTAÇÃO COORDENADOR`.
- Criado somente o fornecedor `TESTE — Loja do Coordenador — NÃO COMPRAR`, nessa categoria exclusiva e com o telefone previamente confirmado pelo próprio usuário. O telefone pessoal não é versionado nesta entrega.
- Preparação administrativa pelo fluxo disponível: formulário, referência manual explicitamente fictícia, conferência administrativa e decisão de necessidade de teste pelo Master. A abertura da pesquisa necessária para disponibilizar o registro manual gerou uma pesquisa do item fictício; houve retorno para revisão, sem substituir a estimativa manual já salva. Não foi preparada mensagem de cotação nem acionado envio pelo WhatsApp nesta etapa.
- Conferidos os dados da resposta `TESTE-WA-20261114-IMPORTACAO`: 4 × R$ 50,00 = R$ 200,00; frete R$ 20,00; total **R$ 220,00**; 4 unidades disponíveis; Pix à vista; prazo literal **5 dias úteis**; validade de 7 dias desde 14/11, registrada até 21/11/2026.
- Proposta salva no pedido fictício, exclusivamente para o fornecedor de teste. O comparativo exibiu BRL 220,00, cobertura de 4 unidades a BRL 50,00, subtotal BRL 200,00 e frete BRL 20,00. Nenhuma proposta registrada no pedido real CE-F18F1D55.
- A resposta importada foi marcada como **Conferida** com autoria Master e nota de conferência referenciando o protocolo fictício, o fornecedor e os valores. Como chegou antes dos cadastros, os IDs de vínculo automático permanecem não identificados; a referência manual ficou documentada na nota e no campo Documento / anexo / referência da proposta. Não foi alterada essa lógica do sistema.
- Conferência visual final: as mesmas sete tarefas de CE-F18F1D55 permanecem com **Envio desativado**, e o painel informa envio do servidor desativado. Nenhuma liberação, cancelamento, reenvio ou nova tarefa de WhatsApp foi acionada.

## Limites e estado preservado

O campo numérico de entrega aceita somente um número de dias, sem unidade útil/corrida. Foi registrado 5, preservando expressamente **5 DIAS ÚTEIS, sem conversão para dias corridos** nas condições e ressalvas. Não foram inventadas garantia, nota fiscal, regularidade ou disponibilidade imediata; campos sem informação permaneceram não informados. Outras despesas de zero foram conferidas pela igualdade do total informado com itens mais frete.

Não foi acionado **Selecionar para execução**, nem registrado pedido de compra, execução, nota, pagamento ou recebimento. A quantidade mínima configurada de três propostas não foi alterada. A solicitação e o fornecedor fictícios permanecem identificados para consulta do teste; não foram arquivados/excluídos. A categoria exclusiva evita compatibilidade desse contato com materiais dos pedidos reais.

Evidências privadas, fora do Git: `outputs/whatsapp-import/cotacao-teste-registrada.png` (proposta e cobertura) e `outputs/whatsapp-import/conferencia-teste-concluida.png` (nota de conferência e sete bloqueios). A verificação desta etapa foi operacional pela UI; não houve alteração de código que exigisse repetir build ou testes automatizados.

- Branch: `codex/compras`; base desta etapa: `1a6ca82a09c75e5edeeb2552e84f17f876f6ab40`.
- Arquivo versionado nesta etapa: somente este registro. SHA final informado na resposta/aviso ao coordenador.
- Sem migrações, dependências, contratos compartilhados novos ou publicação necessária. Coordenador deve integrar apenas a documentação e preservar os dados fictícios para conferência, sem repetir teste ou habilitar envio.

---

# Histórico — importação de respostas WhatsApp — 14/11/2026

## Falha, causa e correção aplicada

O teste autorizado chegou ao WhatsApp operacional e recebeu resposta, mas não gerou arquivo na inbox nem registro no CEEA Manager. O hook `estrelas-compras` estava instalado e habilitado. O plugin WhatsApp instalado exige também `channels.whatsapp.accounts.operacional.pluginHooks.messageReceived=true`; a opção estava ausente e seu padrão é `false`.

Diagnóstico confirmado no código instalado (`shouldEmitWhatsAppMessageReceivedHooks`/`emitWhatsAppMessageReceivedHooksIfEnabled`) e na configuração privada. O dispatch do canal suprime a emissão genérica duplicada, portanto a habilitação do hook por si só não produz os eventos.

Aplicada pelo CLI oficial **somente** a opção da conta operacional. O gateway registrou `config hot reload applied (channels.whatsapp.accounts.operacional.pluginHooks)` às 10:19:51 de 14/11/2026 em Manaus. Não houve reinício do gateway, início/reinício da ponte, publicação, alteração das chaves de envio, políticas do canal, modelos, credenciais ou contas. O número escolar permanece +55 92 9201-7107. A opção global e a da conta pessoal permanecem ausentes; a conta pessoal não foi usada como origem de envio.

**Não foi necessário alterar código da aplicação/hook/runner.** Esta entrega versiona a configuração obrigatória e o procedimento de validação, sem guardar configuração privada, telefone pessoal, credenciais ou conteúdo da resposta no Git.

- Branch: `codex/compras`; base: `c6331f8e80aadc687c39d4e7fcfbde504e812b62`.
- SHA desta entrega: informado na resposta e ao coordenador; este arquivo integra o próprio commit.
- Arquivos: `INTEGRACOES.md`, este registro e `docs/superpowers/plans/2026-11-14-importacao-whatsapp.md`.
- Sem migração, dependência, API/contrato, mudança de permissões ou build/publicação do Site.

## Evidências e validação

- Antes: evento de entrada confirmado nos logs do canal e resposta visível no WhatsApp; pasta de entrada da ponte vazia; `messageReceived` ausente.
- Depois: novo teste isolado, autorizado pelo usuário, com marcador `TESTE-WA-20261114-IMPORTACAO`; envio pela conta operacional e retorno fictício do contato confirmado.
- A resposta entrou no hook com identificador nativo, conta operacional e destino escolar correto. O arquivo privado passou a `.json.done`: a ponte existente recebeu confirmação de sucesso do endpoint do CEEA Manager. Recebimento em 14/11/2026 às 10:21:06 (Manaus).
- `node --test scripts/openclaw-test.mjs scripts/agent-routing-test.mjs`: **PASS, 17 testes**, incluindo conta/número, rejeição de grupos/datas inválidas, journal idempotente e ausência de chamada de envio quando desativado.
- `node scripts/integration-test.mjs`: **PASS**, D1 temporário isolado; recebimento idempotente, nenhuma proposta automática, ambas as chaves de envio e resultados incertos preservados.
- Inspeção após o teste: captura operacional `true`; opções global/pessoal ausentes; launcher da ponte continua com `ESTRELAS_ENABLE_SEND=false`; tarefa já existente continua em execução.
- Conferência independente pelo coordenador no banco de produção: mensagem de teste em `review` (**Conferir**), conta operacional, sem `requestId`/`supplierId`; sete cotações bloqueadas, zero tentativas e nenhuma confirmação de envio. `WHATSAPP_SEND_ENABLED=false` confirmado em produção. Essa leitura complementa o `.done`; não houve login nem inspeção visual do painel nesta etapa.
- Conferência visual adicional após o usuário entrar como Master: **Cotação → Agente WhatsApp** mostra as sete cotações com **Envio desativado**, envio do servidor desativado e a resposta de teste em **Conferência pendente**. Ao expandir o registro, o texto fictício está completo, pedido/fornecedor não identificados e nenhum resultado de conferência preenchido. Nenhuma proposta foi registrada e **Marcar como conferida** não foi acionado. Captura privada em `outputs/whatsapp-import/painel-validado.png`, fora do Git.

O teste não contém protocolo de solicitação real nem cria cadastro de loja fictícia. A mensagem deve ficar em **Mensagens recebidas para conferência**, sem vínculo automático ou proposta. Não associar os valores fictícios ao pedido real. Não foi acionado preparo, liberação, cancelamento, seleção ou reenvio das sete cotações reais.

## Orientação ao coordenador

### Conferência concluída pelo coordenador — 14/11/2026

Consulta exclusivamente de leitura ao D1 e às variáveis de execução pelo conector Sites, sem operar a interface autenticada ou a ponte:

- O registro com marcador `TESTE-WA-20261114-IMPORTACAO` existe em `integration_inbox`, estado `review` (para conferência), conta `operacional`, destinado ao número escolar exato. Recebido às **10:21:06** e registrado às **10:21:11**, em Manaus. `requestId` e `supplierId` ausentes: sem vínculo com solicitação ou fornecedor.
- As sete tarefas de cotação verificadas estão em `blocked` (Envio desativado), todas com `attempts=0`, sem `providerMessageId` e sem `sentAt`.
- A variável de produção `WHATSAPP_SEND_ENABLED` permanece `false`, revisão de ambiente 1. O launcher versionado mantém `ESTRELAS_ENABLE_SEND=false`.
- Nenhum novo envio/teste, liberação, cancelamento, reprocessamento, vínculo ou alteração de produção foi feito nesta conferência. Gateway e ponte não foram iniciados/reiniciados. Não houve publicação, migração ou incremento da versão da aplicação.

A pendência de confirmação de existência e estado foi encerrada por leitura do banco pelo coordenador. A inspeção visual adicional posterior, feita no chat de Compras após o login do usuário, está registrada nas evidências acima. A mensagem fictícia permanece para análise humana e não deve virar proposta ou vínculo real. Revisão documental independente aprovada; escopo integrado somente no Git.

Revisar/integrar a documentação desta branch. A configuração local já foi corrigida e validada pela importação e leitura independente de produção; **não repetir o envio**, não reinstalar/reiniciar a ponte e não publicar apenas para aplicar esta opção. Preservar as sete tarefas com envio desativado. Em outra instalação, aplicar a opção somente na conta operacional, conforme `INTEGRACOES.md`, mantendo as duas chaves de envio em `false`. Eventos anteriores não são retroimportados automaticamente.

---

# Histórico — distinguir material de manutenção de serviço — 13/11/2026

## Problema e resultado

O usuário mostrou que a compra de **registro para mictório**, com categoria ampla Manutenção, listava empresas de manutenção predial em vez de lojas de materiais de construção, hidráulica, homecenter e utilidades. A causa era a correspondência literal da categoria tanto no catálogo quanto na descoberta/fila.

A compatibilidade agora deriva um segmento de fornecimento sem regravar o pedido. Categorias explícitas de material ou serviço prevalecem. Somente na família ampla Manutenção, descrições objetivas de produto (como registro/torneira) e de serviço (instalação/conserto/mão de obra) ajudam a distinguir o que será cotado. Material procura varejo de construção, hidráulica, ferragens, homecenter e utilidades; prestador cadastrado apenas como Manutenção não é vendedor de materiais por padrão. Empresa com categorias explícitas de materiais e serviços pode atender aos dois. Prestador hidráulico com indicação de serviço continua disponível para instalação hidráulica.

A mesma regra alimenta checkboxes, preparação singular/múltipla, descoberta interna/web, registro de fontes conferidas e elegibilidade antes da retirada da tarefa. Cadastro de prestador não suprime pesquisa de lojas; buscas incluem descrição do material e termos de venda/varejo. Tarefas `queued` antigas que não correspondam ao segmento atual são canceladas com auditoria no polling; nenhum registro é apagado e não há reenvio de mensagens concluídas/incertas.

- Branch: `codex/compras`; worktree exclusiva `C:\Users\aegis\Documents\ChatGPT\Compras\escola-compras\.worktrees\compras`; porta `5185`.
- Base: `56860b1db3abda221682321350a23a2efe67ebb3` (seleção múltipla/modelo genérico, entregue anteriormente).
- SHA final desta correção: informado na resposta e no aviso ao coordenador; conferir com `git log -1 --format=%H`. Este arquivo integra o próprio commit.

## Arquivos compartilhados e contratos

- `app/supplier-discovery.ts`: regras de segmentos relacionados de manutenção; novas funções `supplierCategoryForItem`, `requestSupplierCategories`, `supplierSearchTerms`; sugestões de categorias específicas; compatibilidade por item. `requestCategories` continua disponível com o comportamento original. Correspondência das demais categorias permanece normalizada e exata.
- `lib/integrations.ts`: descoberta, elegibilidade, consulta contextual e rechecagem interna usam o mesmo segmento; contatos incompatíveis não são preparados/retirados nem pelo contrato singular anterior.
- `app/supplier-discovery-panel.tsx`: mostra o segmento procurado, busca manual no Maps contextual e confirmação explícita do segmento ao cadastrar fonte; abre conferência de categorias quando a intenção está ambígua.
- `app/quotation-message-form.tsx`: explica material/serviço, varejo compatível e ambiguidade na seleção.
- Novos `scripts/maintenance-suppliers-test.mjs` e `scripts/maintenance-suppliers-http-test.mjs`.
- `scripts/quotation-suppliers-test.mjs`, `scripts/quotation-message-ui-test.mjs`: fixtures agora representam lojas para material, incluindo um prestador que não deve aparecer.
- `AGENTS.md`, `FORMULARIOS-E-CONTROLES.md`, `INTEGRACOES.md` e este registro: orientação vigente e entrega.

Não há migração, nova dependência, variável ou mudança de autenticação/modelos/credenciais/conta/número/DB/R2/domínio. Não há mudança de rota ou formato de `IntegrationJob`; o significado de `category` em descoberta passa a ser o segmento de fornecimento derivado, usado consistentemente pela API/painel. O cadastro conferido de nova fonte utiliza esse segmento, preservando a categoria original do item. Contrato relevante para o coordenador: a função compartilhada `matchingSuppliers` reconhece os segmentos relacionados de materiais de manutenção e serviços, enquanto outras categorias mantêm a comparação anterior. Conciliar eventuais consumidores dos outros módulos antes de integrar.

## Testes executados e resultados reais

Todos os comandos usaram workdir explícito nesta worktree, sem pesquisa ou envio real.

- `node scripts/maintenance-suppliers-test.mjs`: primeiro **falhou como esperado**, retornando o prestador e omitindo lojas; após a correção, **PASS**. Abrange lojas de construção/homecenter/utilidades/hidráulica, fornecedor misto, categorias explícitas prioritárias, serviço hidráulico especializado, categoria ausente/ambígua, pedido intacto, busca de lojas apesar de prestador no cadastro, tarefas genéricas/incompatíveis antigas e cadastro nacional de fonte fictícia no segmento material.
- `node scripts/maintenance-suppliers-http-test.mjs`: **PASS em 127.0.0.1:5185**. API autenticada local aceitou três lojas para registro/material, recusou prestador no contrato singular e múltiplo, aceitou prestador para instalação e recusou loja nesse serviço. Categoria original Manutenção preservada; tarefas bloqueadas por envio desativado. Pedidos fictícios arquivados ao final, sem excluir registros.
- `node scripts/quotation-suppliers-http-test.mjs`: **PASS** na mesma porta local, mantendo aprovação, permissões, versão, arquivo, idempotência e seleção múltipla.
- **PASS** em `supplier-discovery-test.mjs`, `quotation-suppliers-test.mjs`, `quotation-message-ui-test.mjs`, `integration-test.mjs`, `request-sections-test.mjs`, `finance-profile-test.mjs` e `quote-comparison-test.mjs` (9 testes).
- `node --test scripts/openclaw-test.mjs scripts/agent-routing-test.mjs`: **PASS, 17 testes**, com transporte simulado.
- `node node_modules/typescript/bin/tsc --noEmit --incremental false`, `npm.cmd run build` e `git diff --check`: **PASS**.
- Revisão independente encontrou três casos de precedência/fornecedor misto/hidráulica; foram reproduzidos em regressões com falha, corrigidos e retestados. Rechecagem final: **aprovada, sem regressões diretamente relacionadas**.
- Navegador em 127.0.0.1:5185, fixture React com dados fictícios: a cotação de Registro para mictório apresentou as duas lojas compatíveis de construção/homecenter, omitindo o prestador presente na fixture e preservando um único modelo genérico. Captura em `outputs/quotation-message-ui/materiais-sem-prestadores.png`, fora do Git.

## Limitações, configuração e próximos passos

As regras são determinísticas e limitadas aos segmentos de manutenção descritos; não constituem classificação universal por IA nem comprovam estoque, equivalência técnica ou atendimento integral. Sem categoria ou com intenção não identificável, é necessária conferência administrativa. Nenhum cadastro ou pedido real foi reclassificado, e nenhuma tarefa de produção foi alterada neste chat. O polling em produção aplicará a elegibilidade atual após a publicação; fontes antigas permanecem consultáveis, mas não podem cadastrar fornecedor se já não corresponderem ao segmento atual.

Sem configuração/migração a aplicar. Não iniciar pesquisas reais, reativar conta default, alterar modelos/chaves de envio ou reiniciar a ponte para testar. O coordinator continua responsável pelas pesquisas; operacional pelo WhatsApp, número exato +55 92 9201-7107. A alteração não habilita envio.

O coordenador deve revisar o diff/contratos, integrar e publicar pelo Sites existente. Verificar localmente com envio desativado: item categoria Manutenção/descrição Registro para mictório → lojas de materiais; Serviço de instalação → prestadores; categoria explícita → prioridade da classificação; conferir ausência de alteração automática dos itens originais. Rodar os dois novos testes e os de fornecedores/seleção. Mensagens reais não são necessárias para essa validação.

---

# Histórico — fornecedores por checkbox e modelo genérico — 13/11/2026

Commit anterior: `56860b1db3abda221682321350a23a2efe67ebb3`. Para a entrega atual, prevalece a seção acima.

## Pedido e comportamento resultante

O usuário solicitou que **Fornecedor**, na janela **Preparar mensagem de cotação**, liste todos os fornecedores compatíveis com o material em checkboxes. Esclareceu que a mensagem preparada deve ser um único modelo genérico, personalizado pelo OpenClaw ao despachar para cada contato.

O seletor único foi substituído por `QuotationMessageForm`: todos os fornecedores cadastrados com categoria compatível aparecem, ordenados por nome, inicialmente desmarcados, com telefone, abrangência e itens relacionados. A correspondência reaproveita `matchingSuppliers` (categoria exata após normalizar caixa, acentos e espaços; várias categorias separadas por vírgula/ponto e vírgula). Em `quoting`, somente locais; em `national`, locais e nacionais, preservando a elegibilidade anterior. Itens sem categoria não recebem classificação inferida; fontes externas exigem conferência/cadastro. Compatibilidade por categoria não garante estoque/equivalência ou atendimento integral.

Há um único modelo genérico da solicitação aprovada, com `{{contato}}`. No despacho, a ponte substitui o primeiro marcador pelo contato/nome cadastrado que foi registrado na tarefa. É personalização determinística do cumprimento, sem reescrita livre por IA ou mudança de modelo/credencial. O conteúdo dos itens, quantidades, prazo e condições permanece literal. O pedido e seus históricos não são regravados por essa preparação.

**Mudança de comportamento importante:** o botão **Preparar cotações no OpenClaw** passa a preparar tarefas na fila existente para os contatos explicitamente marcados (até 100 por vez). Selecionar checkboxes ou copiar o modelo não prepara nem envia. Com ambas as chaves já habilitadas, a ponte pode processar a fila; com envio desativado, as tarefas ficam bloqueadas. Não foi habilitada nenhuma chave nesta entrega. A confirmação visual informa preparação, não envio. Repetir a preparação mantém a idempotência existente por pedido/telefone.

- Branch: `codex/compras`; worktree `C:\Users\aegis\Documents\ChatGPT\Compras\escola-compras\.worktrees\compras`; porta `5185`.
- Base: `1077b8b5390074d6be25852d1ba0375505ecf521` (Cotação colapsável e ícones).
- SHA final: informado na resposta e no aviso ao coordenador; este arquivo integra o próprio commit. Conferir com `git log -1 --format=%H`.

## Arquivos compartilhados, contratos e implantação

- Novo `app/quotation-message-form.tsx`; `app/dashboard.tsx` passa fornecedores, estado de gravação, erro e callback de preparação ao componente e remove o formulário antigo de destinatário único.
- `app/supplier-discovery.ts`: função aditiva `compatibleQuotationSuppliers`, usada tanto na apresentação quanto na validação do lote.
- `app/api/data/route.ts`: `prepare_openclaw` aceita `supplierIds` (1–100 UUIDs únicos); mantém o contrato legado `supplierId`. Master/ADM, aprovação, etapa, versão, arquivamento e fechamento mensal continuam protegidos pelos controles existentes.
- `lib/integrations.ts`: valida toda a seleção e os telefones antes de iniciar a preparação, reaproveita a fila/idempotência e registra o modelo genérico e o contato em tarefas novas. Falha operacional no meio da gravação pode deixar tarefas já preparadas; a repetição usa a idempotência existente e não reenfileira envios incertos.
- `app/integration-model.ts`: novo campo opcional `quotationTemplate: {version: 'contact-v1', text: string, contact: string}` em `IntegrationJob`.
- `app/model.ts`: exportação aditiva `quotationMessageTemplate`; `quotationMessage(request, supplier)` mantém assinatura e texto personalizado anterior.
- Novo `integrations/openclaw/quotation-template.mjs`; `integrations/openclaw/client.mjs` personaliza no despacho. Mensagens antigas sem template mantêm `message`. Tarefas novas também mantêm `message` já endereçado para compatibilidade com pontes anteriores, sem marcador no cumprimento.
- `app/redesign.css`: regras específicas da lista de fornecedores e dimensões dos checkboxes; sem mudança dos demais controles.
- Novos testes: `scripts/quotation-suppliers-test.mjs`, `scripts/quotation-message-ui-test.mjs`, `scripts/quotation-suppliers-http-test.mjs`.
- `FORMULARIOS-E-CONTROLES.md`, `INTEGRACOES.md` e este arquivo: uso, contratos e entrega.

Sem dependências, migrações, novas rotas, configuração ou segredo a aplicar. Conta `operacional`, número exato +55 92 9201-7107, conta `default` desativada, provedores/modelos, DB/R2/domínio, chaves de envio, lease, journal e idempotencyKey preservados. O coordenador deve conciliar alterações nos arquivos compartilhados e revisar o comportamento do novo botão antes de publicar. Atualizar o código da ponte para personalização no despacho, sem limpar journals ou reenviar tarefas; a ponte anterior continua recebendo `message` completo como fallback. O chat de Compras não reiniciou nem iniciou a ponte de produção.

## Verificações executadas e resultados

Todos os comandos usaram workdir explícito desta worktree.

- Antes da implementação, `node scripts/quotation-suppliers-test.mjs`: **falha esperada**, pela ausência da seleção de todos os fornecedores compatíveis.
- `node scripts/quotation-suppliers-test.mjs`: **PASS**. Categorias normalizadas, todos os locais compatíveis, etapa nacional, aprovação/arquivo, categorias ausentes, validação do lote antes de preparar, duas tarefas sem duplicação, modelo único, contato individual no despacho, marcador literal na especificação preservado, fallback legado e bloqueio de envio. D1 temporário e transporte completamente simulado.
- `node scripts/quotation-message-ui-test.mjs`: **PASS**. Checkboxes, ausência de seleção automática, um único textarea genérico e controle de etapas; gera fixture React interativa em `outputs/quotation-message-ui/` (ignorado).
- `node scripts/quotation-suppliers-http-test.mjs`: **PASS em http://127.0.0.1:5185**. Fluxo autenticado local com usuários fictícios: negativa para Setor/DG e antes da aprovação, incompatibilidade/nacional na etapa local, lista inválida sem preparação parcial, duas tarefas bloqueadas, repetição idempotente, versão, preservação de itens/aprovação e bloqueio de arquivado. O teste confirmou envio local desativado antes de criar dados.
- `node scripts/integration-test.mjs`: **PASS**, D1 isolado, duas chaves, assinaturas, concorrência, prazo, envios incertos e idempotência.
- `node --test scripts/openclaw-test.mjs scripts/agent-routing-test.mjs`: **PASS, 17 testes**. Nenhum transporte real.
- `node scripts/supplier-discovery-test.mjs`, `node scripts/quote-comparison-test.mjs` (9 testes), `node scripts/request-sections-test.mjs` e `node scripts/finance-profile-test.mjs`: **PASS**.
- `node node_modules/typescript/bin/tsc --noEmit --incremental false`, `npm.cmd run build` e `git diff --check`: **PASS**.
- Navegador: fixture React dos componentes reais, dados fictícios e callback de preparação simulado, servida somente em 127.0.0.1:5185. Duas seleções mudaram o contador de 0→1→2, mantendo um único modelo; confirmação simulada recebeu os dois IDs. Alinhamento dos checkboxes corrigido e conferido. Captura local `outputs/quotation-message-ui/fornecedores-modelo.png`, fora do Git. Servidores temporários encerrados após os testes.
- Revisão independente de código, somente leitura: **aprovada, sem achados acionáveis**. Conferiu guards, compatibilidade, idempotência, snapshot/template e fallback legado; teste em memória também confirmou substituição apenas do primeiro marcador e rejeição de versão desconhecida.

Nenhuma pesquisa ou mensagem real foi executada. O teste HTTP criou apenas usuários/fornecedores/solicitação/tarefas fictícios na base local; a solicitação de teste foi arquivada e os registros preservados. Não houve cópia de banco/segredo/anexo da pasta principal nem alteração de dados de produção. O envio real e a atualização da ponte de produção não foram testados.

## Pendências e passos para o coordenador

Sem pendência de implementação neste escopo. Revisar/integrar a branch e publicar no Site existente conforme COORDENACAO.md; operação de produção permanece com o coordenador.

Para verificar localmente, usar servidor em 127.0.0.1:5185, envio desativado e solicitação fictícia aprovada na etapa de cotação. Abrir Cotação → Preparar mensagem; conferir lista por categoria, marcar dois fornecedores e observar um único modelo. Confirmar a preparação e conferir duas tarefas bloqueadas em Agente WhatsApp; repetir sem duplicar. Testar também item sem categoria, fornecedor incompatível, limite da etapa nacional e bloqueios de perfil/arquivo/mês. Não realizar envios reais para validar a interface ou o modelo. A personalização da ponte pode ser conferida por `quotation-suppliers-test.mjs`, que usa transporte falso.

---

# Histórico — Cotação colapsável e ícones — 13/11/2026

Commit anterior: `1077b8b5390074d6be25852d1ba0375505ecf521`. Para a entrega atual, prevalece a seção acima.

## Escopo e resultado

O usuário solicitou um bloco colapsável de Cotação nos detalhes da solicitação e ícones padronizados nos cabeçalhos, pois apenas Formulário Orçamentário tinha ícone.

O novo componente `RequestQuotationPanel` reúne as ações existentes Registrar cotação/Preparar mensagem, comparativo e histórico de versões das propostas. É inserido no painel após a decisão da DG e antes de Execução; o painel legado também recebe o conteúdo. O bloco abre por padrão em `quoting`/`national` quando ativo. Fora dessas etapas permanece consultável e, sem propostas, explica a separação entre propostas comerciais e estimativas. Setor não recebe o bloco. Ações continuam restritas a Master/ADM, etapa compatível e pedido ativo; Financeiro e arquivados mantêm consulta, e versões antigas nunca oferecem seleção.

Os cabeçalhos de formulário, conferência, estimativas, cotação, execução, prestação de contas, históricos, fontes, categorias e detalhes de propostas usam ícones da biblioteca Lucide já instalada, com 16 px e espaçamento de 8 px. Não foram criadas novas regras de compra, APIs ou contatos externos. A decisão da DG continua sendo sobre necessidade e escopo.

- Branch: `codex/compras`; worktree exclusiva `C:\Users\aegis\Documents\ChatGPT\Compras\escola-compras\.worktrees\compras`; porta `5185`.
- Base: `7a9a9dd7fade1e41c9343db5a7a62bb8d91abee7`, correção anterior do prazo já enviada.
- SHA final: informado na resposta do chat; conferir com `git log -1 --format=%H`. Este arquivo integra o próprio commit.

## Arquivos compartilhados e contratos

- Novo: `app/request-quotation-panel.tsx`, composição visual das ações/comparativo/histórico existentes.
- `app/dashboard.tsx`: passa o bloco pelo novo encaixe `quotations` de `BudgetRecordPanel`; remove o conteúdo avulso duplicado.
- `app/budget-record-panel.tsx`: encaixe opcional `quotations`, inclusive no legado; ícones nos cabeçalhos.
- `app/workflow-panel.tsx`, `app/estimate-criteria-panel.tsx`, `app/supplier-discovery-panel.tsx`: ícones em estimativas, critérios e consulta de fornecedores.
- `app/quote-commercial-fields.tsx`: ícones nos detalhes das propostas, reaproveitando a mesma comparação/seleção.
- `app/request-history.tsx`, `app/request-archive-details.tsx`: ícones nos históricos e informações preservadas.
- `app/redesign.css`: alinhamento/espaçamento dos ícones limitado aos cabeçalhos colapsáveis do detalhe de solicitação.
- Novo: `scripts/request-sections-test.mjs`, regressão de renderização/ordem/ícones e consulta por perfil/arquivamento; gera fixture visual fictícia em `outputs/request-sections/` (ignorado).
- `scripts/general-return-ui-test.mjs`, `scripts/request-form-layout-test.mjs`: expectativas de cabeçalhos atualizadas para admitir ícones, mantendo as verificações de ordem e comportamento.
- `FORMULARIOS-E-CONTROLES.md` e este arquivo: orientação e entrega.

O único contrato de componente ampliado é a propriedade opcional `quotations?: ReactNode` do painel; nenhum contrato de dados/API foi alterado. Sem migrações, configurações, segredos, dependências ou alteração de modelos, rotas, autenticação, menu ou permissões. O coordenador deve conciliar alterações concorrentes nos componentes e no CSS compartilhado antes de integrar.

## Verificações e resultados reais

Todos os comandos foram executados com workdir explícito nesta worktree.

- Regressão antes da implementação: `node scripts/request-sections-test.mjs` **falhou como esperado**, pela ausência de Cotação depois da decisão e antes da execução.
- Após a implementação, **PASS** nas oito suítes: `request-sections-test.mjs`, `general-return-ui-test.mjs`, `request-form-layout-test.mjs`, `redesign-styles-test.mjs`, `estimate-criteria-ui-test.mjs`, `quote-comparison-test.mjs` (9 testes), `budget-flow-test.mjs` e `finance-profile-test.mjs`. As duas últimas preservam decisões estruturadas e Financeiro somente após aprovação, sem gravações indevidas. Testes usam dados fictícios e, quando necessário, D1/R2 temporários isolados.
- `node node_modules/typescript/bin/tsc --noEmit --incremental false`: **PASS**.
- `npm.cmd run build`: **PASS**.
- `git diff --check`: **PASS**.
- Revisão conforme `react-best-practices`: componentes no escopo do módulo, sem efeitos/fetches novos; cabeçalhos nativos `details/summary`, ícones decorativos, callbacks e bloqueios de perfil/etapa/arquivamento preservados.
- Verificação visual no navegador em `http://127.0.0.1:5185/ui-check.html`: fixture gerada com os componentes reais e estilos do projeto, dados fictícios e sem autenticação/produção. Cotação foi observada aberta com ações/comparativo; ao recolher, o conteúdo deixou de aparecer. Ícones e alinhamento dos sete cabeçalhos visíveis conferidos. Captura local em `outputs/request-sections/cotacao-icones.png`, fora do Git. Servidor temporário de arquivos, sem ponte ou processamento de pesquisas.

Limite: a checagem visual usa HTML renderizado dos componentes e interação nativa dos colapsáveis, não um fluxo autenticado completo do aplicativo. Não houve envio de mensagens, pesquisa externa, dados reais, migração ou publicação. As abas de produção não foram operadas.

## Pendências e verificação pelo coordenador

Sem pendência de implementação neste escopo. Revisar o SHA/branch informados, conciliar os arquivos compartilhados e publicar somente pelo fluxo do coordenador.

Para conferir localmente: executar `node scripts/request-sections-test.mjs` para gerar a fixture ou iniciar o aplicativo em `http://127.0.0.1:5185` com dados fictícios. Abrir solicitação ativa em Cotação e conferir a ordem Formulário → Conferência → Estimativas → decisão da DG (quando aplicável) → Cotação → Execução → Prestação de contas. Recolher/expandir Cotação e verificar ações, comparativo e histórico. Conferir ausência de ações no Financeiro/arquivados e ausência do bloco para Setor. Não usar pesquisas/envios reais para validar a organização visual.

---

# Histórico — remoção do prazo da decisão — 13/11/2026

Commit da entrega anterior: `7a9a9dd7fade1e41c9343db5a7a62bb8d91abee7`. Para a entrega atual, prevalece a seção acima.

## Escopo e comportamento resultante

O usuário relatou que não conseguia apagar os segmentos da data no campo **Prazo pertinente à decisão** e solicitou remover o campo. O controle nativo de data parcialmente preenchido bloqueava o envio por validação do navegador, mesmo sendo opcional.

O campo foi retirado da aprovação integral, aprovação parcial, medida provisória e rejeição. Somente **Adiar** mantém **Data prevista para reavaliar a solicitação**, obrigatória conforme a regra vigente. Ao mudar de Adiar para outra decisão, o controle é desmontado e deixa de participar da validação e do FormData. Não foi incluído botão para limpar a data.

Datas de decisões anteriores continuam consultáveis. API, contrato de armazenamento, permissões, validações do servidor, competência, histórico e fluxo de solicitação única permanecem preservados.

- Branch: `codex/compras`.
- Worktree: `C:\Users\aegis\Documents\ChatGPT\Compras\escola-compras\.worktrees\compras`.
- Porta reservada: `5185`.
- Base desta correção: `b30ce17282a4769db5995ec127a46129f5ff579f` (entrega documental anterior, já enviada).
- SHA final da correção: informado na resposta do chat; este arquivo integra o próprio commit. Conferir com `git log -1 --format=%H`.

## Arquivos alterados e dependências

- `app/budget-record-panel.tsx`: componente compartilhado do painel de Compras; exibe o controle de data somente no adiamento e ajusta a ajuda de competência para referir-se à solicitação.
- `scripts/general-return-ui-test.mjs`: regressão no HTML renderizado da aprovação, garantindo ausência do campo de prazo.
- `scripts/budget-flow-test.mjs`: mantém verificação de adiamento com data e acrescenta rejeição de adiamento sem data.
- `FORMULARIOS-E-CONTROLES.md`: descrição atual da remoção do campo e preservação das datas históricas.
- `docs/modulos/compras/ENTREGA.md`: registro desta correção; entrega anterior preservada abaixo como histórico.

Sem dependências novas, migrações, configurações, segredos, mudanças de modelos, estilos, menu ou rotas. Sem contratos novos com outros módulos. O coordenador deve conciliar eventuais mudanças concorrentes no painel/documentação.

## Testes executados e resultados reais

Todos os comandos usaram workdir explícito desta worktree, sem servidor ou ponte de produção.

- Antes da alteração, `node scripts/general-return-ui-test.mjs` **falhou como esperado**: “aprovar a necessidade não deve apresentar campo de prazo”, comprovando a presença do controle no HTML renderizado.
- Após a alteração, `node scripts/general-return-ui-test.mjs`: **PASS**.
- `node scripts/budget-flow-test.mjs`: **PASS**, incluindo obrigatoriedade da data apenas no adiamento e decisões estruturadas existentes.
- `node scripts/single-request-test.mjs`: **PASS**, com dados fictícios e D1 temporário isolado; protocolo único, reapresentação, novas aprovações, privacidade dos snapshots e incorporação idempotente de cópia legada com anexo preservado.
- `node node_modules/typescript/bin/tsc --noEmit --incremental false`: **PASS**.
- `npm.cmd run build`: **PASS**, build Vinext concluído.
- `git diff --check`: **PASS**.

Validação da interface por renderização de HTML, sem verificação interativa no navegador nesta etapa. Nenhum dado real foi acessado ou alterado, e nenhuma pesquisa ou mensagem externa foi executada. Não houve publicação.

## Pendências e passos para o coordenador

Sem pendência de implementação neste escopo. Revisar e integrar somente a branch/SHA informados; publicação continua exclusiva do coordenador.

Na validação local em `http://127.0.0.1:5185`, usar solicitação fictícia em `general_review`. Conferir que aprovação integral, parcial, medida provisória (em emergencial) e rejeição não exibem prazo; Adiar exibe a data de reavaliação e impede envio sem ela. Alternar de Adiar com data incompleta para Aprovar: o controle deve desaparecer, permitindo registrar a decisão quando os demais campos obrigatórios estiverem preenchidos. Consultar decisões anteriores para confirmar que datas já gravadas continuam visíveis. Não enviar mensagens a fornecedores para verificar esta mudança.

---

# Histórico — entrega documental anterior — 13/11/2026

Commit desta entrega anterior: `b30ce17282a4769db5995ec127a46129f5ff579f`. O texto abaixo registra o escopo e as verificações da etapa documental anterior; para o campo de prazo e a entrega atual, prevalece a seção acima.

## Identificação e escopo

- Branch: `codex/compras`.
- Worktree: `C:\Users\aegis\Documents\ChatGPT\Compras\escola-compras\.worktrees\compras`.
- Porta local: `5185`, host `127.0.0.1`.
- Base auditada: `2b0d4e7ea83d6d7e4afaf176a3c319cf4263aa6e`.
- O SHA final do commit documental consta na resposta de entrega do chat; conferir com `git log -1 --format=%H`. Este arquivo integra o próprio commit.

O usuário solicitou explicar o campo **Prazo pertinente à decisão** e corrigir as inconsistências documentais sobre adiamento, porta local de Compras e permissões do Financeiro, conforme o código e as regras atuais. A entrega altera somente Markdown. O comportamento do aplicativo permanece o existente.

## Correções realizadas

- Adiamento: os guias passam a descrever uma única solicitação/protocolo, com revisão em `deferredEdit`, reapresentação por `reapply_deferred`, rodada anterior em `roundHistory`, nova competência calculada no servidor em Manaus e retorno a `pending` para nova estimativa e aprovações. O autor respeita `availableMonth`; o Master pode antecipar com justificativa; mês fechado exige reabertura. Cópias legadas ainda não enviadas são incorporadas ao histórico por `consolidateDeferredDrafts`, preservando anexos. Pedidos independentes já enviados não são consolidados. As descrições antigas de criação de novo protocolo e retomada direta foram corrigidas, inclusive nos parágrafos sobre poderes do Master.
- Ambiente: os guias de uso e testes indicam `http://127.0.0.1:5185` para esta worktree. A porta `5173` continua documentada como a do checkout principal do coordenador. Nenhum manifesto, launcher, hook ou configuração foi alterado.
- Financeiro: os guias de acesso e formulários deixam explícita a leitura somente de pedidos com `generalApproval` e registros autorizados vinculados, sem pedidos/rodadas sem aprovação, rascunhos ou revisões privadas. Permanecem os bloqueios de gravação de compras/fiscais/anexos e a ausência de usuários, cadastro separado de fornecedores e integração na resposta do perfil.
- Campo da decisão: documentação de `needDecision.due` como data opcional associada à decisão da DG. Em **Adiar**, é obrigatória e representa a data prevista para reavaliar. Não agenda compra, altera competência automaticamente ou define a liberação de reapresentação (`availableMonth`). O rótulo e a interface não foram alterados.

## Arquivos compartilhados alterados

- `AGENTS.md`: instrução de porta/testes e descrição atual dos poderes do Master no adiamento.
- `IMPLEMENTACAO.md`: fluxo atual do adiamento e endereço de testes.
- `CONTINUAR-NO-VSCODE.md`: abertura da worktree correta, porta/testes e adiamento.
- `FORMULARIOS-E-CONTROLES.md`: adiamento, Financeiro, campo da decisão e testes locais.
- `ACESSOS-LOCAIS.md`: restrição do Financeiro e porta dos testes HTTP.
- `INTEGRACOES.md`: endereço local do smoke test de Compras.
- `README.md`: distinção entre a porta do módulo e a do coordenador.
- `docs/modulos/compras/ENTREGA.md`: este registro.

Não há alterações em menu, layout, componentes, modelos, permissões executáveis, estilos, dependências, rotas, banco ou integrações. Não há mudança de contrato entre módulos. Os documentos compartilhados precisam ser conciliados pelo coordenador se outras branches também os alterarem. Especificações e planos históricos em `docs/superpowers/` não foram reescritos; a orientação operacional vigente está nos guias acima e em `AGENTS.md`.

## Verificações executadas e resultados

Todos os comandos foram executados com workdir explícito nesta worktree.

- `git rev-parse --show-toplevel`, `git branch --show-current`, `git status --short`: raiz/branch corretas e árvore inicialmente limpa.
- Conferência direta com `app/budget-record-panel.tsx`, `app/budget-workflow.ts`, `app/deferred-request.ts`, `app/deferred-draft.ts`, `lib/deferred-requests.ts`, `app/master-reanalysis.ts`, `app/access.ts`, `app/api/data/route.ts` e os helpers de ambiente: textos alinhados às regras implementadas.
- Verificação Node em memória importando `scripts/module-workspace.mjs`: **PASS** para branch `codex/compras`, porta `5185`, base `http://127.0.0.1:5185` e rejeição da porta `5173` pelo launcher do módulo. Nenhum servidor foi iniciado.
- Verificação Python em memória: **PASS** para presença de 5185 nos sete guias, ausência das instruções antigas de novo protocolo/cópia adiada nos textos revisados, restrições `generalApproval`/revisões privadas nos dois guias financeiros e diff restrito aos sete arquivos Markdown antes da inclusão deste registro. Nenhum arquivo de teste foi criado.
- `node node_modules/typescript/bin/tsc --noEmit --incremental false`: **PASS**, código de saída 0.
- `git diff --check`: **PASS**, sem erros de whitespace.

Build, testes HTTP, testes de interface e integrações reais não foram executados: a alteração é exclusivamente documental. Não foram criados dados fictícios, usuários, bancos ou anexos. Não houve pesquisa, mensagem externa, uso da ponte de produção, migração ou publicação. A operação atual em produção não foi verificada.

## Pendências, configuração e verificação pelo coordenador

Não há pendência de implementação neste escopo, migração, variável, segredo ou configuração a aplicar. Integração na main e publicação pertencem exclusivamente ao coordenador; esta entrega envia somente `codex/compras`.

Para revisar, conferir o SHA informado no chat e o diff do commit: somente os oito arquivos Markdown acima devem constar. Comparar os textos de adiamento com `reapplyDeferredRequest`/`consolidateDeferredDrafts`, o Financeiro com `canFinanceReadRequest`/`financeProjection` e a porta com `.ceea-worktree.json`/`localDevelopmentBase`. Na consulta do guia de formulários, conferir também a explicação do prazo da decisão. Não é necessário testar com dados reais para revisar esta entrega.

## Pesquisa Web via Hermes

A ponte tem um seletor com OpenClaw como padrão e suporte ao adaptador restrito do Hermes. A alternativa usa a identidade exclusiva do CT 105 e a chave do host fixada para o CT 104. O teste de integração exercita busca, extração, análise, rejeição de preço adulterado e volta à seleção anterior. A ativação no runner de produção é uma etapa separada, descrita no [guia da ponte Linux](PONTE-LINUX.md).

## Login e tela inicial no celular

Branch `codex/compras`, implementação `d771b66`. Arquivos compartilhados: `app/dashboard.tsx`, `app/redesign.css` e `scripts/redesign-shell-test.mjs`. Sem migrações. O commit anterior `43ba8e3` recupera a remoção dos dois campos e a decisão sobre quantidade recomendada.

Conferir o login, os controles de toque, a lista do setor e os pedidos recentes do Master em 320, 375 e 430 px. Em 1280 px, conferir a tabela no painel. Validados no Chromium com dados fictícios. Passaram os testes de login, navegação e fluxo, TypeScript e build local.

## Categoria Descartáveis

Branch `codex/compras`, commit `8b0fe52`. A lista padrão em `app/supplier-discovery.ts` oferece Descartáveis mesmo sem fornecedor cadastrado. Verificar no campo Categoria de um item e nas sugestões do cadastro de fornecedores. Passaram a consulta direta de categoryOptions com lista vazia e o teste supplier-discovery-test. Sem migrações.

## Seletor de unidade nos itens

Branch `codex/compras`, commit `2abfd90`. Arquivo compartilhado `app/budget-request-form.tsx`. Sem migrações. Verificar a seleção em cada item, a opção Outra unidade e a abertura de rascunho com unidade personalizada. Teste de layout do formulário e TypeScript passaram.

## Botão de envio para a análise

Branch codex/compras, commit 60a693f. Arquivo compartilhado app/budget-request-form.tsx. Conferir o botão “Enviar para a análise” ao final de uma nova solicitação. Teste de layout aprovado. Sem migrações.

## Status inicial da solicitação

Branch codex/compras, commit 5b63056. Em app/model.ts, pending aparece como “Aguardando análise da Diretoria Administrativa”. Verificar a etiqueta do pedido após o envio. Rótulo e teste de fluxo validados. Sem migrações.

Etiqueta inicial encurtada para “Aguardando análise” em app/model.ts, branch codex/compras, commit a6df7b1. Sem migração. Conferir a coluna Status em Minhas solicitações.

## Envio de vários anexos

Branch codex/compras, commit aac1406. Em app/budget-record-panel.tsx, selecionar vários arquivos e enviar. Conferir contagem de sucessos e nomes em caso de falha parcial. Testado em Chromium, teste de arquivos D1/R2 local, layout e TypeScript. Sem migração.

## Conferência concluída

Branch codex/compras, commit 3a3e3b6. Modelo, projeção de acesso, API data, validação administrativa e painel compartilham o status apresentado. Conferir lista, detalhe e filtro com pedidos pendentes, completos e devolvidos. Testes administrativos, fluxo e tipos passaram. Sem migração.

## Etiqueta Com pendência
Branch codex/compras, commit 5cd2e53. Modelo, acesso, workflow orçamentário, API e painel. Testes administrativos, fluxo e tipos aprovados. Conferir etiqueta e filtro enquanto houver complementação pendente. Sem migração.

## Revisar quantidades
Branch codex/compras, commit 15891a0. Modelo, acesso, workflow, API e dashboard. Conferir quantidade marcada adequada com redução por item. Testes administrativos, quantidades e tipos aprovados. Sem migração.

## Erro de quantidades na conferência
Branch codex/compras, commit ec67615. Campos, workflow e painel orçamentário. Conferir aviso ao editar e ao abrir dados salvos. Testes de quantidades, conferência e tipos aprovados. Sem migração.

## Confirmação de conferência parcial
Branch codex/compras, commit 14c724d. Painel orçamentário: ao salvar com divergência, Cancelar mantém a edição e OK salva a conferência parcial. Na revisão já encaminhada, corrigir antes de salvar. Tipos e testes administrativos e de quantidades aprovados. Sem migração.

## Fila de análise administrativa
Branch codex/compras, commit c695808. Navegação por etapa e teste process-navigation. Conferir a exclusão da lista e contagem enquanto a pendência está aberta. Tipos e testes aprovados. Sem migração.

## Abertura de pedido na Análise ADM
Branch codex/compras, commit 866df20. Dashboard, painel orçamentário e painel de estimativas. Conferir seção administrativa aberta e estimativas recolhidas ao abrir uma solicitação estruturada pela fila. Layout, navegação e tipos aprovados. Sem migração.

## Central de notificações
Branch codex/compras, commit 75fe364. Painel, navegação, API de avisos, projeção de pesquisa, estilos e teste D1. Sem migração. Eventos recuperados do histórico, leitura individual persistida em records. Verificar o sino no celular e computador, abrir estimativa e conferir setor isolado. Testes de notificações, fluxo de estimativa parcial, navegação e tipos aprovados.

## Leitura do aviso e estimativa executada
Branch codex/compras, commit 8eb37e1. Central, API de dados, projeção de acesso, modelo e painel. Conferir leitura pelo botão e etiqueta após pesquisa. Testes D1 de notificações, estimativa parcial e tipos aprovados. Sem migração.

## Cores das etapas
Branch codex/compras, commit f7bbac5. Dashboard e CSS de apresentação. Conferir etiquetas no painel, lista e detalhe em temas claro e escuro. Cobertura das 16 situações e contraste mínimo de 4,5:1 verificados. Teste de navegação e tipos aprovados. Sem migração.

## Estimativas executadas na aba Estimativa
Branch codex/compras, commit f4ed20a. Navegação, descrição do dashboard e teste de filas. Verificar exclusividade da lista, pendência, revisão de quantidades e envio à DG. Testes e tipos aprovados. Sem migração.

## Arquivamento das notificações lidas
Branch codex/compras, commit aa93dd0. Central, estilos, consulta de notificações e teste D1. A leitura individual leva o aviso para Arquivadas. A central exibe até 80 avisos por lista. Testes de notificações e tipos aprovados. Sem migração.

## Atualização de anexos pelo setor
Branch codex/compras, commit e8e92ac. Painel, API de arquivos e testes de anexos. Substituição com histórico e envio durante análise administrativa. Tipos e testes D1/R2 aprovados. Sem migração.

## Assistente de solicitação do setor
Branch codex/compras, commit c31b620. Entrada pelo gerenciador de rascunhos, perguntas dos três modelos e revisão no formulário completo. Testes de orçamento, simplificação, workflow e tipos aprovados. Sem migração.

## Ordem de preenchimento
Branch codex/compras, commit fb081bb. No assistente e na revisão, as verificações do setor seguem os itens. Testes de orçamento simplificado, workflow e tipos aprovados. Sem migração.

## Acesso à edição de itens
Branch codex/compras, commit 853d291. Atalho junto à tabela, foco nos itens e orientação ao setor após reenvio. Tipos e workflow aprovados. Sem migração.

## Tabela de itens do setor
Branch codex/compras, commit f0ab275. Ajuste de largura e apresentação empilhada em espaços estreitos. Tipos aprovados. Sem migração.

## Edição pela complementação
Branch codex/compras, commit 97b5a21. Removido o atalho redundante da tabela. Tipos e workflow aprovados. Sem migração.

## Marca-d’água institucional
Branch codex/compras, commit 3a4478d. Logo em WebP, fundo do login e painel com 9% de opacidade e recorte lateral. Sem migração.

## Identificação guiada
Branch codex/compras, commit a9168ad. Título, setor, data opcional e justificativa em passos individuais; revisão completa. Tipos, orçamento simplificado e workflow aprovados. Sem migração.

## Ampliação da marca-d’água
Branch codex/compras, commit 20636a2. Fundo responsivo de 360 a 960 px. Sem migração.

## Itens guiados por campo
Branch codex/compras, commit 739e862. Perguntas individuais, indicação dos opcionais e inclusão de outros itens antes das verificações. Tipos, orçamento, simplificação e workflow aprovados. Sem migração.

## Identificação de campos opcionais
Branch codex/compras, commit 933da49. Rótulos no assistente e na revisão dos três modelos seguem a obrigatoriedade condicional. Tipos e 18 testes de orçamento aprovados. Sem migração.

## Verificações agrupadas
Branch codex/compras, commit 96070fd. Checkboxes consecutivos por seção. Tipos, orçamento e workflow validados. Sem migração.

## Referências e anexos em etapas próprias
Branch codex/compras, commit c369602. Tipos e 18 testes de orçamento aprovados. Sem migração.

## Início da revisão no celular
Branch codex/compras, commit 77aa95f. Foco no título e rolagem do formulário. Tipos e orçamento validados. Sem migração.

## Retomada de rascunhos
Branch codex/compras, commit df0b60f. Etapa opcional persistida com o rascunho, incluindo a revisão. Tipos e orçamento validados. Sem migração.

## Detalhe pela aba Estimativa
Branch codex/compras, commit 6a3050c. Abre e posiciona Estimativas com a conferência recolhida. Tipos e workflow aprovados. Sem migração.

## Pesquisa de dispensers em Manaus
Branch codex/compras, commit 89b2847. Consultas por loja e item, fila local após aprovação. Tipos e testes de fornecedores validados. Sem migração.

## Faixa de preços da solicitação
Branch codex/compras, commit b763e60. Ponte e Site aceitam múltiplas evidências com compatibilidade anterior. Mediana por item e faixa no cartão; teste integrado de ofertas, tipos, workflow, frete, ICMS e revisão aprovados. Sem migração.

## Acionamento de dispensers
Branch codex/compras, commit c9fb065. Pesquisa e validação distinguem modelo básico de automático; oferta incompatível isolada gera pendência. Teste integrado e tipos aprovados. Sem migração.

## Custo-benefício na estimativa
Branch codex/compras, commit 085c688. Seleciona a oferta válida de menor custo, considerando frete quando comparável. Tipos e testes de estimativa aprovados. Sem migração.

## Encaminhamento pela estimativa
Branch codex/compras, commit 91da0f9. Botão associado ao formulário da conferência; validações e permissões existentes. Tipos, workflow e orçamento aprovados. Sem migração.

## Origem prevista por item e painel da DG
Branch codex/compras, commit 8912743. Escolha administrativa de origem AM ou interestadual na estimativa e ocultação de cotação pendente para DG. Tipos, ICMS e workflow aprovados. Sem migração.

## Valor no resumo da aprovação
Branch codex/compras, commit 3b47550. Total da estimativa no topo do detalhe. Tipos e teste de visualização aprovados. Sem migração.

## Busca individual na Queiroz
Branch codex/compras, commit ee311e5. Consulta ao domínio oficial e leitura da página Benefit para papel-toalha em rolo. Preço validado em cada pesquisa. Testes Hermes e lojas aprovados. Sem migração ou mudança do Site.

Pesquisa de estimativa de dispensers · codex/compras 24820fc. Consultas individuais a Queiroz, Cocil e Mercado Livre. Oito testes passaram. Sem migração. Arquivos: integrations/openclaw/client.mjs e known-stores.test.mjs.

Dispenser de papel-toalha · codex/compras b6b862b. Busca e evidência rejeitam papel higiênico e exigem identificação do dispenser. Testes de regressão e fluxo local. Sem migração.

Identidade e equivalência na pesquisa Hermes · codex/compras d2d2f67. Contexto do produto na busca e comprovação por requisito na análise. CT104 verificado com páginas fictícias de motor 110/220 V e mouse de marca equivalente. Nove testes da ponte e fluxo aprovados. Sem migrações.

Pesquisa Google no navegador do Hermes · codex/compras b073e55. Consultas e seleção de links pelo modelo. Testes da ponte 11/11 e fluxo local passaram. Homologação no CT104: Chromium iniciou após instalar libnspr4, libnss3 e libasound2t64; Google exigiu verificação de tráfego. Rota mantida em homologação; serviço de produção não trocado. Sem migração.

Amazon Brasil nas estimativas de dispensers · codex/compras ff5c2c5. Consulta separada ao domínio amazon.com.br, com seleção de página de produto e conferência de evidência. Dez testes da ponte e fluxo passaram. No piloto TinyFish no CT104 houve um anúncio selecionado sem preço ou especificação verificáveis. Sem migração.

Preços inteiros exibidos nos anúncios · codex/compras 5c0bc6d. Leitura de R$ 336 e regressão para centavos truncados. Quatorze testes de evidência, frete e Hermes passaram. Sem migração.

Ofertas a conferir · codex/compras f04e9bf. Hermes separa requisito não comprovado de produto incompatível. A ponte e o Site conferem trecho e preço e mostram o motivo e a condição da oferta fora da faixa. 29 testes da ponte, integração com D1 local, fluxo e TypeScript passaram. CT104: Hermes analisou texto de teste com preço no Pix e capacidade ausente. Sem migração; pendentes teste com anúncios ao vivo e ativação.

Validação ao vivo de dispensers no CT104 · codex/compras 2b1c148. TinyFish leu o cartão Optipaper de 300 m por R$ 336,99 na vitrine, mas a página individual bloqueou o Fetch. Correção para centavos separados. Anúncio Amazon do print pediu interação; outra variante Amazon e a Queiroz passaram pelo Hermes e D1 local como ofertas a conferir, fora da faixa. 30 testes da ponte, fluxo e tipos passaram. Sem implantação ou migração.

Navegador interativo Amazon Brasil · codex/compras 79583e1. Quando a leitura retorna “Continuar comprando” sem preço, o Hermes abre o ASIN no Chromium e pode acionar esse botão uma vez. Validação no CT104: Fetch retornou a tela intermediária, navegador leu B0HD9H5BCY (preto) por R$ 132,90; análise manteve revisão por prova de identidade incompleta. B0HD9VXNNQ lido diretamente por R$ 379,90. Dois testes do adaptador e 30 da ponte passaram. Sem migração, implantação ou alteração do pedido. Na implantação sincronizar amazon_browser.py com o adaptador Python e alinhar o timeout da extração no transporte operacional.

Pesquisa completa por item no Hermes (03/12/2026) · branch codex/compras, implementação fe375d1. O Site e a ponte negociam hermes-item-v1. O transporte envia item, critérios, quantidade, unidade, destino e chave da revisão. O Hermes pesquisa, escolhe anúncios, analisa equivalência e tenta outras fontes. O Site registra as ofertas na estimativa e apresenta frete e prazo por oferta. Gravação pelo protocolo de tarefa existente com teste de reenvio duplicado.

Validação local com 31 testes da ponte, cinco testes Python, estimativa automática com D1 local, fluxo, TypeScript e build. Homologação isolada no CT104, uma unidade de dispenser para papel-toalha em bobina, sem restrição de material ou capacidade. O Hermes retornou duas ofertas classificadas por ele como verificadas (Amazon Brasil e Cocil). Esse ensaio exercitou a operação do Hermes e não gravou no pedido da escola. A leitura pelo provedor openai-native falhou por ser exclusivo de busca; a operação também dispõe de leitura no navegador para lojas atendidas. O uso específico do plugin TinyFish por esta nova operação depende da credencial institucional no processo (variável TINYFISH_API_KEY ou credencial systemd tinyfish-api-key).

Sem migração. Ativação pendente de integração/publicação pelo coordenador. No CT104 sincronizar os arquivos de execução de integrations/hermes junto de analysisInstructions.txt em /opt/ceea-hermes e os módulos de integrations/openclaw na ponte. Os arquivos em integrations/hermes/transporte correspondem ao executor ponte-operacional.mjs (ao lado de client.mjs), /opt/ceea-hermes/solicitar.py (executável com finais de linha Unix) e à unidade de socket ativada por conexão ceea-pesquisa@.service. Instalar o conjunto antes de ativar a nova negociação. O prazo do transporte é inferior aos dez minutos da reserva no Site. A configuração global dos provedores é independente da operação por item.

Publicação 2026.12.03.1 (03/12/2026) · main 2a87a68. Sites deploy appgdep_6b1174dcd7c48191a6b859d80c13ef1f às 13:56 UTC. CT104: Hermes e ponte `ceea-compras-operacional.service` atualizados, reinício 13:54:16 UTC, primeiro ciclo OK 13:54:22 UTC, envio desligado, gateway WhatsApp com o mesmo PID; CT105 permanece parado. Backups em /root/ceea-backups/2026.12.03.1-20261203T125555Z/. Credencial TinyFish ainda não disponível ao serviço.

Aparência inspirada no T3 Code · codex/compras 8bd66db. Alterações em app/appearance.ts, app/appearance-control.tsx e app/appearance.css. Preferências antigas e inicialização nos dois modos validadas; TypeScript e build passaram. Sem migração. Publicação pendente.

## Rascunhos recorrentes no recebimento

Branch codex/compras, implementação b0ffa69. API de dados, painel e notificações. Um rascunho por pedido recorrente recebido, com aviso ao autor. Validados tipos, build, fluxo, recorrência e notificações. Sem migração. Publicação pendente.

## Consulta em loja local sem link

Branch codex/compras, implementação 7782482. Revisão manual da estimativa por item com seleção de fonte local. Alterados modelo, linhas de estimativa, formulário e teste de integração com D1 local. Sem migração.

## Menu lateral no tema escuro

Branch codex/compras, implementação 581af1c. Ajustados os estilos compartilhados do menu e o teste das paletas existentes. Build e testes de estilos e navegação aprovados. Sem migração.

### Estimativas com GPT-6.2 Astra e fontes indicadas pelo setor

Branch codex/compras, e4c89c1. CT 104 atualizado para openai-codex/gpt-6.2-astra na pesquisa de compras. Chamada de análise validada pelo socket com anúncio fictício. Transporte de referências por item instalado na ponte. A emissão das referências pelo Site aguarda publicação. Sem migração. Arquivos compartilhados em lib/integrations.ts, integrations/hermes e integrations/openclaw/hermes-research.mjs. TypeScript, workflow, seis testes Python e sete testes de transporte passaram.

### Prioridade de lojas na pesquisa de informática

Hermes no CT 104 classifica cada produto e consulta os domínios oficiais da Infostore e da Truedata antes da busca geral de informática. Uma oferta verificada encerra a pesquisa local. Referências de outros sites entram na rodada seguinte quando necessária. Validado com sete testes Python, incluindo tinta de impressora com e sem oferta local. Atualização do executor sem migração nem publicação do Site.

Pesquisa com equivalentes: tipo, função e formato preservados; atributos acessórios exigidos somente nos mínimos ou marca obrigatória. Busca exata identificada na tela. Testes Hermes, workflow e tipos. Sem migrações.

### Busca direta nos catálogos das lojas

O executor do Hermes abre as páginas de busca das lojas no navegador do perfil Operacional. Tinta de impressora usa exclusivamente a Tecmasternet. Informática começa por Infostore e Truedata. Para higiene, a primeira rodada reúne Queiroz, Cocil, Mercado Livre e Amazon. A busca geral por outras lojas só é acionada após os catálogos e as referências aplicáveis, quando falta oferta verificada. Alteração em integrations/hermes, sem migração ou alteração do Site.
