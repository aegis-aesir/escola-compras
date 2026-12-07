"""Controles de fechamento do catálogo da Cocil, inclusive o X desenhado em SVG."""
import json
from urllib.parse import urlsplit


COCIL_OVERLAYS = ".popup-up-main,.content-popup-retencao,.cookies-container"
DISMISS = """(() => {
  if (location.protocol !== 'https:' || !/(^|\\.)cocil\\.com\\.br$/.test(location.hostname)) return false;
  const controls = document.querySelectorAll(
    '.popup-up-main [data-popup-close],.content-popup-retencao [data-popup-close],.cookies-container button.button-popup'
  );
  for (const control of controls) {
    if (control.closest('.cookies-container') && control.textContent.trim().toLowerCase() !== 'continuar e fechar') continue;
    const r = control.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const top = document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    if (!top || !(control.contains(top) || top === control.parentElement && top.classList.contains('closed-icon'))) continue;
    control.dispatchEvent(new MouseEvent('click', {bubbles:true,cancelable:true,view:window}));
    return true;
  }
  return false;
})()"""


def dismiss_before_read(url):
    host = urlsplit(url).hostname or ""
    if host != "cocil.com.br" and not host.endswith(".cocil.com.br"):
        return ""
    # Deixa a loja montar as camadas e fechar uma antes de testar a próxima.
    return f"""import time
time.sleep(0.5)
for dismiss_attempt in range(6):
    if js({json.dumps('JSON.stringify(' + DISMISS + ')')}) != 'true':
        break
    time.sleep(0.25)
"""
