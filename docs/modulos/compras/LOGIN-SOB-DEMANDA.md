# Login sob demanda nas lojas (pesquisador Hermes) — fase 2, versão isolada

Branch `codex/login-sob-demanda` (worktree `/srv/ia/projetos/ceea-manager/login-sob-demanda`), base `1c2c97b`
(cópia de `codex/pesquisa-adaptativa`). **Nada foi instalado no CT 104**, o cofre real não foi usado, o Chrome do
Victor (porta 9322) não foi tocado. O login fica **desligado por padrão** (`CEEA_LOGIN_SOB_DEMANDA` diferente de `1`).

## 1. O que mudou

| Arquivo | Mudança |
|---|---|
| `integrations/hermes/store_login.py` (novo) | Login genérico: detecta, valida origem/destino, chama o cofre, preenche, envia, confirma e volta ao produto. Também é o processo preenchedor (`--preencher`). Só biblioteca padrão. |
| `integrations/hermes/store_browser.py` | `read_public_offer(url, browse, stores=STORES, login=None)`: sem preço e com `login`, tenta o login e relê uma vez; senão devolve `{"diagnostic":"blocked","browserIssue":<mensagem>,"login":<código>}`. Sem `login`, comportamento igual ao anterior. |
| `integrations/hermes/pesquisa-publica.py` | Na extração: se `CEEA_LOGIN_SOB_DEMANDA=1`, a URL é de loja cadastrada e o conteúdo do provedor não tem preço, lê pelo navegador com login (`CEEA_LOGIN_CDP`, padrão `http://127.0.0.1:9322`). Desligado = igual ao anterior. |
| `integrations/hermes/item_research.py` | Registra o evento `stage:"login"` com o código quando a página traz `login`. |
| `integrations/hermes-vw/check.original`, `check`, `check.diff` | Cópia exata do `/opt/hermes-vw/check` do CT 104 (sha256 `e097263d…`), versão com `--dominio` e o diff. **Não instalado.** |
| `integrations/hermes-vw/fake_vault.py`, `test_check_dominio.py` | Cofre e `bw` fictícios; testes do `--dominio`. |
| `integrations/hermes/test_store_login.py`, `test_store_login_unit.py` | Cenários a–h no navegador headless local e testes de regra sem navegador. |
| `integrations/hermes/test_service_loading.py` | Inclui `store_login.py` no carregamento com `python -I`. |

### Fluxo (`StoreLogin(url)`)

1. URL precisa ser `https`, porta padrão, sem usuário na URL, host igual ou subdomínio de uma loja cadastrada
   (`LOGIN_STORES`, a mesma lista do `store_browser`). Fora disso: `login_refused_origin`, sem abrir nada.
2. Abre uma **aba própria em segundo plano** no mesmo navegador (mesmos cookies) e carrega o produto.
3. Preço visível → `login_not_needed` (ou `session_reused` se houver sinal de conta logada: "Sair", "Olá, …").
   Sem preço e sem sinal de login (campo de senha visível, caminho login/entrar/signin/minha-conta/account, texto
   "faça login… / entre para ver o preço") → idem.
4. CAPTCHA (reCAPTCHA, hCaptcha, Turnstile, desafio Cloudflare, "não sou um robô") ou 2FA/OTP → `login_blocked_captcha_2fa`.
5. Sem campo de senha: segue **um** link "Entrar/Login/Minha conta" da própria loja; redirecionamento para outro host → recusa.
6. Exige `<form>` com senha e usuário, `method=post`, `action` (e `formaction` do botão) `https` na mesma loja; senão `login_refused_origin`.
7. Chama o cofre: `/opt/hermes-vw/run --dominio <host> --campo login -- python3 -I store_login.py --preencher --ws <ws local> --dominio <loja>`.
   O cofre entrega `usuário\0senha` **pela entrada padrão** ao preenchedor, que revalida origem/destino, foca o campo
   marcado e digita com `Input.insertText`. Saída 3 do cofre → `login_no_credential`; outras → `login_failed`.
