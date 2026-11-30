// Validação da sacola no servidor: SKU, quantidade e preço vêm do catálogo da SWC, nunca do navegador.
"use strict";
const { products } = require("./catalog-server");

// Devolve { error } ou { lines, subtotalCents, quantity }.
function priceItems(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 8) return { error: "invalid_items" };
  const index = new Map();
  for (const p of products()) for (const v of p.variants) index.set(v.sku, { p, v });
  const seen = new Set(), lines = [];
  let quantity = 0, subtotalCents = 0;
  for (const item of items) {
    const sku = item?.sku, qty = item?.quantity;
    if (typeof sku !== "string" || sku.length > 90 || !Number.isInteger(qty) || qty < 1 || qty > 10 || seen.has(sku)) return { error: "invalid_items" };
    seen.add(sku);
    const hit = index.get(sku);
    if (!hit) return { error: "variant_unavailable" };
    quantity += qty;
    if (quantity > 20) return { error: "too_many_items" };
    subtotalCents += hit.p.priceCents * qty;
    lines.push({
      sku, quantity: qty, productCode: hit.p.productionRef || hit.p.id, productName: String(hit.p.name).slice(0, 120),
      unitPriceCents: hit.p.priceCents, color: hit.v.color, size: hit.v.size, noShipping: hit.p.noShipping === true
    });
  }
  // produto sem frete (teste de pagamento) não se mistura com peças que precisam de envio
  const semFrete = lines.filter(l => l.noShipping).length;
  if (semFrete && semFrete !== lines.length) return { error: "test_item_alone" };
  return { lines, subtotalCents, quantity, noShipping: semFrete > 0 };
}
module.exports = { priceItems };
