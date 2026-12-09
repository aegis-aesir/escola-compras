# Validação do preço público da Cocil — 09/12/2026

O checkpoint do run 340 (`6be62a5`) tem o protótipo e caches de Python, sem patch do leitor. A homologação anterior (`61b60eb`) comprova a descoberta da ficha e a necessidade de verificar o volume. O Site público estava na versão 128, aplicação `2026.12.09.2`, SHA `206948ddb95f531b69f4460999863909cd78e61a`, publicação `appgdep_6b19a5f9391c8191af7d01e215c3be52`.

No CT 104, `catalog_search.py`, `item_research.py` e `store_browser.py` correspondiam à release `2026.12.04.5` (`afb2b7d`, finais de linha Unix). `pesquisa-publica.py` dessa instalação usava GPT-6.2 Sol. O teste antes do patch usou a identidade do serviço (usuário `agente`, grupo suplementar `compras-pesquisa`) e devolveu “Os resultados não continham anúncios compatíveis”.

## Resultado do piloto

Tarefa fictícia `cocil-piloto-isolado-20261209`, revisão `piloto-cocil`. Uma lata Glasu semibrilho branco neve de 18 L, similares desativados, somente Cocil. A entrada continha descrição e critérios, sem URL de anúncio nem preço. A execução passou por `ponte-operacional.mjs --check`, usando cópia local da ponte, socket e executor isolados no CT 104. O Chrome de pesquisa, o catálogo, a ficha e a análise Hermes foram reais.

- Leitor `cocil-dom`, com o título da ficha e o preço principal visível no bloco da mesma oferta.
- Preço literal **R$ 389,90**, valor da análise **389,90 BRL**.
- A conferir. A ficha identifica marca, cor, acabamento e volume, mas não explicita a unidade comercial como uma lata. Frete `not_shown`, sem valor.
- Três fichas negativas reais ficaram em `needs_review`, sem valor aceito ou candidato. Branco neve 3,6 L, marfim 18 L e branco gelo 18 L. A regressão sem preço usa Markdown com economia e preço de relacionado e exige motivo de pendência.
- O piloto usou tarefas em memória. Não houve gravação de pedido, carrinho, login, contato ou WhatsApp.

[Ficha pública descoberta na pesquisa](https://www.cocil.com.br/tintas-e-acessorios/glasurit-acrilico-semi-brilho/tinta-acrilica-glasurit-semibrilho-branco-neve-18l)

## Publicação e reversão

Candidata `2026.12.09.3`, derivada da versão 128 sem mudança de projeto, domínio, audiência ou armazenamento. Sem migração. A entrega do Site reaproveita o motivo já retornado pela integração e o mostra no detalhe para Master e ADM.

No CT 104, o conjunto testado inclui o leitor, o executor, a pesquisa por item e as dependências de catálogo, correspondência, avisos e checagem prévia da base `.2`. O catálogo adaptativo já consta na base da versão do Site e é necessário para descobrir a ficha sem URL. As diferenças de diagnóstico da Amazon e do Google não fazem parte da correção da Cocil. Fazer backup dos arquivos afetados antes de instalar e manter separados a ponte, o gateway WhatsApp, as interfaces de login e o carrinho. Usar o mesmo `--check` para verificar em produção, com novo identificador fictício. Na reversão, restaurar os arquivos cobertos pelo backup e remover só os adicionados por essa instalação. No Sites, a versão 128 é o ponto de retorno.