8. Revalida origem/destino, envia com `form.requestSubmit()` (o único clique/envio feito), espera a nova página:
   CAPTCHA/OTP → bloqueado; senha ainda pedida → `login_failed` (campos limpos); senão volta ao produto → `login_ok`.

Códigos estáveis e mensagens: `login_not_needed` (login não necessário), `session_reused` (sessão da loja reaproveitada),
`login_ok` (login feito na loja), `login_no_credential` (**login necessário, sem credencial**),
`login_blocked_captcha_2fa` (**login bloqueado (captcha/2FA)**), `login_refused_origin` (login recusado: origem ou destino
do formulário fora da loja cadastrada), `login_failed` (login não concluído).

Eventos: entram em `researchEvents` como `{"stage":"login","code":<código>,"store":…}`. **A ponte atual
(`integrations/openclaw/hermes-research.mjs`) e o Site (`app/research-events.ts`) descartam estágios/códigos
desconhecidos**, então hoje esses eventos não aparecem no Site (sem erro). O que aparece já hoje: o evento
existente `open/blocked` da loja e a mensagem em português no motivo da pesquisa (`browserIssue`). Mostrar o estágio
"login" no Site exige ampliar os dois esquemas — pendência separada, não feita.

### Segredo

- Nunca em argv: o comando do cofre e do preenchedor só leva host, porta CDP local e id da aba.
- Nunca no ambiente: o `check` já retira `HERMES_VW_PROXY`, `BW_SESSION`, `VW_UNLOCK`, `BITWARDENCLI_APPDATA_DIR`
  do consumidor; o valor vai só pela entrada padrão.
- Nunca em log: saída do cofre e do preenchedor vão para `/dev/null`; erros do CDP mostram só o código; exceções do
  preenchedor saem sem mensagem. Nenhum `Runtime.evaluate` contém o segredo: o valor só vai em `Input.insertText`.
- CDP aceito somente em `127.0.0.1/localhost` (teste unitário cobre `10.0.0.59` recusado).

### `check --dominio` (proposta, não instalada)

> Substituído na fase 3 (commit e93e2a8, decisão do Victor): a escolha agora é pela **origem exata** — ver seção 8.
> O texto abaixo descreve a versão da fase 2 e fica só como histórico.

`--dominio <host>`: entre os logins da organização (coleção Hermes), não excluídos, tipo Login, com nome iniciando
por "Loja ·", casa o host pedido com o host de alguma URI **https** do item (exato ou subdomínio: o item
`https://loja.com.br` cobre `www.loja.com.br`, não o contrário). Nenhum → saída **3**; mais de um → saída **4**
(pedir UUID). `--campo login` entrega `usuário\0senha` numa única sessão do cofre (um `bw login` por login na loja,
por causa do limite de logins do Vaultwarden). `--dominio` só aceita host (sem esquema, porta ou caminho). Diff completo
em `integrations/hermes-vw/check.diff`; modos `--item`/`--buscar` inalterados.

## 2. Testes executados (resultados reais, 07/12/2026, CT 103)

Navegador: Chromium headless_shell 131.0.6778.33 (playwright-core 1.49.1) em
`.work/browsers` (fora do git, no volume de projetos; nenhuma biblioteca faltando no `ldd`). Lojas falsas: proxy
HTTPS local `127.0.0.1:5391` com certificado autoassinado (openssl) para domínios `.test` e para
`www.infostore.com.br`/`www.truedata.com.br` (páginas fictícias); qualquer outro host recebe 403, então nada sai da
máquina. CDP do navegador de teste em `127.0.0.1:5392`. Senha fictícia gerada em tempo de execução
(`secrets.token_urlsafe`), usuário `usuario.teste`.

