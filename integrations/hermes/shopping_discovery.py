"""Discovery through a locally configured, authorized Shopping data provider."""
import http.client
import ipaddress
import json
import os
import re
import socket
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from runpy import run_path
from decimal import Decimal, InvalidOperation
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

match = run_path(str(Path(__file__).with_name("product_match.py")))

MAX_RESULTS = 5
MAX_HTML = 2 * 1024 * 1024
PRIVATE_PATH = re.compile(r"(?:^|/)(?:cart|carrinho|checkout|login|logout|conta|account|signin|jms|gz|add|comprar|buy)(?:[./_-]|$)", re.I)


def discover(query):
    """The external connector owns entitlement, credentials and the upstream call."""
    path = os.environ.get("CEEA_SHOPPING_SOCKET")
    if not path:
        raise RuntimeError("Fonte autorizada de Google Shopping indisponível.")
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
        client.settimeout(8)
        client.connect(path)
        client.sendall(json.dumps({"source": "google_shopping", "query": query[:500],
                                   "market": "BR", "limit": MAX_RESULTS}).encode() + b"\n")
        with client.makefile("rb") as stream:
            line = stream.readline(32769)
        if len(line) > 32768 or not line.endswith(b"\n"):
            raise ValueError("Resposta do conector Shopping fora do limite.")
        response = json.loads(line)
    if (not isinstance(response, dict) or response.get("source") != "google_shopping"
            or response.get("status") != "ok" or not isinstance(response.get("results"), list)
            or len(response["results"]) > MAX_RESULTS):
        raise ValueError("Resposta do conector Shopping inválida ou indisponível.")
    return response["results"]


def merchant_url(raw, allowed):
    if not isinstance(raw, str) or len(raw) > 2000 or re.search(r"[\x00-\x20\x7f\\]", raw):
        raise ValueError("Destino inválido.")
    parsed = urlsplit(raw)
    host = parsed.hostname or ""
    store = next((domain for domain in allowed if host == domain or host.endswith("." + domain)), None)
    if (not store or parsed.scheme != "https" or parsed.netloc.lower() != host
            or not re.fullmatch(r"[a-z0-9.-]+", host) or not re.fullmatch(r"/[a-zA-Z0-9._~/-]+", parsed.path)
            or parsed.path.startswith("//") or set(parsed.path.split("/")) & {".", ".."}
            or PRIVATE_PATH.search(parsed.path)):
        raise ValueError("Destino fora das fichas HTTPS das lojas autorizadas.")
    # Tracking, session and redirect parameters are not needed to read a public product.
    return f"https://{host}{parsed.path}", store


def public_addresses(host, resolve=socket.getaddrinfo):
    rows = resolve(host, 443, 0, socket.SOCK_STREAM)
    addresses = list(dict.fromkeys(row[4][0] for row in rows))
    for address in addresses:
        ip = ipaddress.ip_address(address)
        ip = getattr(ip, "ipv4_mapped", None) or ip
        if not ip.is_global or ip.is_multicast or ip.is_reserved:
            raise ValueError("Destino resolve para endereço não público.")
    if not addresses:
        raise OSError("Loja sem endereço público.")
    return addresses


def request_public(url):
    parsed = urlsplit(url)
    addresses = public_addresses(parsed.hostname)
    connection = http.client.HTTPSConnection(parsed.hostname, timeout=5)
    # Use the checked address for the TCP connection, preserving TLS validation for the merchant.
    connection._create_connection = lambda _address, timeout, *_: socket.create_connection((addresses[0], 443), timeout)
    try:
        connection.request("GET", parsed.path, headers={"Accept": "text/html", "User-Agent": "CEEA-Compras/1.0"})
        with connection.getresponse() as response:
            location = response.getheader("Location")
            if response.status != 200:
                return response.status, location, ""
            if response.headers.get_content_type() != "text/html":
                raise ValueError("Ficha sem HTML público.")
            body = response.read(MAX_HTML + 1)
            if len(body) > MAX_HTML:
                raise ValueError("Ficha acima do limite de leitura.")
            return response.status, location, body.decode(response.headers.get_content_charset() or "utf-8", errors="replace")
    finally:
        connection.close()


