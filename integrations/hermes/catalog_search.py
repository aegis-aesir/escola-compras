"""Busca pelo catálogo público da loja no navegador do Hermes."""
import json
from hashlib import sha256
from urllib.parse import quote

STORES = {
    "disbralam.com.br": ("https://disbralam.com.br/advanced_search_result.php?search_in_description=1&keywords={}", '#listaProdutosContainer a[href]'),
    "google.com": ("https://www.google.com/maps/search/{}", 'a[href*="/maps/place/"]'),
    "tecmasternet.com": ("https://tecmasternet.com/?post_type=product&s={}", 'a[href*="/produto/"]'),
    "infostore.com.br": ("https://www.infostore.com.br/{}?map=ft", 'a[href$="/p"],a[href*="/p?"]'),
    "truedata.com.br": ("https://www.truedata.com.br/search/?q={}", 'a.product-item-link[href]'),
    "lojasqueiroz.com.br": ("https://www.lojasqueiroz.com.br/{}?map=ft", 'a[href$="/p"],a[href*="/p?"]'),
    "cocil.com.br": ("https://www.cocil.com.br/loja/busca.php?palavra_busca={}", '.product a.product__link'),
    "mercadolivre.com.br": ("https://lista.mercadolivre.com.br/{}", 'a.poly-component__title,a.ui-search-link,a.card-content__title'),
    "amazon.com.br": ("https://www.amazon.com.br/s?k={}", '[data-component-type="s-search-result"] a[href*="/dp/"]'),
}


def search_catalog(domain, terms, browse):
    template, selector = STORES[domain]
    query = terms.replace(" ", "-") if domain == "mercadolivre.com.br" else terms
    url = template.format(quote(query, safe=""))
    read = """(() => {
      const domain = DOMAIN;
      const allowed = h => h === domain || h.endsWith('.' + domain);
      if (!allowed(location.hostname)) return {rows:[]};
      const rows = new Map();
      for (const link of document.querySelectorAll(SELECTOR)) {
        const u = new URL(link.href);
        if (u.protocol !== 'https:' || !allowed(u.hostname) || u.username || u.password) continue;
        if (domain === "mercadolivre.com.br" && u.pathname.startsWith("/mclics/")) continue;
        if (domain === "disbralam.com.br") u.searchParams.delete("osCsid");
        const title = (link.innerText.trim() || link.title || link.querySelector('img')?.alt || '').trim();
        if (title && !rows.has(u.href)) rows.set(u.href,{url:u.href,title:title.slice(0,300)});
        if (rows.size >= 20) break;
      }
      return {rows:Array.from(rows.values())};
    })()""".replace("DOMAIN", json.dumps(domain)).replace("SELECTOR", json.dumps(selector))
    session = "ceea-catalogo-" + sha256(url.encode()).hexdigest()[:12]
    expression = "JSON.stringify(" + read + ")"
    script = f"""import time, json
new_tab({url!r})
wait_for_load()
for attempt in range(5):
    page = json.loads(js({expression!r}))
    if page['rows'] or attempt == 4:
        break
    time.sleep(1)
print(json.dumps(page))
"""
    result = json.loads(browse(script, session=session, task_id=session, timeout_s=35))
    if not result.get("success"):
        raise RuntimeError("Catálogo indisponível: " + domain)
    for line in reversed(result.get("output", "").splitlines()):
        index = line.find('{"rows":')
        if index >= 0:
            return json.loads(line[index:])["rows"]
    raise RuntimeError("Falha na leitura do catálogo: " + domain)
