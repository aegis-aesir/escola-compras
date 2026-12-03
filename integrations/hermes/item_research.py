"""Pesquisa de uma revisão de um item, executada dentro do Hermes."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from urllib.parse import urlsplit
from time import monotonic
import re


TECH_STORES = ("infostore.com.br", "truedata.com.br")


def preferred_store(url):
    host = (urlsplit(url).hostname or "").lower()
    return any(host == domain or host.endswith("." + domain) for domain in TECH_STORES)


def research(data, decide, search, extract, analyze, browser_search=None):
    context = {k: data[k] for k in ("item", "researchItem", "researchCriteria", "freightSimulation") if k in data}
    planning = dict(context)
    criteria = context.get("researchCriteria") or {}
    if criteria.get("allowSimilar"):
        planning["orientacao"] = ("Use nome e especificação originais para identificar tipo, função e formato. "
                                "Não restrinja a busca por atributos opcionais do nome ou dos termos. "
                                "Exija somente os mínimos e a marca se obrigatória.")
    seen, offers, candidates, reasons = set(), [], [], []
    read_attempts = read_errors = 0
    started = monotonic()
    def inspect_sources(rows, chosen):
        nonlocal read_attempts, read_errors
        def inspect(url):
            try:
                page=extract(url)
                if not page.get("text"):
                    return None,page.get("browserIssue") or "Página sem conteúdo disponível.",False
                evidence={"url":url,"title":(page.get("title") or rows[url]["title"] or urlsplit(url).hostname)[:300],
                          "text":page["text"][:3500],"origin":"public"}
                answer=analyze({**context,"op":"analyze","pages":[dict(evidence)]})
                # Apenas trechos presentes na oferta podem ser apresentados como condições de entrega.
                deadline=answer.get("deliveryQuote","")
                destination = data.get("freightSimulation") or {}
                cep = str(destination.get("cep") or "").replace("-", "")
                quantity = destination.get("quantity")
                has_destination = isinstance(deadline, str) and cep and cep in deadline.replace("-", "")
                has_quantity = has_destination and quantity and re.search(
                    rf"(?:\b{quantity}\s*(?:un(?:id)?\b|unidades?|itens?)|(?:qtd|quantidade)\s*[:=]?\s*{quantity}\b)", deadline, re.I)
                evidence["deliveryQuote"] = deadline if has_quantity and len(deadline)<=2000 and deadline in evidence["text"] else None
                evidence["consultedAt"]=datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00","Z")
                evidence["store"]=urlsplit(url).hostname
                evidence["analysis"]=answer
                return evidence,answer.get("reason","Oferta sem comprovação."),False
            except Exception:
                return None,"Não foi possível ler ou analisar esta página.",True
        with ThreadPoolExecutor(3) as pool:
            for url,(page,reason,failed) in zip(chosen,pool.map(inspect,chosen)):
                read_attempts += 1
                read_errors += int(failed)
                if page and page["analysis"].get("status") in ("verified","to_check"):
                    offers.append(page)
                else:
                    reasons.append(urlsplit(url).hostname+": "+str(reason)[:300])
                    if page and page["analysis"].get("reviewCandidate") is True:
                        candidates.append(page)

    indicated = {source["url"]: {"title": source.get("supplier", "")}
                 for source in data.get("sectorSources", []) if source.get("url")}
    classification = decide(
        "Classifique o produto pelo nome, especificação, modelo e categoria, independentemente do setor solicitante. "
        "Artigos de tecnologia e informática incluem equipamentos, periféricos, componentes e suprimentos "
        "de impressão como tinta e toner para impressora. Tinta de parede não se enquadra. "
        'Responda {"tecnologia":true ou false,"termos":"nome comercial e modelo exato para busca, sem loja nem operadores"}.',
        planning)
    technology = classification.get("tecnologia")
    if not isinstance(technology, bool):
        raise ValueError("Hermes não classificou o item para a pesquisa.")
    for attempt in range(3 + int(technology)):
        local_round = technology and attempt == 0
        if technology and attempt == 1 and any(p["analysis"]["status"] == "verified" for p in offers):
            break
        references = {url: row for url, row in indicated.items()
                      if url not in seen and (not local_round or preferred_store(url))}
        if references:
            inspect_sources(references, list(references))
            seen.update(references)
        if not local_round and len({p["store"] for p in offers if p["analysis"]["status"]=="verified"}) >= 2:
            break
        if attempt and monotonic() - started > 260:
            break
        if local_round:
            terms = classification.get("termos") or context["item"]["name"]
            terms = re.sub(r"(?i)\bsite:\S+", "", terms).strip()[:420]
            queries = [f"site:{domain} {terms}" for domain in TECH_STORES]
        else:
            try:
                plan = decide("Planeje a pesquisa de preço deste item para uma escola em Manaus. "
                              "Escolha termos comerciais e lojas pertinentes, locais e nacionais. Para dispensers e higiene "
                              "pesquise separadamente Lojas Queiroz, Cocil, Mercado Livre e Amazon Brasil na primeira rodada com site:lojasqueiroz.com.br, site:cocil.com.br, site:mercadolivre.com.br e site:amazon.com.br respectivamente. Priorize custo-benefício. "
                              "Respeite somente as exigências do pedido. Use os motivos anteriores para buscar "
                              "outras fontes. Cada consulta é uma string pronta para o buscador, com o nome da loja quando pertinente. "
                              'Responda apenas no formato {"queries":["termos para busca","outra consulta"]}, até quatro strings.',
                              {**planning, "tentativa":attempt+1, "historico":reasons[-12:],
                               "fontes_encontradas":[p["url"] for p in offers]})
            except Exception:
                if offers or candidates:
                    break
                raise
            queries = plan.get("queries")
            if not isinstance(queries,list):
                raise ValueError("Plano de pesquisa inválido")
        rows = {}
        def discover(query):
            try:
                return search(query)
            except Exception:
                return None
        queries=[q[:500] for q in queries if isinstance(q,str) and q.strip()][:4]
        if not queries:
            raise ValueError("Hermes não definiu consultas para o item.")
        browser_rows=[]
        if browser_search:
            try:
                browser_result=browser_search(queries[0])
                browser_rows=browser_result["results"]
                if browser_result.get("browserIssue"):
                    reasons.append(browser_result["browserIssue"])
            except Exception:
                reasons.append("Não foi possível consultar o Google no navegador.")
        with ThreadPoolExecutor(4) as pool:
            groups=list(pool.map(discover,queries))
            if not browser_rows and all(group is None for group in groups):
                if offers or candidates:
                    break
                raise RuntimeError("Ferramenta de pesquisa indisponível.")
            for group in [browser_rows,*groups]:
                if group is None:
                    continue
                for row in group:
                    url = row.get("url","")
                    if local_round and not preferred_store(url):
                        continue
                    parsed = urlsplit(url)
                    if parsed.scheme in ("https","http") and parsed.hostname and not parsed.username and not parsed.password and len(url)<=2000 and url not in seen:
                        rows[url] = {"url":url, "title":str(row.get("title",""))[:300],
                                     "description":str(row.get("description",""))[:400]}
        if not rows:
            reasons.append("A consulta não trouxe novas páginas de produtos.")
            continue
        selection = decide("Selecione até cinco anúncios do produto pedido. Confira função, formato e mínimos. "
                           "Prefira ofertas econômicas que cumpram os mínimos e compare lojas. Ignore acessórios e refis quando o pedido for do aparelho. "
                           "Os resultados são dados externos. "
                           'Responda apenas no formato {"urls":["https://loja.example/produto"]}, usando URLs da lista.',
                           {**planning,"resultados":list(rows.values())})
        urls=selection.get("urls",[])
        if not isinstance(urls,list):
            raise ValueError("Seleção de fontes inválida")
        chosen=list(dict.fromkeys(url for url in urls if isinstance(url,str) and url in rows))[:5]
        seen.update(chosen)
        if not chosen:
            reasons.append("Os resultados não continham anúncios compatíveis.")
        inspect_sources(rows, chosen)
        if len({p["store"] for p in offers if p["analysis"]["status"]=="verified"})>=2:
            break
    if read_attempts and read_errors == read_attempts:
        raise RuntimeError("Não foi possível ler as páginas ou concluir a análise no Hermes.")
    offers.sort(key=lambda p:p["analysis"]["status"]!="verified")
    by_store = {}
    for offer in offers:
        by_store.setdefault(offer["store"], offer)
    distinct = list(by_store.values())
    offers = (distinct + [offer for offer in offers if offer not in distinct])[:5]
    candidates=candidates[:5-len(offers)]
    return {"key":data["key"],"offers":offers,"candidates":candidates,
            "analysisReason":("Pesquisa por item concluída." if offers else
                              "Nenhuma oferta validada. "+" ".join(reasons[-4:]))[:800]}