```
cd integrations/hermes
CEEA_TEST_CHROME=/srv/ia/projetos/ceea-manager/login-sob-demanda/.work/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell \
  python3 -m unittest -v test_store_login
  test_a_public_price_needs_no_login ... ok
  test_b_valid_session_is_reused ... ok
  test_c_login_with_fictitious_credential ... ok
  test_d_without_credential ... ok
  test_e_refuses_external_or_insecure_destinations_without_filling ... ok
  test_f_captcha_and_2fa_block ... ok
  test_g_secret_leaks_nowhere ... ok
  test_h_research_continues_with_other_stores ... ok
  test_no_cart_or_checkout_requests ... ok
  test_wrong_password_fails ... ok
  Ran 10 tests in 9.715s — OK

python3 -m unittest            (sem CEEA_TEST_CHROME)   Ran 44 tests — OK (skipped=10)
python3 -m unittest            (com CEEA_TEST_CHROME)   Ran 44 tests in 9.928s — OK
cd ../hermes-vw && python3 -m unittest -v test_check_dominio   Ran 8 tests — OK
```

Antes das mudanças: `python3 -m unittest` em `integrations/hermes` → 25 testes OK. Depois: os mesmos 25 + 9 unitários
novos + 10 de navegador.

O que cada cenário confere:

- **a** preço público → `login_not_needed`, cofre não chamado; `read_public_offer` devolve o preço sem `login`.
- **b** cookie de sessão fictício → `session_reused`, cofre não chamado.
- **c** loja exige login → cofre falso (cópia do `check` com `--dominio` + `bw` falso) entrega a credencial ao
  preenchedor → POST aceito pelo servidor falso (senha conferida) → `login_ok` e preço visível; segunda visita →
  `session_reused`; via `read_public_offer` com cookie expirado → `login_ok` e texto com preço.
- **d** sem credencial → `login_no_credential`; diagnóstico `Login necessário, sem credencial.`; nenhum POST.
- **e** link de login que redireciona para `externo.test`, `action` para `https://externo.test`, `action` `http://`,
  URL fora da lista → `login_refused_origin`, **cofre não chamado**, nenhum POST em `externo.test`, nenhum pedido `http`.
- **f** reCAPTCHA → bloqueado antes do cofre; 2FA após a senha → bloqueado, código de verificação nunca enviado.
- Senha errada → `login_failed`. Nenhum pedido a carrinho, checkout ou "sair".
- **g** vazamento: stdout/stderr do processo de teste (descritores 1 e 2 capturados em arquivo), log do Chromium,
  resultados e eventos, log de chamadas do `bw` falso, todos os arquivos do perfil do navegador após fechar, e
  varredura contínua de `/proc/*/cmdline` e `/proc/*/environ` (a cada 20 ms) — senha bruta e codificada em URL não
  aparecem em nenhum. Controle positivo: o monitor detecta um valor-canário colocado no argv de um processo filho.
- **h** pesquisa por item (`item_research.research`) com infostore (três produtos: sem credencial, CAPTCHA,
  redirecionamento externo) e truedata (preço público): a oferta da truedata é encontrada, os três eventos `login`
  da infostore são registrados (`login_no_credential`, `login_blocked_captcha_2fa`, `login_refused_origin`), além de
  `open/blocked`; o cofre foi consultado uma vez (só no caso sem credencial).

`check --dominio` (cofre fictício): host exato entrega `usuário\0senha` pela entrada padrão; maiúsculas e ponto final
normalizados; subdomínio; sem item → 3 sem executar o consumidor (inclui item sem prefixo "Loja ·", URI http, item
fora da organização, host parecido); ambíguo → 4; URL em vez de host → erro; `--dominio` com `--item` → erro; ambiente
do consumidor sem variáveis do cofre; modo `--item` continua funcionando.

## 3. Lacunas e o que não foi testado em navegador real

- **Nada foi testado no Chrome do Victor (9322) nem com lojas reais.** Lojas reais podem: montar o login por
  JavaScript sem `<form>` (aqui vira `login_failed`), usar campo `type=email` (a validação nativa recusa usuário sem
  e-mail; usar o e-mail cadastrado), abrir o login em janela/iframe de outro domínio (vira recusa), exigir clique em
  "Continuar" entre usuário e senha (login em duas telas: não suportado nesta fase → `login_failed`).