def open_merchant(url, store, request=request_public):
    for _ in range(3):
        url, _ = merchant_url(url, {store})
        status, location, html = request(url)
        if status == 200:
            return url, html
        if status not in (301, 302, 303, 307, 308) or not location:
            raise OSError("Ficha pública indisponível.")
        url = urljoin(url, location)
    raise ValueError("Redirecionamentos em excesso.")


class ProductHTML(HTMLParser):
    """Collect only title and marked price inside a single public product scope."""

    void = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
            "param", "source", "track", "wbr"}

    def __init__(self, cocil):
        super().__init__()
        self.cocil = cocil
        self.stack = []
        self.scopes = 0
        self.structured = []
        self.titles = []
        self.prices = []

    def handle_starttag(self, tag, attrs):
        if tag in self.void:
            return
        attrs = dict(attrs)
        parent = self.stack[-1] if self.stack else {}
        classes = (attrs.get("class") or "").split()
        hidden = (parent.get("hidden") or tag in {"style", "template", "noscript", "svg"}
                  or "hidden" in attrs or attrs.get("aria-hidden") == "true"
                  or re.search(r"(?:display:none|visibility:hidden)",
                               re.sub(r"\s+", "", attrs.get("style") or "").lower()))
        primary = (("pageProduct-info" in classes) if self.cocil else
                   attrs.get("itemtype") in {"https://schema.org/Product", "http://schema.org/Product"})
        if primary and not hidden:
            self.scopes += 1
        scope = primary or parent.get("scope")
        value = None
        if not hidden:
            if tag == "script" and attrs.get("type") == "application/ld+json":
                value = self.structured
            elif scope and tag == "h1":
                value = self.titles
            elif scope and (("PrecoPrincipal" in classes) if self.cocil else attrs.get("itemprop") == "price"):
                value = self.prices
        self.stack.append({"tag": tag, "hidden": hidden or tag == "script", "scope": scope,
                           "destination": value, "parts": []})

    def handle_endtag(self, tag):
        if tag in self.void:
            return
        for index in range(len(self.stack) - 1, -1, -1):
            frame = self.stack[index]
            if frame["tag"] == tag:
                del self.stack[index:]
                if frame["destination"] is not None:
                    frame["destination"].append(" ".join("".join(frame["parts"]).split()))
                return

    def handle_data(self, data):
        for frame in reversed(self.stack):
            if frame["destination"] is not None:
                frame["parts"].append(data)
                return
            if frame["hidden"]:
                return

    def structured_total(self, title):
        products = []
        for value in self.structured:
            try:
                payload = json.loads(value)
                entries = payload if isinstance(payload, list) else [payload]
                products.extend(
                    entry for node in entries if isinstance(node, dict)
                    for entry in ([node] + (node["@graph"] if isinstance(node.get("@graph"), list) else []))
                    if isinstance(entry, dict) and entry.get("@type") == "Product"
                    and isinstance(entry.get("name"), str) and " ".join(entry["name"].split()).casefold() == title.casefold())
            except (ValueError, RecursionError):
                pass
        if len(products) != 1:
            return None
        offer = products[0].get("offers")
        if not isinstance(offer, dict) or offer.get("@type") != "Offer" or offer.get("priceCurrency") != "BRL":
            return None
        try:
            return Decimal(str(offer.get("price")))
        except InvalidOperation:
            return None


TOTAL = re.compile(r"(?:(?:por|preço|à vista|pix)\s*:?\s*)?R\$\s*(\d+(?:\.\d{3})*,\d{2})(?:\s*(?:à vista|no pix))?", re.I)


