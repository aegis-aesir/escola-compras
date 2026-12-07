# Pesquisa no Chrome do Victor (Windows-11-Work) — Fase 0, diagnóstico

Levantamento só de leitura em 05/12/2026 (CT 104 e Proxmox). Nada foi alterado.

## Caminho atual

```
Site (Cloudflare)  --fila assinada-->  ponte ceea-compras-operacional (CT 104, /opt/ceea-compras/bridge)
   ponte  --socket /run/ceea-pesquisa.sock (limite 535 s)-->  ceea-pesquisa@.service (usuário agente)
      ExecStartPre=-+/usr/local/lib/ceea-browser/abrir-hermes      (falha ignorada pelo "-")
         1. curl 127.0.0.1:9322/json/version (2 s)
         2. se não responde: ssh Victor@10.0.0.59 "abrir-hermes" (chave /etc/ceea-hermes-chrome/key,
            known_hosts fixo, ConnectTimeout 4 s) -> script do lado Windows abre o Chrome
         3. espera até 10 s pelo /json/version
      ExecStart=/opt/ceea-hermes/pesquisa-publica (python -I pesquisa-publica.py)
         browser_exec (Hermes tools/browser_use_cli.py) usa BU_CDP_URL / BROWSER_CDP_URL = http://127.0.0.1:9322
            127.0.0.1:9322 no CT 104 = túnel ceea-hermes-chrome.service
               ssh -N -L 127.0.0.1:9322:127.0.0.1:9322 Victor@10.0.0.59 (Restart=always, 15 s)
                  Chrome no Windows com depuração remota em 127.0.0.1:9322
```

- Busca Google (google_browser.py), catálogo das lojas (catalog_search.py), ofertas de lojas (store_browser.py) e Amazon (amazon_browser.py) passam todos pelo browser_exec. Leitura simples de páginas usa TinyFish (credencial cifrada do systemd).
- A porta 9322 do Windows **não** está exposta na rede: 10.0.0.59:9222 e :9322 recusam conexão vinda do CT 104. O acesso é só pelo túnel SSH com chave. A porta 22 do Windows responde na LAN (10.0.0.0/22); a regra de firewall do Windows e se ela aceita senha **não foram verificadas** (exige acesso ao Windows).
- O script `abrir-hermes` do Windows, o perfil do Chrome usado e o atalho de inicialização **não foram lidos**: a chave do CT 104 executa esse comando ao conectar, e rodá-lo abriria o Chrome no PC do Victor.
- Atenção: o mesmo Chrome da 9322 é chamado de "Chrome institucional" e o CT 104 tem `/usr/local/lib/ceea-browser/preencher-windows.py`, que preenche campos de login de tecmasternet.com por CDP nesse Chrome. Indício de que o perfil **não é dedicado à pesquisa** (pode ter sessão logada). A Fase 1 exige perfil dedicado.

## O que acontece hoje com o Chrome fora do ar

Observado no journal de 05/12 (VM desligada até ~04:22 UTC):

| Momento | O que ocorre |
|---|---|
| 0 s | ponte entrega a tarefa ao socket |
| ~1,5 s | `abrir-hermes`: `ssh: connect to host 10.0.0.59 port 22: No route to host` (falha ignorada) |
| ~4,5 s | pesquisa: `Failed to resolve CDP endpoint http://127.0.0.1:9322 ... Connection refused` |
| ~36 s | pesquisa termina com `retryableFailure` (continua tentando as etapas seguintes, cada uma falhando) |
| ponte | devolve `outcome:'error'`, motivo "A pesquisa não pôde ser concluída nesta execução." |
| Site | `maxAttempts = 3`, nova tentativa em 2 min e depois 4 min; só na 3ª vira `failed` (~7 min no total) |

O que cada pessoa vê:
- Master/ADM: em "Detalhes da pesquisa", códigos genéricos ("Consulta indisponível", "Falha") por etapa, sem dizer que é o navegador do Windows.
- Demais perfis: "Conferir critérios e fontes ou registrar uma referência", sem causa.
- A mensagem técnica real (CDP recusado / sem rota) fica só no journal do CT 104.
- O túnel fica reiniciando a cada 15 s enquanto a VM está desligada (contador 167 em 05/12).

Estado em 05/12 ~04:26 UTC: VM 101 **ligada**, túnel conectado, mas o Chrome não escuta na 9322 (`Empty reply from server`). A próxima pesquisa chamaria `abrir-hermes` no Windows.

## Pontos de falha

1. VM 101 desligada / sem rede → SSH "No route to host" (túnel e abrir-hermes).
2. Windows ligado sem sshd → "Connection refused" na 22.
3. Chrome de pesquisa fechado ou sem `--remote-debugging-port=9322` → túnel sobe, CDP com resposta vazia.
4. Script `abrir-hermes` do Windows falha ou demora mais de 10 s → pesquisa segue sem navegador.
5. Chave/known_hosts trocados no Windows → SSH recusa (BatchMode, sem pergunta).
6. Loja bloqueia/captcha, sem preço, seletor não encontrado, tempo esgotado → hoje viram códigos genéricos sem URL nem captura.
7. Limite do serviço (535 s) e da ponte → `timeout`.
8. Falha do navegador gasta as 3 tentativas do Site (~7 min) antes de ficar visível como falha.

## Próximo passo (Fase 1)

Checagem prévia de 2–3 s do CDP antes de qualquer etapa; se indisponível, devolver em segundos uma falha específica `browser_unavailable` com a mensagem "Navegador do Windows-11-Work indisponível (10.0.0.59). Ligue a VM ou abra o Chrome de pesquisa", sem consumir as tentativas normais; atalho do Windows para Chrome com perfil dedicado; regra de firewall da porta 22 restrita ao CT 104.