- Detecção por texto/caminho é heurística (português e inglês); páginas que escondem o preço sem dizer "login" passam
  como `login_not_needed` e seguem o fluxo normal (sem preço).
- Só a página do produto. Busca de catálogo (`catalog_search`) que exija login não está coberta.
- O login só entra quando o **provedor de extração devolve conteúdo sem preço** ou falha; se o provedor trouxer preço
  público, nada muda.
- Chrome pessoal: o gerenciador de senhas do Chrome do Victor pode oferecer "Salvar senha?" após o envio. Na fase 3,
  desligar `credentials_enable_service` no perfil de pesquisa ou aceitar o aviso conscientemente.
- Cada login chama o cofre (um `bw login` por loja); muitas lojas seguidas podem bater no limite temporário de logins do
  Vaultwarden (sai como `login_failed`). A sessão da loja fica nos cookies do Chrome, então o cofre só é usado de novo
  quando a sessão expira.
- Tempo: cada login soma ~2–10 s mais o `bw login`, dentro do limite de 535 s do serviço; não medido em produção.
- O serviço `ceea-pesquisa@` roda com `PrivateTmp`/`NoNewPrivileges`; o `check` usa `/dev/shm` e o túnel local do
  `run` (127.0.0.1:1055). Não verificado dentro da unidade real.
- Eventos `login` ainda não aparecem no Site (ver seção 1).
- Produção (CT 104) está atrás desta branch: `pesquisa-adaptativa` ainda não foi instalada (diferenças reais em
  `item_research.py`, `store_browser.py`, `pesquisa-publica.py`).

## 4. Mapa de dependências dos scripts antigos (CT 104, somente leitura, 07/12/2026)

Pasta `/usr/local/lib/ceea-browser/` (todos de 03/12, root):

| Script | O que faz | Quem chama |
|---|---|---|
| `preencher-windows.py` | Preenche um campo (`#<argv1>`) na aba `https://tecmasternet.com/minhaconta/` do Chrome na **9322**, com o valor da entrada padrão **embutido num `Runtime.evaluate`** (aiohttp). | Nenhuma unidade systemd, cron, `/usr/local/bin`, `/opt/ceea-hermes`, `/opt/ceea-compras` ou configuração do Hermes encontrada. Só citado em `docs/modulos/compras/PESQUISA-CHROME-WINDOWS.md` e no histórico de conversas do Hermes (`state.db`, caches). Uso manual. |
| `preencher.py` | Igual, mas na porta **9291** (Chromium local do CT 104). | Nenhum chamador encontrado; uso manual com `session`. |
| `session` | x11vnc 5991 + `view.py` + Chromium 9291 com perfil `~/tecmasternet` em `--app=https://tecmasternet.com/minhaconta/`. | `ceea-browser-assistido.service` (User `ceea-browser`, xvfb-run, `RuntimeMaxSec=7200`): **static** (sem `[Install]`) e **inactive** — só inicia manualmente. |
| `view.py` | Proxy noVNC na 6091 restrito ao usuário Tailscale do Victor. | `session`. |
| `abrir-hermes` | Se a 9322 não responde, `ssh Victor@10.0.0.59 abrir-hermes`. | `ceea-pesquisa@.service.d/96-abrir-hermes.conf` (`ExecStartPre=-+…`, falha ignorada). Mantido. |

Portas 9291, 6091 e 5991 sem processo escutando no momento da leitura. No repositório, nenhum código importa esses
scripts. **Atalho de inicialização do Windows e script `abrir-hermes` do Windows: não verificado** (ficam no PC do
Victor, fora do escopo desta fase). O login sob demanda **não depende** de nenhum desses scripts e nenhum foi removido.
Com o login genérico aprovado, `preencher-windows.py`/`preencher.py` (que põem o valor dentro do código avaliado)
podem ser aposentados numa fase posterior, depois de confirmar que ninguém os usa à mão.

Boot do Windows (requisito 1): documentado como desejado — o Chrome de pesquisa abre sem site nenhum; não alterado.

## 5. Como reverter