def read_product(html, store=None):
    cocil = store == "cocil.com.br"
    page = ProductHTML(cocil)
    page.feed(html)
    page.close()
    if page.scopes != 1 or len(page.titles) != 1 or len(page.prices) != 1:
        return None
    title, price = page.titles[0], page.prices[0]
    found = TOTAL.fullmatch(price)
    if not found or not title or len(title) > 300:
        return None
    amount = Decimal(found[1].replace(".", "").replace(",", "."))
    if not 0 < amount <= 10000000 or (not cocil and page.structured_total(title) != amount):
        return None
    return {"title": title, "text": title + "\n" + price, "total": float(amount), "price": price}


def search_shopping(query, allowed, context, analyze, observe, existing, search, open_page):
    if not allowed:
        observe("search", "unauthorized", origin="google_shopping")
        return []
    try:
        rows = search(query)
    except (OSError, ValueError, RuntimeError):
        observe("search", "unavailable", origin="google_shopping")
        return []
    observe("search", "found" if rows else "empty", origin="google_shopping")

    volume = match["VOLUME"]
    requirements = re.split(r"[;\n]", context["researchCriteria"]["minimumRequirements"])
    exact_volumes = {match["volume_ml"](found) for part in requirements
                     if (found := volume.fullmatch(part.strip()))}

    def inspect(row):
        link = {}
        def report(stage, code):
            observe(stage, code, origin="google_shopping", **link)
        try:
            url, store = merchant_url(row.get("url") if isinstance(row, dict) else None, allowed)
            link.update(store=store)
        except ValueError:
            report("open", "unsafe_destination")
            return
        if url in existing:
            report("open", "duplicate")
            return
        try:
            final, html = open_page(url, store)
            final, _ = merchant_url(final, {store})
            link["url"] = final
        except ValueError:
            link.pop("url", None)
            report("open", "unsafe_destination")
            return
        except (OSError, http.client.HTTPException, LookupError):
            link.pop("url", None)
            report("open", "unavailable")
            return
        if final in existing:
            report("open", "duplicate")
            return
        page = read_product(html, store)
        if not page:
            report("price", "unconfirmed_total")
            return
        title_volumes = {match["volume_ml"](found) for found in volume.finditer(page["title"])}
        if len(exact_volumes) == 1 and exact_volumes != title_volumes:
            report("validation", "different_volume")
            return
        evidence = {"url": final, "title": page["title"], "text": page["text"], "origin": "public"}
        try:
            answer = analyze({**context, "op": "analyze", "pages": [{**evidence, "reader": "shopping-public"}]})
        except Exception:
            report("validation", "unavailable")
            return
        if (answer.get("status") != "verified" or answer.get("itemMatches") is not True
                or answer.get("sourceUrl") != final
                or not isinstance(answer.get("productQuote"), str) or not answer["productQuote"].strip()
                or answer["productQuote"] not in page["title"]):
            report("validation", "incompatible" if answer.get("itemMatches") is False else "unconfirmed")
            return
        quantity = answer.get("packageQuantity")
        if (answer.get("unitMatches") is not True or answer.get("unit") != context["item"].get("unit")
                or not isinstance(answer.get("unitQuote"), str) or not answer["unitQuote"].strip()
                or answer["unitQuote"] not in page["title"] or type(quantity) not in (int, float)
                or not 1 <= quantity <= 100000 or quantity != int(quantity)):
            report("validation", "unconfirmed_packaging")
            return
        if (answer.get("currency") != "BRL" or answer.get("priceType") != "total"
                or answer.get("priceAmount") != page["total"]
                or answer.get("priceQuote") != page["price"]):
            report("price", "unconfirmed_total")
            return
        # The reader exports only the primary product and its price. It has no freight evidence.
        answer["freight"] = {"status": "not_shown"}
        report("validation", "verified")
        if context.get("freightSimulation"):
            report("freight", "not_shown")
        return {**evidence, "store": urlsplit(final).hostname, "analysis": answer}

    with ThreadPoolExecutor(3) as pool:
        offers = list(pool.map(inspect, rows[:MAX_RESULTS]))
    distinct = {offer["url"]: offer for offer in offers if offer}
    return [{**offer, "consultedAt": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")}
            for offer in distinct.values()]
