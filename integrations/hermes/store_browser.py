"""Leitura de ofertas públicas quando o provedor de extração não consegue abrir a loja."""
import hashlib
import json
import re
from urllib.parse import urlsplit

try:
    from store_popups import COCIL_OVERLAYS, dismiss_before_read
except ModuleNotFoundError:
    # The service runs `python -I` and loads this file with runpy: the folder is not on sys.path.
    from pathlib import Path as _Path
    from runpy import run_path as _run_path
    _popups = _run_path(str(_Path(__file__).with_name("store_popups.py")))
    COCIL_OVERLAYS, dismiss_before_read = _popups["COCIL_OVERLAYS"], _popups["dismiss_before_read"]


STORES = ("infostore.com.br","truedata.com.br","disbralam.com.br","tecmasternet.com","tecmasternet.com.br","lojasqueiroz.com.br", "cocil.com.br", "mercadolivre.com.br")
PRICE = re.compile(r"R\$\s*\d")


def has_price(text):
    return bool(PRICE.search(text or ""))


def read_public_offer(url, browse, stores=STORES, login=None):
    """Lê a oferta; com `login` (store_login.StoreLogin), tenta o login sob demanda quando falta preço."""
    page = _read(url, browse, stores)
    if login is None or not _in_stores(url, stores) or has_price(page.get("text")):
        return page
    code = login(url)
    messages = _login_module()["MESSAGES"]
    if code in ("session_reused", "login_ok"):
        page = _read(url, browse, stores)
        return {**page, "login": code} if page.get("text") else \
            {"diagnostic": "no_price", "browserIssue": "Preço não exibido após o login.", "login": code}
    if code == "login_not_needed":
        return {**page, "login": code} if page else page
    code = code if code in messages else "login_failed"
    return {"diagnostic": "blocked", "browserIssue": messages[code][:1].upper() + messages[code][1:] + ".", "login": code}


def _login_module():
    from pathlib import Path as _Path
    from runpy import run_path as _run_path
    return _run_path(str(_Path(__file__).with_name("store_login.py")))


def _in_stores(url, stores):
    parsed = urlsplit(url)
    host = (parsed.hostname or "").lower()
    return (parsed.scheme == "https" and not parsed.username and not parsed.password and
            any(host == store or host.endswith("." + store) for store in stores))


def read_cocil_offer(url, browse):
    if not _in_stores(url, ("cocil.com.br",)):
        return {}
    parsed = urlsplit(url)
    expected = (f"https://{parsed.netloc}", parsed.path, f"?{parsed.query}" if parsed.query else "")
    js = """(() => {
      const [origin, path, query] = EXPECTED;
      if (location.origin !== origin || location.pathname !== path || location.search !== query) return {};
      const product = document.querySelector('#page-product .pageProduct-main .pageProduct-info');
      const title = product?.querySelector('h1.pageProduct-name')?.innerText.trim();
      if (!title) return {};
      const price = product.querySelector('.PrecoPrincipal > [data-app="product.price"]');
      const currency = price?.parentElement.querySelector(':scope > abbr.currency')?.innerText.trim();
      const value = price?.innerText.trim();
      if (currency !== 'R$' || !price.getClientRects().length ||
          getComputedStyle(price).visibility !== 'visible' ||
          !/^(?:[1-9]\\d{0,2}(?:\\.\\d{3})+|\\d+),\\d{2}$/.test(value) ||
          !/[1-9]/.test(value)) return {title};
      return {title, text: title + '\\n' + currency + ' ' + value};
    })()""".replace("EXPECTED", json.dumps(expected))
    expression = "JSON.stringify(" + js + ")"
    script = f"""import json, time
new_tab({url!r})
wait_for_load()
for attempt in range(5):
    page = json.loads(js({expression!r}))
    if page.get('text') or attempt == 4:
        break
    time.sleep(0.5)
print(json.dumps(page, ensure_ascii=False, separators=(',', ':')))
"""
    session = "ceea-cocil-" + hashlib.sha256(url.encode()).hexdigest()[:12]
    result = json.loads(browse(script, session=session, task_id=session, timeout_s=30))
    if result.get("success"):
        for line in reversed(result.get("output", "").splitlines()):
            start = line.find('{"title":')
            if start >= 0:
                page = json.loads(line[start:])
                if page.get("text"):
                    return {**page, "reader": "cocil-dom"}
                return {"diagnostic": "no_price",
                        "browserIssue": "A Cocil não exibiu o preço principal desta oferta na página pública."}
    return {"diagnostic": "unavailable", "browserIssue": "Não foi possível abrir a ficha pública da Cocil."}


def _read(url, browse, stores):
    parsed = urlsplit(url)
    host = (parsed.hostname or "").lower()
    if (parsed.scheme != "https" or parsed.username or parsed.password or
        not any(host == store or host.endswith("." + store) for store in stores)):
        return {}
    js = """(() => {
      if (location.origin !== EXPECTED || !document.querySelector('h1')) return {};
      const main = document.querySelector('main,[role=main]') || document.body;
      for(const block of main.querySelectorAll('details'))
        if(/especifica|caracter.stica|descri|ficha t.cnica/i.test(block.querySelector('summary')?.innerText || '')) block.open=true;
      const text = main.innerText || '';
      const start = text.indexOf(document.querySelector('h1').innerText);
      return {title:document.querySelector('h1').innerText, text:text.slice(Math.max(0,start),Math.max(0,start)+3500)};
    })()""".replace("EXPECTED", json.dumps("https://" + host))
    script = f"new_tab({url!r})\nwait_for_load()\n{dismiss_before_read(url)}print(js({('JSON.stringify('+js+')')!r}))"
    session = "ceea-oferta-" + hashlib.sha256(url.encode()).hexdigest()[:12]
    result = json.loads(browse(script, session=session, task_id=session, timeout_s=30))
    if result.get("success"):
        for line in reversed(result.get("output","").splitlines()):
            start = line.find('{"title":')
            if start >= 0:
                return json.loads(line[start:])
    return {}