- Nada foi instalado; reverter é descartar a branch ou o commit: `git revert <sha>` (ou não integrar a branch).
- Em produção, depois de instalado: tirar `CEEA_LOGIN_SOB_DEMANDA=1` do drop-in desliga o login sem tirar código
  (comportamento volta ao anterior). Para remover de vez: restaurar os backups de `/opt/ceea-hermes` e
  `/opt/hermes-vw/check` guardados em `/root/ceea-backups/` antes da instalação.

## 6. Ponto de aprovação antes do piloto real (fase 3)

Aprovação pedida ao Victor antes de qualquer passo abaixo:

1. Aprovar o desenho e o `check.diff` (`--dominio`, `--campo login`, saídas 3/4).
2. Cadastrar no Vaultwarden, coleção Hermes, **uma** loja piloto: item Login "Loja · <domínio>", URI `https://<domínio>`
   (feito pelo Victor; o agente não vê nem pede a senha).
3. Escolher a loja piloto (sugestão: tecmasternet.com, que já motivou os scripts antigos) e aceitar as lacunas da seção 3.

Ordem segura de instalação no CT 104 (pelo coordenador, com backup em `/root/ceea-backups/`):

1. Instalar primeiro a base `codex/pesquisa-adaptativa` já aprovada (produção está atrás dela) e validar.
2. Backup e troca de `/opt/hermes-vw/check` pela versão com `--dominio`; testar só
   `run --dominio <loja piloto>` **sem `--campo`** (responde "Login encontrado" ou saída 3), sem consumidor.
3. Copiar `store_login.py`, `store_browser.py`, `item_research.py`, `pesquisa-publica.py` para `/opt/ceea-hermes`
   com o login **desligado**; rodar uma pesquisa normal para confirmar que nada mudou.
4. No perfil do Chrome de pesquisa (Windows), desligar o salvamento de senhas.
5. Ligar `Environment=CEEA_LOGIN_SOB_DEMANDA=1` num drop-in do `ceea-pesquisa@` (só reinicia a unidade sob demanda,
   sem tocar na ponte nem no WhatsApp) e pesquisar **um** item da loja piloto, acompanhando os eventos e o motivo.
6. Conferir que nenhum pedido foi a carrinho/checkout e que o journal não contém a senha; só então ampliar para outras
   lojas cadastradas. Mostrar o estágio "login" no Site/ponte é uma mudança à parte.

## 7. Fase 3 — execução de 07/12/2026 (parou na etapa B)

Autorização do Victor repassada pelo coordenador: piloto real no Chrome 9322 e, se passasse, ativação.

### Antes do piloto

- Checagem prévia do Chrome (`browser_check.py`, feita por outro agente na `pesquisa-adaptativa`): revisada,
  `test_browser_check` 7/7 OK, commit `bf494a5` em `codex/pesquisa-adaptativa`, trazida para esta branch pelo merge
  `61220f6`. Suíte completa depois do merge: `integrations/hermes` 51 testes OK (com navegador headless), 41 OK +
  10 pulados sem navegador; `integrations/hermes-vw` 8 OK.

### Etapa A — preparação (só leitura no CT 104)

- `/opt/ceea-hermes` = `main` (13cc8c8) em `amazon_browser`, `catalog_search`, `google_browser`, `item_research`,
  `product_match` e `store_browser` (iguais ignorando CR). **Única diferença local: `pesquisa-publica.py` usa
  `model = "gpt-6.2-astra"`** (a `main` e esta branch usam `gpt-6.2-sol`). Ao instalar, preservar `astra`.
  `store_popups.py`, `browser_check.py` e `store_login.py` não existem em produção.
- Unidade `ceea-pesquisa@`: `User=agente`, `NoNewPrivileges`, `PrivateTmp`, `UMask=0077`, `RuntimeMaxSec=535`,
  drop-ins 90-tinyfish, 95-hermes-chrome (`BROWSER_CDP_URL`/`BU_CDP_URL` = 9322) e 96-abrir-hermes. O `run`
  (dono `agente`) só abre um túnel local para 127.0.0.1:1055 (tailscaled) e chama `/opt/hermes-vw/check`, que usa
  `/dev/shm` e lê `/etc/vaultwarden-agents/hermes.json` (root:agente 0640). Nada disso depende de privilégio
  novo ou do `/tmp` compartilhado: **o serviço deve conseguir rodar o `run`** (não testado dentro da unidade).
