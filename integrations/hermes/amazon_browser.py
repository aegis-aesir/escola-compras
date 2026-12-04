"""Leitura interativa da oferta principal na Amazon Brasil."""
import json
import re
from urllib.parse import urlsplit


def product_id(url):
    page = urlsplit(url)
    if page.scheme != "https" or page.netloc.lower() not in {"amazon.com.br", "www.amazon.com.br"}:
        return None
    match = re.search(r"/(?:dp|gp/product)/([A-Z0-9]{10})(?:/|$)", page.path, re.I)
    return match[1].upper() if match else None


def needs_browser(url, text):
    return bool(product_id(url) and re.search(r"continuar comprando", text, re.I)
                and not re.search(r"R\$\s*\d", text))


# Only product facts from the active offer leave the browser.
READ = r"""(() => {
  const here = new URL(location.href);
  if (here.protocol !== "https:" || !["amazon.com.br","www.amazon.com.br"].includes(here.hostname)) return {state:"redirect"};
  if (/^\/ap\//.test(here.pathname)) return {state:"login"};
  if (document.querySelector('#captchacharacters, iframe[src*="captcha" i], input[name="cvf_captcha_input"]')) return {state:"verification"};
  const asin = here.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/i)?.[1]?.toUpperCase();
  const title = document.querySelector("#productTitle")?.innerText.trim();
  if (title) {
    if (asin !== EXPECTED || (document.querySelector("#ASIN")?.value || EXPECTED).toUpperCase() !== EXPECTED) return {state:"variant"};
    const box = document.querySelector("#corePriceDisplay_desktop_feature_div, #corePriceDisplay_mobile_feature_div, #corePrice_feature_div, #apex_desktop, #apex_offerDisplay_desktop");
    const price = box?.innerText.trim();
    if (!price || !/R\$\s*\d/.test(price)) return {state:"no_price"};
    const details = document.querySelector("#feature-bullets")?.innerText.trim() || "";
    return {state:"offer",title:title.slice(0,300),text:[title,price.slice(0,1200),details.slice(0,1800)].join("\n")};
  }
  if (ALLOW_CLICK && !asinMismatch() && /continuar comprando/i.test(document.body.innerText)) {
    const controls = [...document.querySelectorAll('button,input[type="submit"],a[href]')];
    const next = controls.find(el => el.getClientRects().length && /^(continuar comprando)$/i.test((el.innerText || el.value || "").trim()));
    if (next) {
      const target = new URL(next.formAction || next.getAttribute("href") || next.form?.action || here.href,here);
      if (target.origin === here.origin && !/checkout|cart|buy-now|\/ap\/|captcha/i.test(target.pathname)) {
        next.click(); return {state:"clicked"};
      }
    }
  }
  function asinMismatch() { return asin && asin !== EXPECTED; }
  return {state:"unavailable"};
})()"""


def read_offer(url, browse):
    asin = product_id(url)
    if not asin:
        raise ValueError("Anúncio Amazon Brasil inválido.")
    def instruction(allow_click):
        js = READ.replace("EXPECTED", json.dumps(asin)).replace("ALLOW_CLICK", allow_click)
        return repr("JSON.stringify(" + js + ")")

    code = f"""# Leitura de anúncio Amazon Brasil
import json
new_tab({('https://www.amazon.com.br/dp/' + asin)!r})
wait_for_load()
page = json.loads(js({instruction('true')}))
if page.get('state') == 'clicked':
    wait_for_load()
    page = json.loads(js({instruction('false')}))
print(json.dumps(page, ensure_ascii=False))
"""
    result = json.loads(browse(code, session="ceea-amazon-" + asin.lower(),
                               task_id="ceea-pesquisa-amazon-" + asin.lower(), timeout_s=30))
    page = {}
    if result.get("success"):
        for line in reversed(result.get("output", "").splitlines()):
            start = line.find('{"state":')
            if start >= 0:
                page = json.loads(line[start:])
                break
    if page.get("state") == "offer":
        return {"title": page["title"], "text": page["text"], "truncated": True}
    reason = {"login":"A Amazon solicitou login.", "verification":"A Amazon solicitou verificação humana.",
              "variant":"A Amazon abriu outra variante.", "no_price":"A oferta não exibiu preço."}
    return {"diagnostic":{"login":"blocked","verification":"blocked","no_price":"no_price"}.get(page.get("state")),
            "browserIssue":reason.get(page.get("state"), "O navegador não conseguiu ler a oferta da Amazon.")}
