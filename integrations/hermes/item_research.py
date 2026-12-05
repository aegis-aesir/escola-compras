"""Pesquisa de uma revisão de um item, executada dentro do Hermes."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from urllib.parse import urlsplit
from time import monotonic
import re
from threading import Lock


TECH_STORES = ("infostore.com.br", "truedata.com.br")


def preferred_store(url, domains):
    host = (urlsplit(url).hostname or "").lower()
    if host in ("tecmasternet.com.br", "www.tecmasternet.com.br"):
        host = "tecmasternet.com"
    return any(host == domain or host.endswith("." + domain) for domain in domains)


def catalog_terms(description, brand, minimum):
    """Keep each criterion in the query unless its phrase is already present."""
    def normalized(text):
        # Numeric unit spacing varies across catalogs (18 L / 18L, 3,6 L / 3,6L).
        return re.sub(r"(?<=\d)\s+(?=(?:ml|cl|dl|l|kg|mg|g|mm|cm|m)\b)", "", text.casefold())

    query = description
    for part in [brand, *re.split(r"[;\n]", minimum)]:
        phrase = part.strip()
        if phrase and not re.search(r"(?<![\w.,])" + re.escape(normalized(phrase)) + r"(?!\w)", normalized(query)):
            query += " " + phrase
    return query


def research(data, decide, search, extract, analyze, browser_search=None, catalog_search=None):
    criteria = data.get("researchCriteria") or {}
    name = (criteria.get("searchName") or "").strip()
    minimum = (criteria.get("minimumRequirements") or "").strip()
    if not name or not minimum:
        raise ValueError("Preencha a descrição e os requisitos mínimos nos critérios da pesquisa.")
    reference = (criteria.get("brandModel") or "").strip()
    passes = [(reference, False)]
    if criteria.get("allowSimilar"):
        passes.append(("", True))
    results, errors, events = [], [], []
    lock = Lock()
    def observe(stage, code, store=None, similar=False):
        with lock:
            if len(events) >= 200:
                return
            entry = {"stage":stage, "code":code, "round":"similar" if similar else "exact",
                     "at":datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00","Z")}
            if store:
                entry["store"] = store
            events.append(entry)
    for brand, similar in passes:
        item = {k: data["item"][k] for k in ("quantity","unit","category","subscription") if k in data["item"]}
        item.update(name=name, spec=minimum, brand=brand)
        selected = {"searchName":name, "minimumRequirements":minimum, "brandModel":brand,
                    "brandPolicy":"reference" if similar else "required", "allowSimilar":similar,
                    "authorizedSites":criteria.get("authorizedSites")}
        terms = catalog_terms(name, brand, minimum)
        try:
            results.append(research_pass({**data,"item":item,"researchItem":item,"researchCriteria":selected},
                                         decide, search, extract, analyze, browser_search, catalog_search, terms,
                                         lambda stage,code,store=None: observe(stage,code,store,similar)))
        except Exception as exc:
            code = "timeout" if isinstance(exc,TimeoutError) else "unavailable" if isinstance(exc,(OSError,RuntimeError)) else "failed"
            observe("execution",code,similar=similar)
            errors.append("Pesquisa não concluída nesta rodada.")
    if not results:
        return {"key": data["key"], "offers":[], "candidates":[], "researchEvents":events,
                "retryableFailure":True,"analysisReason":"A pesquisa não pôde ser concluída nesta execução."}
    seen = set()
    merged = {"key":data["key"], "researchEvents":events}
    for field in ("offers","candidates"):
        rows = []
        for result in results:
            for row in result[field]:
                if row["url"] not in seen:
                    rows.append(row)
                    seen.add(row["url"])
        merged[field] = rows[:5-len(merged.get("offers",[]))]
    merged["analysisReason"] = ("Oferta encontrada para conferência." if merged["offers"] else
                                "Há candidatos que exigem conferência." if merged["candidates"] else
                                "Nenhuma oferta comprovada nesta execução. Consulte os detalhes da pesquisa.")
    return merged


def research_pass(data, decide, search, extract, analyze, browser_search=None, catalog_search=None, terms=None, observe=lambda *args:None):
    context = {k:data[k] for k in ("item","researchItem","researchCriteria","freightSimulation") if k in data}
    planning = dict(context)
    criteria = context.get("researchCriteria") or {}
    seen, offers, candidates, reasons = set(), [], [], []
    read_attempts = read_errors = 0
    discovery_succeeded = False
    started = monotonic()
    def inspect_sources(rows, chosen):
        nonlocal read_attempts, read_errors
        def inspect(url):
            store = next((d for d in allowed if preferred_store(url,[d])),None)
            stage = "open"
            try:
                page=extract(url)
                if not page.get("text"):
                    issue = page.get("diagnostic")
                    observe("price" if issue=="no_price" else "open",
                            {"blocked":"blocked","no_price":"not_shown"}.get(issue,"unconfirmed"),store)
                    return None,page.get("browserIssue") or "Página sem conteúdo disponível.",False
                evidence={"url":url,"title":(page.get("title") or rows[url]["title"] or urlsplit(url).hostname)[:300],
                          "text":page["text"][:3500],"origin":"public"}
                observe("open","found",store)
                stage = "validation"
                answer=analyze({**context,"op":"analyze","pages":[dict(evidence)]})
                conflict = answer.get("contradictionQuote")
                incompatible = (answer.get("status")=="needs_review" and answer.get("itemMatches") is False
                                and isinstance(conflict,str) and len(conflict.strip())>=5 and conflict in page["text"])
                match_ok = answer.get("status") in ("verified","to_check")
                observe(stage,"verified" if match_ok else "incompatible" if incompatible else "unconfirmed",store)
                price = answer.get("priceQuote")
                price_found = isinstance(price,str) and price.strip() and price in page["text"]
                observe("price","found" if price_found else "unconfirmed",store)
                if data.get("freightSimulation"):
                    freight = answer.get("freight") or {}
                    quote = freight.get("quote")
                    if freight.get("status")=="not_shown":
                        observe("freight","not_shown",store)
                    elif isinstance(quote,str) and quote.strip() and quote in page["text"]:
                        observe("freight","found",store)
                    else:
                        observe("freight","unconfirmed",store)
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
            except Exception as exc:
                observe(stage,"timeout" if isinstance(exc,TimeoutError) else "failed" if stage=="validation" else "unavailable",store)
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
        "Use tinta para tinta de impressora (inclusive kits), informatica para equipamentos, periféricos e componentes, "
        "higiene para dispensers e materiais de higiene e limpeza, outros para o restante. "
        'Responda {"categoria":"tinta|informatica|higiene|outros","termos":"termo curto de catálogo, modelo ou código identificador, sem loja"}.' ,
        planning)
    category = classification.get("categoria")
    marketplaces = ("mercadolivre.com.br", "amazon.com.br")
    routes = {"tinta": [("tecmasternet.com",)], "informatica": [TECH_STORES, marketplaces],
              "higiene": [("lojasqueiroz.com.br", "cocil.com.br", *marketplaces)], "outros": [("disbralam.com.br",), marketplaces]}
    if category not in routes:
        raise ValueError("Hermes não classificou o item para a pesquisa.")
    catalog_domains = {d for route in routes.values() for group in route for d in group}
    rounds = routes[category]
    selected = criteria.get("authorizedSites")
    if not isinstance(selected, list) or not selected or not all(isinstance(site,str) and site in catalog_domains | {"google","maps"} for site in selected):
        raise ValueError("Marque os sites autorizados nos critérios e refaça a pesquisa.")
    allowed = set(selected) & catalog_domains
    if category == "tinta":
        allowed &= {"tecmasternet.com"}
    rounds = [tuple(domain for domain in group if domain in allowed) for group in rounds]
    rounds = [group for group in rounds if group]
    remaining = sorted(allowed - {domain for group in rounds for domain in group})
    if remaining:
        rounds.append(tuple(remaining))
    if "maps" in selected and category != "tinta":
        rounds.append(("google.com",))
    use_google = "google" in selected and category != "tinta"
    indicated = {url:row for url,row in indicated.items() if preferred_store(url,allowed)}
    configured_terms = terms
    terms = terms or classification.get("termos") or context["item"]["name"]
    for attempt in range(len(rounds) + ((1 if configured_terms else 3) if use_google else 0)):
        domains = rounds[attempt] if attempt < len(rounds) else ()
        if attempt and any(p["analysis"]["status"] == "verified" for p in offers):
            break
        restrict_references = category == "tinta" or (category == "informatica" and domains)
        references = {url: row for url, row in indicated.items()
                      if url not in seen and (not restrict_references or preferred_store(url, domains))}
        if references:
            inspect_sources(references, list(references))
            seen.update(references)
        if any(p["analysis"]["status"] == "verified" for p in offers) and (category == "tinta" or not domains):
            break
        if attempt and monotonic() - started > 260:
            break
        if domains:
            queries = list(domains)
        elif configured_terms:
            queries = [configured_terms]
        else:
            try:
                plan = decide("Planeje a pesquisa de preço deste item para uma escola em Manaus. "
                              "Pesquise outras lojas. Os catálogos preferenciais já foram consultados. "
                              "Use termos curtos sem operador site:. Priorize custo-benefício. "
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
                if not domains:
                    return None
                group = catalog_search(query, terms)
                observe("search","found" if group else "empty" if getattr(group,"confirmed_empty",False) else "unconfirmed",
                        "maps" if query=="google.com" else query)
                return group
            except Exception as exc:
                observe("search","timeout" if isinstance(exc,TimeoutError) else "unavailable",
                        "maps" if query=="google.com" else query)
                return None
        queries=[q[:500] for q in queries if isinstance(q,str) and q.strip()][:len(domains) or 4]
        if not queries:
            raise ValueError("Hermes não definiu consultas para o item.")
        if not domains:
            queries = [re.sub(r"(?i)\bsite:\S+", "", q).strip() or terms for q in queries]
        browser_rows=[]
        browser_ok=False
        if browser_search and not domains:
            try:
                browser_result=browser_search(queries[0])
                browser_rows=browser_result["results"]
                browser_ok=not browser_result.get("browserIssue")
                observe("search","blocked" if browser_result.get("diagnostic")=="blocked" else
                        "found" if browser_rows else "unconfirmed" if browser_ok else "unavailable","google")
                if browser_result.get("browserIssue"):
                    reasons.append(browser_result["browserIssue"])
            except Exception as exc:
                observe("search","timeout" if isinstance(exc,TimeoutError) else "unavailable","google")
                reasons.append("Não foi possível consultar o Google no navegador.")
        with ThreadPoolExecutor(4) as pool:
            groups=list(pool.map(discover,queries))
            discovery_succeeded |= browser_ok or any(group is not None for group in groups)
            if not browser_ok and not browser_rows and all(group is None for group in groups):
                if domains and category != "tinta":
                    reasons.append("Catálogos indisponíveis: " + ", ".join(domains))
                    continue
                if offers or candidates:
                    break
                raise RuntimeError("Ferramenta de pesquisa indisponível.")
            for index, group in enumerate([browser_rows,*groups]):
                if group is None:
                    continue
                for row in group:
                    url = row.get("url","")
                    if domains and not preferred_store(url, [domains[index-1]]):
                        continue
                    if domains == ("google.com",) and not urlsplit(url).path.startswith("/maps/place/"):
                        continue
                    if not domains and not preferred_store(url, allowed):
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
    if not discovery_succeeded and not read_attempts:
        raise RuntimeError("Pesquisa indisponível nesta execução.")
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