- Cofre (`run --buscar`, só nomes/UUID): **nenhum item "Loja · …"**. Existe um login chamado
  **`tecmasternet.com`** (sem o prefixo). Com o `check --dominio` atual, a Tecmasternet daria
  `login_no_credential`. Não criei nem alterei itens. Decisão pendente: o Victor renomeia o item para
  "Loja · tecmasternet.com" (e confere a URI `https://tecmasternet.com`), ou aprova o `--dominio` aceitar também
  o nome igual ao domínio.
- **Incompatibilidade com a ponte em produção:** `/opt/ceea-compras/bridge/hermes-research.mjs` é o da `main`,
  que não conhece `retryableFailure`. A `pesquisa-adaptativa` (e a checagem prévia) devolve falhas como resposta
  vazia com `retryableFailure:true`; a ponte atual leria isso como pesquisa concluída sem oferta, em vez de erro
  repetível (a produção atual lança erro). Instalar a `pesquisa-adaptativa` no Hermes exige atualizar junto a ponte
  (reinício do `ceea-compras-operacional`) e o Site (eventos), o que esta ordem não autoriza. Isso bloqueia a
  etapa C como foi descrita, mesmo que o piloto passe.

### Etapa B — piloto: não executado

- O túnel `ceea-hermes-chrome.service` está ativo (ssh escutando em 127.0.0.1:9322), mas o Chrome do Windows não
  responde: `GET /json/version` → "Empty reply from server" em 16:58 e em três tentativas 16:59:04–16:59:48.
  Conforme a ordem, não chamei o `abrir-hermes` nem acessei o PC do Victor. **Parei aqui.**
- Nada foi copiado para o CT 104; nenhuma aba aberta; nenhum processo deixado; cofre usado só para listar nomes.

### Para retomar

1. Victor abre o Chrome de pesquisa (9322 responde com `webSocketDebuggerUrl`).
2. Resolver o nome do item da Tecmasternet (acima).
3. Decidir a ativação: (a) Hermes + ponte + Site juntos pelo coordenador, ou (b) instalar em produção só o login
   sobre os arquivos atuais da `main`, sem `pesquisa-adaptativa` (precisa de variante e testes próprios).
4. Piloto em `/opt/ceea-hermes-piloto` com `VAULT_COMMAND` apontando para um `run-piloto` que chama o `check`
   novo, via `systemd-run` com as mesmas propriedades da unidade.

## 8. Fase 3 retomada — etapas 1 e 2 (07/12/2026)

O Victor respondeu SIM às três decisões. Só as etapas 1 e 2 foram feitas; a publicação (pesquisador + ponte +
Site) fica com o coordenador.

### Etapa 1 — cofre pela origem exata (commit e93e2a8)

- `check --dominio <host>`: entre os logins da organização (tipo Login, não excluídos), escolhe o item que tem uma
  URI cuja origem é exatamente `https://<host>` (porta 443 implícita ou explícita; caminho ignorado). **O nome do
  item não importa.** Subdomínio, domínio pai, `http`, outra porta, URI sem esquema, item pessoal (sem organização)
  e nota segura não casam. Nenhum → saída 3 (`login_no_credential`); mais de um → saída 4
  (`login_ambiguous_credential`, nada é preenchido).
- `store_login.py`: o host usado no cofre é o da página de login aberta (não o domínio da lista). A página, o
  `action` do formulário e o `formaction` do botão precisam ter **a mesma origem exata** (https, mesmo host, porta
  443, sem usuário na URL); senão `login_refused_origin`. O preenchedor confere a origem de novo antes de digitar.
  A navegação antes e depois do login continua limitada às lojas da lista.
