"""Adaptador stdio do piloto CEEA. Um pedido e uma resposta JSON por execução."""
import asyncio
import json
import os
import socket
import sys
from pathlib import Path
from runpy import run_path
from urllib.parse import urlsplit

remote = os.environ.get("CEEA_REMOTE_RESEARCH") == "1"
profile = Path(os.environ.get("HERMES_HOME", ""))


def respond(result):
    if remote:
        result["executor"] = profile.name
        result["host"] = socket.gethostname()
    print(json.dumps(result, ensure_ascii=False))


# Lê o pedido e confere o Chrome de pesquisa antes de carregar o Hermes: com o navegador
# indisponível, a resposta sai em segundos, sem Google, TinyFish ou catálogo.
try:
    raw = sys.stdin.buffer.read(65537)
    if len(raw)>65536:
        raise ValueError("entrada muito longa")
    request = json.loads(raw)
    if not profile.is_absolute() or not profile.is_dir():
        raise ValueError("HERMES_HOME do perfil de pesquisa ausente")
    if remote:
        if profile != Path("/home/agente/.hermes/profiles/pesquisador") or profile.resolve() != profile:
            raise ValueError("perfil de pesquisa inválido")
        if not isinstance(request, dict) or request.get("op") not in ("search", "extract", "analyze", "estimate_item"):
            raise ValueError("operação de pesquisa inválida")
        if not (profile / "auth.json").is_file():
            if request["op"] != "estimate_item":
                raise ValueError("grant do pesquisador ausente")
            respond({"key": request.get("key"), "offers": [], "candidates": [],
                     "retryableFailure": True, "diagnostic": "grant_missing",
                     "analysisReason": "Grant do provedor ausente no perfil pesquisador."})
            sys.exit(0)
    early = run_path(str(Path(__file__).with_name("browser_check.py")))["preflight"](request)
except Exception as exc:
    print(json.dumps({"error": str(exc) if type(exc) is ValueError else "pedido inválido ou indisponível"}))
    sys.exit(1)
if early:
    if remote:
        early["diagnostic"] = "browser_unavailable"
    respond(early)
    sys.exit(0)

sys.path.insert(0, "/home/agente/.hermes/hermes-agent")
import hermes_bootstrap
from tools.web_tools import web_search_tool, web_extract_tool


match = run_path(str(Path(__file__).with_name("product_match.py")))


def browser_exec(code, session="", task_id=None, **kwargs):
    from tools.browser_use_cli import browser_exec as browse
    owner = os.environ.get("CEEA_BROWSER_TASK")
    if owner:
        session = owner + "-" + session
        task_id = owner
    return browse(code, session=session, task_id=task_id, **kwargs)


def decide(prompt, payload):
    from agent.auxiliary_client import call_llm
    model = "gpt-6.2-sol"
    route = {}
    completion = call_llm(
        provider="openai-codex", model=model, tools=[], timeout=120, route_info=route,
        messages=[{"role":"system","content":prompt},
                  {"role":"user","content":json.dumps(payload, ensure_ascii=False)}],
    )
    if route.get("provider") != "openai-codex" or route.get("model") != model:
        raise RuntimeError("Modelo de pesquisa indisponível.")
    message = completion.choices[0].message
    if getattr(message,"tool_calls",None):
        raise RuntimeError("Chamada de ferramenta inesperada.")
    text = message.content or ""
    start = text.find("{")
    if start < 0:
        raise ValueError("Hermes não devolveu o objeto JSON solicitado.")
    return json.JSONDecoder().raw_decode(text[start:])[0]


def item_provider():
    credentials = os.environ.get("CREDENTIALS_DIRECTORY")
    if credentials and not os.environ.get("TINYFISH_API_KEY"):
        key = Path(credentials) / "tinyfish-api-key"
        if key.is_file():
            os.environ["TINYFISH_API_KEY"] = key.read_text().strip()
    if not os.environ.get("TINYFISH_API_KEY"):
        return None
    sys.path.insert(0, str(Path(os.environ["HERMES_HOME"]) / "plugins/tinyfish"))
    from tinyfish_hermes.provider import TinyFishWebSearchProvider
    return TinyFishWebSearchProvider()


