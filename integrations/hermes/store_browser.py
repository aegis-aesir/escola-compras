"""Leitura de ofertas públicas quando o provedor de extração não consegue abrir a loja."""
import hashlib
import json
from urllib.parse import urlsplit

try:
    from store_popups import COCIL_OVERLAYS, dismiss_before_read
except ModuleNotFoundError:
    # The service runs `python -I` and loads this file with runpy: the folder is not on sys.path.
    from pathlib import Path as _Path
    from runpy import run_path as _run_path
    _popups = _run_path(str(_Path(__file__).with_name("store_popups.py")))
    COCIL_OVERLAYS, dismiss_before_read = _popups["COCIL_OVERLAYS"], _popups["dismiss_before_read"]


def read_public_offer(url, browse):
    parsed = urlsplit(url)
    host = (parsed.hostname or "").lower()
    stores = ("infostore.com.br","truedata.com.br","disbralam.com.br","tecmasternet.com","tecmasternet.com.br","lojasqueiroz.com.br", "cocil.com.br", "mercadolivre.com.br")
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