- Testes: `integrations/hermes` 53 OK com Chrome (`OK (skipped=11)` sem Chrome); `test_check_dominio.py` 9 OK.
  Avisos `ResourceWarning` só em `test_browser_check.py` (anterior, vindo da `pesquisa-adaptativa`).
- Cofre real: `run-piloto --dominio tecmasternet.com --campo login` com um consumidor que só confere "não vazio"
  → rc 0 (o item `tecmasternet.com` casou pela URI; valor nunca lido nem impresso).

### Etapa 2 — piloto real (CT 104, sem tocar a produção)

Montagem: `/opt/ceea-hermes-piloto` (cópia da branch com `model = "gpt-6.2-astra"` preservado;
`VAULT_COMMAND` → `vw/run-piloto`, cópia do `run` que chama `vw/check-piloto`). `rodar <executor|login> <rótulo>`
usa `systemd-run` com as mesmas propriedades da unidade `ceea-pesquisa@` (User=agente, NoNewPrivileges,
PrivateTmp, UMask=0077, RuntimeMaxSec=535, credencial TinyFish, CDP 9322) e `CEEA_LOGIN_SOB_DEMANDA=1`.
`/opt/hermes-vw/check` não foi trocado. Pedidos fictícios direto no executor; nenhum registro do Site.
`abrir-hermes` chamado uma vez (22:06:55 UTC, rc 0); 9322 respondeu Chrome/158.

| Cenário | Loja / página | Código | Preço |
|---|---|---|---|
| 1 — loja com login | Tecmasternet, toner HP Q2612A compatível Profit (página do produto) | `login_not_needed` | R$ 39,00 (3x R$ 13,00) / Pix R$ 35,88, fora de estoque |
| 1 — página da conta | `https://tecmasternet.com/minhaconta/` | `login_blocked_captcha_2fa` (reCAPTCHA no formulário) | — |
| 2 — preço público | Truedata, Mini Teclado Multimídia USB Slim Leon K-10 | `login_not_needed` | R$ 69,90 cartão / R$ 62,91 Pix |
| 3 — sem credencial | `https://www.truedata.com.br/account/login/` | `login_no_credential` | — (pesquisa segue; o produto da mesma loja saiu com preço no cenário 2) |

- Cenário 1 **não deu `login_ok`/`session_reused`**: a Tecmasternet mostra preço sem login e o formulário de
  login tem reCAPTCHA, então o código para antes do cofre (correto pela regra). Nenhuma loja da lista esconde preço
  (conferido com curl: infostore, truedata, lojasqueiroz, cocil, disbralam, tecmasternet). Disbralam também tem
  reCAPTCHA no login.
- Tentativa intermediária do cenário 3 em `https://www.infostore.com.br/minha-conta/` → `login_failed`
  (diagnóstico sem cofre: `/account` redireciona a `/login`, tela de login em JavaScript sem campo de senha
  clássico). Cocil `/my-account/login` idem. Ambas ficam como "login não suportado"; a pesquisa pública segue.
- Varredura do segredo (consumidor do próprio cofre, só contagens): journal das unidades `ceea-piloto-*`, journal
  geral desde 21:00, arquivos do piloto, saídas JSON dos cenários, listagem de `/tmp`, e o `git log -p` da branch
  → **0 ocorrências** de senha e de usuário. Por desenho, a senha só passa por pipe (cofre → preenchedor →
  `Input.insertText`); argv do preenchedor tem só `--ws` e `--dominio`.
- Fim: abas do Chrome iguais às de antes (só as do Victor/extensões); nenhuma unidade `ceea-piloto-*` nem processo
  restante. Ficam em `/opt/ceea-hermes-piloto` os arquivos do piloto e `diag-login.py` (diagnóstico sem cofre).

**Resultado: piloto NÃO PASSOU** pelo critério combinado (cenário 1 sem `login_ok`/`session_reused`). Não é
defeito de código: falta uma loja real que exija login sem CAPTCHA. Caminhos: o Victor entra manualmente na
Tecmasternet no Chrome de pesquisa e repetimos o cenário 1 esperando `session_reused`, ou indicar outra loja com
preço só para cliente logado.
