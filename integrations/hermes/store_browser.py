"""Leitura de ofertas públicas quando o provedor de extração não consegue abrir a loja."""
import hashlib
import json
from urllib.parse import urlsplit


def read_public_offer(url, browse):
    parsed = urlsplit(url)
    host = (parsed.hostname or "").lower()
    stores = ("lojasqueiroz.com.br", "cocil.com.br", "mercadolivre.com.br")
    if (parsed.scheme != "https" or parsed.username or parsed.password or
        not any(host == store or host.endswith("." + store) for store in stores)):
        return {}
    js = """(() => {
      if (location.origin !== EXPECTED || !document.querySelector('h1')) return {};
      const main = document.querySelector('main,[role=main]') || document.body;
      const text = main.innerText || '';
      const start = text.indexOf(document.querySelector('h1').innerText);
      return {title:document.querySelector('h1').innerText, text:text.slice(Math.max(0,start),Math.max(0,start)+3500)};
    })()""".replace("EXPECTED", json.dumps("https://" + host))
    script = f"new_tab({url!r})\nwait_for_load()\nprint(js({('JSON.stringify('+js+')')!r}))"
    session = "ceea-oferta-" + hashlib.sha256(url.encode()).hexdigest()[:12]
    result = json.loads(browse(script, session=session, task_id=session, timeout_s=30))
    if result.get("success"):
        for line in reversed(result.get("output","").splitlines()):
            start = line.find('{"title":')
            if start >= 0:
                return json.loads(line[start:])
    return {}