def execute(data, provider=None):
    if data.get("op") == "estimate_item":
        research = run_path(str(Path(__file__).with_name("item_research.py")))["research"]
        google = run_path(str(Path(__file__).with_name("google_browser.py")))
        def browser_search(query):
            response = google["google_search"]({**data, "query":query}, 8, decide, browser_exec, planned=True)
            return response
        catalog = run_path(str(Path(__file__).with_name("catalog_search.py")))["search_catalog"]
        provider = item_provider()
        return research(data, decide,
                        lambda query: execute({"op":"search","query":query,"count":5}, provider)["results"],
                        lambda url: execute({"op":"extract","url":url}, provider), execute, browser_search,
                        lambda domain, terms, explore=True: catalog(domain, terms, browser_exec, decide if explore else None))
    if data.get("op") == "analyze":
        required = ("item","pages")
        optional = ("researchCriteria","researchItem","freightSimulation")
        if set(data) - {"op",*required,*optional} or not isinstance(data.get("item"),dict):
            raise ValueError("entrada de análise inválida")
        pages = data.get("pages")
        if not isinstance(pages,list) or not 1 <= len(pages) <= 10:
            raise ValueError("informe as páginas da análise")
        for page in pages:
            if not isinstance(page,dict) or not isinstance(page.get("text"),str) or urlsplit(page["url"]).scheme not in ("https","http"):
                raise ValueError("página inválida")
            page["truncated"] = bool(page.get("truncated") or len(page["text"])>3500)
            page["text"] = page["text"][:3500]
        payload = {key:data[key] for key in (*required,*optional) if key in data}
        prompt = Path(__file__).with_name("analysisInstructions.txt").read_text()
        payload["matchRequirements"] = match["requirements"](data)
        prompt += match["INSTRUCTIONS"] + "\nSe a loja indicar prazo de entrega para o CEP e a quantidade pedidos, copie em deliveryQuote o trecho literal que comprova prazo, destino e quantidade. Caso contrário omita."
        content = json.dumps(payload,ensure_ascii=False)
        if len(content)+2*len(prompt)>27000:
            return {"status":"needs_review","reason":"Texto excede o limite de análise desta execução."}
        answer = decide(prompt, payload)
        if not isinstance(answer,dict) or answer.get("status") not in ("verified","to_check","needs_review"):
            raise ValueError("resposta de análise inválida")
        if answer["status"]!="needs_review" and answer.get("sourceUrl") not in {p["url"] for p in pages}:
            raise ValueError("fonte ausente das páginas")
        return match["validate_match"](data, answer)
    if data.get("op") == "search":
        query = match["search_query"](data)
        count = data.get("count", 5)
        if not isinstance(query, str) or not 0 < len(query.strip()) <= 500 or type(count) is not int or not 1 <= count <= 10:
            raise ValueError("consulta ou quantidade inválida")
        if data.get("item"):
            google = run_path(str(Path(__file__).with_name("google_browser.py")))
            return google["google_search"](data, count, decide, browser_exec)
        result = provider.search(query, limit=count) if provider else json.loads(web_search_tool(query, count))
        if not result.get("success"):
            raise RuntimeError("busca indisponível")
        return {"results": [{k: row.get(k, "") for k in ("url", "title", "description")}
                            for row in result["data"]["web"] if urlsplit(row["url"]).scheme in ("http","https")][:count]}
    if data.get("op") == "extract":
        url = data["url"]
        if not isinstance(url,str) or len(url)>4096 or urlsplit(url).scheme not in ("https","http"):
            raise ValueError("URL inválida")
        store = run_path(str(Path(__file__).with_name("store_browser.py")))
        # O Markdown da Cocil pode conter preços de economia e de outras variantes.
        if store["_in_stores"](url, ("cocil.com.br",)):
            return store["read_cocil_offer"](url, browser_exec)
        rows = (provider.extract([url], format="markdown") if provider
                else json.loads(asyncio.run(web_extract_tool([url], "markdown", 16000))).get("results", []))
        amazon = run_path(str(Path(__file__).with_name("amazon_browser.py")))
        content = (rows[0].get("content") or "") if rows else ""
        if amazon["needs_browser"](url, content) or (not content and amazon["product_id"](url)):
            return amazon["read_offer"](url, browser_exec)
        failed = not rows or rows[0].get("error") or not content
        # Login sob demanda: desligado por padrão; só lojas cadastradas e só quando falta preço.
        login = None
        if not remote and os.environ.get("CEEA_LOGIN_SOB_DEMANDA") == "1" and store["_in_stores"](url, store["STORES"]) \
                and not store["has_price"](content):
            login = run_path(str(Path(__file__).with_name("store_login.py")))["make_login"](
                os.environ.get("CEEA_LOGIN_CDP", "http://127.0.0.1:9322"))
        if failed or login:
            page = store["read_public_offer"](url, browser_exec, login=login)
            if page.get("text") or page.get("login"):
                return page
            if failed:
                raise RuntimeError("extração indisponível")
        text, marker, _ = rows[0]["content"].partition("\n\n[... middle omitted — see footer ...]")
        return {"title": rows[0].get("title",""), "text": text, "truncated": bool(marker)}
    raise ValueError("operação desconhecida")


try:
    respond(execute(request))
except Exception as exc:
    message = str(exc) if not remote and type(exc) in (RuntimeError, ValueError) else "pedido inválido ou indisponível"
    respond({"error": message})
    sys.exit(1)
