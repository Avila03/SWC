// Catálogo próprio da SWC (data/catalog.json). Variantes = cores dos mockups × tamanhos.
// A produção é terceirizada na Gubo de forma manual; o site não depende do cadastro de lá.
"use strict";
const catalog = require("../data/catalog.json");

const COLOR_CODES = { "preto": "PRET", "branco": "BRAN", "verde musgo": "VMG", "cinza": "CINZ", "off-white": "OFFW", "offwhite": "OFFW", "marrom": "MARR" };
const DEFAULT_SIZES = ["P", "M", "G"];

function safeImage(url) {
  if (typeof url !== "string" || url.length > 2048) return null;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  try { const u = new URL(url); return u.protocol === "https:" ? u.toString() : null; } catch { return null; }
}
const colorCode = c => COLOR_CODES[String(c).toLowerCase()] || String(c).normalize("NFKD").replace(/[^A-Za-z]/g, "").slice(0, 4).toUpperCase();
const skuOf = (id, color, size) => "SWC-" + String(id).toUpperCase() + "-" + colorCode(color) + "-" + size;

function imagesByColor(map) {
  if (!map || typeof map !== "object") return null;
  const out = {};
  for (const [color, set] of Object.entries(map)) {
    const back = safeImage(set?.back), front = safeImage(set?.front);
    if (back || front) out[color] = { back, front };
  }
  return Object.keys(out).length ? out : null;
}

// Coleção com "hidden": true sai do site inteiro (vitrine, página da peça e checkout) sem apagar nada.
const hiddenCollections = () => new Set((catalog.collections || []).filter(c => c && c.hidden === true).map(c => c.id));

// Ficha técnica do modelo-base (detalhes, medidas, cuidados), compartilhada pelas peças do mesmo modelo.
function modelSpec(name) {
  const m = catalog.models && catalog.models[name];
  if (!m) return null;
  return { detalhes: Array.isArray(m.detalhes) ? m.detalhes : [], medidas: m.medidas || null, cuidados: Array.isArray(m.cuidados) ? m.cuidados : [] };
}

function products() {
  const hiddenCols = hiddenCollections();
  return (catalog.products || [])
    .filter(p => p && p.active === true && !hiddenCols.has(p.collection) && typeof p.id === "string" && Number.isSafeInteger(p.priceCents) && p.priceCents > 0)
    .map(p => {
      const colors = Array.isArray(p.colors) && p.colors.length ? p.colors : Object.keys(p.imagesByColor || {});
      const sizes = Array.isArray(p.sizes) && p.sizes.length ? p.sizes : (catalog.defaultSizes || DEFAULT_SIZES);
      return {
        id: p.id, name: p.name, category: p.category || "Camiseta Oversized", description: p.description || "",
        collection: p.collection || null, priceCents: p.priceCents, model: p.model || "Camiseta Oversized",
        defaultColor: colors.includes(p.defaultColor) ? p.defaultColor : colors[0] || null,
        imagesByColor: imagesByColor(p.imagesByColor), lookbook: safeImage(p.lookbook), images: [],
        variants: colors.flatMap(color => sizes.map(size => ({ sku: skuOf(p.id, color, size), color, colorCode: colorCode(color), size }))),
        productionRef: typeof p.guboProductCode === "string" ? p.guboProductCode : null,
        story: typeof p.story === "string" ? p.story : "",
        spec: modelSpec(p.model || "Camiseta Oversized"),
        hidden: p.hidden === true,
        noShipping: p.noShipping === true
      };
    });
}

function collections() {
  return (catalog.collections || []).filter(c => c && c.hidden !== true && typeof c.id === "string" && typeof c.name === "string")
    .map(c => ({ id: c.id, name: c.name, status: c.status === "soon" ? "soon" : "open" }));
}

// SKU da Gubo usado só para cotar o frete (todas as peças usam o mesmo modelo de camiseta).
const shippingProxySku = () => (catalog.shipping && typeof catalog.shipping.proxySku === "string") ? catalog.shipping.proxySku : null;

module.exports = { products, collections, shippingProxySku, safeImage };
