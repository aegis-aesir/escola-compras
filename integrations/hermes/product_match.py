"""Contrato de comparação usado pelo adaptador institucional Hermes."""
import re
from decimal import Decimal


def requirements(data):
    item = data["item"]
    criteria = data.get("researchCriteria") or {}
    similar = criteria.get("allowSimilar") is True
    checks = {"identity": "Mesmo tipo de produto, função, aplicação e compatibilidade do item original: " + item["name"]}
    if similar:
        checks["identity"] = ("Comprovar o tipo de produto, a função, a aplicação e o formato de uso "
                              "do pedido. Usar o original para distinguir, por exemplo, bobina de interfolha "
                              "ou aparelho de refil. Detalhes como marca, modelo, material e capacidade "
                              "só são obrigatórios quando constam nos mínimos ou na marca obrigatória.")
    if not similar and item.get("spec"):
        checks["original_spec"] = item["spec"]
    if criteria.get("minimumRequirements"):
        checks["minimum"] = criteria["minimumRequirements"]
    brand = criteria.get("brandModel") if criteria.get("brandPolicy") == "required" else ""
    if not similar and item.get("brand"):
        checks["original_brand"] = item["brand"]
    if brand:
        checks["required_brand"] = brand
    subscription = item.get("subscription") or {}
    for key in ("plan", "cycle"):
        if subscription.get(key):
            checks["subscription_" + key] = subscription[key]
    for key in ("original_spec", "minimum"):
        if key in checks:
            parts = [s.strip() for s in re.split(r"[;\n]+", checks[key]) if s.strip()]
            if len(parts) > 1:
                del checks[key]
                checks.update({f"{key}_{i}": s for i, s in enumerate(parts, 1)})
    return checks


INSTRUCTIONS = """
Regra de identidade para QUALQUER item, prevalece sobre similaridade e to_check acima.
Compare a oferta principal/variante cujo preço foi lido com cada entrada de matchRequirements.
Não confunda aparelho com refil/acessório/peça, serviço com material, aplicação ou formatos incompatíveis.
Para cada chave, examine TODOS os requisitos contidos nela, inclusive medidas, material, capacidade e modelo.
Com equivalentes autorizados, termos para busca e descrição original contextualizam o produto; não acrescente exigências às chaves de matchRequirements. Marca de referência pode variar
quando equivalente autorizado. Quantidade do pedido não significa tamanho obrigatório da embalagem.
Se o produto contradisser um requisito, devolva needs_review sem preço, itemMatches:false e contradictionQuote com o trecho literal do anúncio que comprova a divergência. Omita contradictionQuote quando apenas faltar comprovação.
Se a oferta principal for do tipo pedido e faltar apenas evidência de um requisito, devolva needs_review.
Nesse caso, quando houver preço total à vista para a oferta identificada, inclua reviewCandidate:true,
sourceUrl, productQuote (trecho literal identificando o produto), priceAmount, priceQuote (trecho literal com R$ e
a condição de pagamento quando informada), currency:BRL, priceType:total e reason com o requisito a conferir.
Não invente exigências. Esse candidato é apenas informativo. Não use parcela ou preço de outra variante.
Para verified ou to_check, inclua matchKind ('same' ou 'equivalent') e matchProof, um objeto com EXATAMENTE as chaves
de matchRequirements. Cada valor é uma lista de trechos literais da MESMA oferta que, juntos, comprovam tudo naquela chave.
Não use produtos relacionados, termos de navegação ou avaliações de outra variante como prova. Explique a equivalência
em reason. Sem autorização de similares só aceite same. to_check só serve para incerteza comercial após provar o produto.
"""


# Only a standalone minimum denotes an exact volume. Ranges and expressions such
# as "pelo menos 10 L" continue through the normal semantic validation.
VOLUME = re.compile(r"(?<![\w.,])(\d+(?:[.,]\d+)?)\s*(ml|mililitros?|l|litros?)\b", re.I)


def volume_ml(match):
    value = Decimal(match[1].replace(",", "."))
    return value if match[2].lower().startswith("m") else value * 1000


def validate_match(data, answer):
    if answer.get("status") == "needs_review":
        return answer
    checks = requirements(data)
    kind = answer.pop("matchKind", None)
    proof = answer.pop("matchProof", None)
    page = next((p for p in data["pages"] if p["url"] == answer.get("sourceUrl")), {})
    normalize = lambda text: " ".join(text.split())
    text = normalize(page.get("text", ""))
    equivalent_allowed = (data.get("researchCriteria") or {}).get("allowSimilar") is True
    if (answer.get("itemMatches") is not True or kind not in ("same", "equivalent")
            or (kind == "equivalent" and not equivalent_allowed)
            or not isinstance(proof, dict) or proof.keys() != checks.keys()):
        return {"status": "needs_review", "reason": "Identidade ou equivalência autorizada sem comprovação completa."}
    for key, quotes in proof.items():
        if not isinstance(quotes, list) or not quotes or not all(
                isinstance(q, str) and 3 <= len(normalize(q)) <= 2000 and normalize(q) in text for q in quotes):
            return {"status": "needs_review", "reason": "A página não comprova o requisito: " + checks[key][:300]}
        # Volume is a product attribute (18 L can), never the requested quantity. A single
        # volume named in a requirement must be proven by the same offer and its title.
        exact = VOLUME.fullmatch(checks[key].strip()) if key.startswith("minimum") else None
        named = {volume_ml(m) for m in VOLUME.finditer(checks[key])}
        if exact or len(named) == 1:
            requested = volume_ml(exact) if exact else next(iter(named))
            title_volumes = {volume_ml(m) for m in VOLUME.finditer(page.get("title") or "")}
            proven = {volume_ml(m) for quote in quotes for m in VOLUME.finditer(quote)}
            if (proven != {requested} if exact else requested not in proven) or (title_volumes and requested not in title_volumes):
                return {"status": "needs_review", "reason": "Volume da oferta principal sem comprovação para " + checks[key][:300]}
    return answer


def search_query(data):
    query = data["query"]
    if not isinstance(query, str):
        raise ValueError("consulta inválida")
    item = data.get("item")
    if not item:
        return query
    criteria = data.get("researchCriteria") or {}
    similar = criteria.get("allowSimilar") is True
    # Preserve a loja, filtros negativos e o destino antes de limitar a consulta pública.
    controls = re.findall(r'(?:site:\S+|-"[^"]+"|(?<!\S)-\S+|\bManaus\b)', query, flags=re.I)
    terms = [*controls, criteria.get("searchName") if similar else item["name"],
             criteria.get("brandModel") if criteria.get("brandPolicy") == "required" else "",
             item.get("brand") if not similar else "", criteria.get("minimumRequirements"),
             item.get("spec") if not similar else "", query]
    return " ".join(dict.fromkeys(part.strip() for part in terms if part and part.strip()))[:500].rstrip()
