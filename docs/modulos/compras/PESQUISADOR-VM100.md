# Pesquisador público do Hermes na VM 100

A pesquisa pública usa o perfil `pesquisador` em `hermes-agents` (`10.0.2.119`). A ponte de Compras e a fila continuam no CT 104. O CT chama o pesquisador por SSH na porta privada 2224. O endereço de origem autorizado é `10.0.1.27`.

## Instalação isolada

1. Na VM 100, usar a conta de serviço `ceea-pesquisa`, com senha bloqueada e diretório pessoal vazio, de propriedade de root, em `/var/lib/ceea-pesquisador-ssh`. Instalar `sshd_config` e `resolv.conf` em `/etc/ceea-pesquisador`. Instalar as unidades de `integrations/hermes/transporte/vm100` em `/etc/systemd/system`.
2. No CT 104, gerar uma chave Ed25519 exclusiva em `/etc/ceea-pesquisador-ct104/id_ed25519`. O diretório deve ser propriedade de root, grupo `agente` e modo `0750`. A chave privada deve ficar com `agente` e modo `0600`. Na VM, registrar apenas a chave pública no arquivo `/etc/ceea-pesquisador/authorized_keys`, de propriedade de root e modo `0644`, com as opções `restrict,from="10.0.1.27"`. No CT, gravar em `known_hosts` a chave Ed25519 da VM obtida pelo console do Proxmox, com o identificador `[10.0.2.119]:2224`.
3. Instalar em `/opt/ceea-pesquisador`, na VM, `pesquisa-publica.py`, `browser_check.py`, `item_research.py`, `product_match.py`, `catalog_search.py`, `store_browser.py`, `store_popups.py`, `amazon_browser.py`, `google_browser.py`, `analysisInstructions.txt` e `transporte/solicitar.py` (modo executável). Manter esses arquivos sob administração de root. Os arquivos Python e as unidades devem usar finais de linha Unix.
4. O Operacional provisiona o grant institucional de `openai-codex` diretamente no perfil `pesquisador`. O serviço monta o perfil pesquisador e os arquivos de execução do Hermes. Os diretórios de outros perfis, o armazenamento global de autenticação do Hermes e a configuração pessoal do Codex ficam fora dessa montagem. O Chromium inicia com dados de navegação próprios e CDP no loopback. A pesquisa pública segue sem login em lojas. A VM usa o DNS DHCP da interface eth0 apenas nas duas unidades de pesquisa e navegador.
5. Validar com `sshd -t -f /etc/ceea-pesquisador/sshd_config` e `systemd-analyze verify /etc/systemd/system/ceea-pesquisador*`. Depois de `systemctl daemon-reload`, iniciar `ceea-pesquisador-ssh.socket` e `ceea-pesquisador-browser.service`. O socket SSH aciona o socket privado de pesquisa como dependência. No piloto as unidades são iniciadas sem habilitação no boot.

Se faltarem bibliotecas do Chromium no Debian 12 da VM, os pacotes instalados na homologação foram `libnspr4 libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libxcb1 libxkbcommon0 libasound2 libgbm1 libx11-6 libxext6 libcairo2 libpango-1.0-0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libatspi2.0-0` e suas dependências. A instalação usou o DNS DHCP em uma montagem temporária do processo do APT. A configuração de DNS geral da VM foi preservada.

## Piloto pelo CT 104

Já estão disponíveis o transporte candidato em `/opt/ceea-hermes/solicitar-remoto.py` e a cópia de homologação da ponte em `/opt/ceea-compras/piloto-vm100`. Para remontar a cópia, usar os módulos `.mjs` da instalação ativa e sobrepor somente `ponte-operacional.mjs` e `piloto.mjs` desta entrega naquela pasta. Executar como o mesmo usuário do serviço, com o executável Node mostrado no `ExecStart`:

```bash
runuser -u agente -- /home/agente/.hermes/tools/node-26.12.1-linux-x64/bin/node \
  /opt/ceea-compras/piloto-vm100/ponte-operacional.mjs --pilot
```

O piloto chama `executeJob` e o transporte da ponte. Cria uma tarefa fictícia de um mouse USB com critérios explícitos, sem fontes ou preços fornecidos. Ele termina antes de iniciar polling, heartbeat ou gravação no Site. A saída informa perfil, host, contagens, domínio autorizado, variante e preço comprovado, sem texto de anúncio ou URL completa. Frete sem evidência é informado como `unknown`. A saída deve identificar `pesquisador` em `hermes-agents` e ter `passed:true` com pelo menos uma oferta de preço comprovado. `grant_missing` indica que falta concluir a autorização do provedor no perfil. Uma tentativa de usar outro comando com a mesma chave deve terminar com status 64. Conexões de outras origens são bloqueadas.

## Troca após aprovação e retorno

Habilitar a persistência das duas unidades da VM após aprovação do piloto. No CT 104, validar novamente a cópia do helper local em `/root/ceea-backups/pesquisador-vm100/solicitar.py` com `cmp` antes de trocar. Executar a troca como root no CT 104:

```bash
set -e
cd /opt/ceea-hermes
cmp /root/ceea-backups/pesquisador-vm100/solicitar.py solicitar.py
test -x solicitar-remoto.py
next=$(mktemp .solicitar.XXXXXX)
install -o root -g root -m 0755 solicitar-remoto.py "$next" && mv -T "$next" solicitar.py
```

A troca é por renomeação no mesmo diretório. Cada chamada em andamento mantém seu processo e socket. As chamadas seguintes abrem o novo helper, enquanto a ponte mantém o mesmo PID. Conferir o estado e o horário de início da ponte e rodar o mesmo piloto com `--pilot-active`, que usa o destino ativo e continua isolado da fila. O socket local continua disponível para retorno.

Para voltar, no CT 104:

```bash
set -e
cd /opt/ceea-hermes
next=$(mktemp .solicitar.XXXXXX)
install -o root -g root -m 0755 /root/ceea-backups/pesquisador-vm100/solicitar.py "$next" \
  && mv -T "$next" solicitar.py
```

Manter as unidades da VM ativas até as chamadas remotas em andamento terminarem. Em seguida, a rota de homologação pode ser desligada pelas duas unidades dedicadas da VM. O histórico, a fila e o diretório de resultados da ponte permanecem no CT 104.
