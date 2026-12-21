// SWC — Busca e compartilhamento: endereço único, sitemap e página da peça já pronta no HTML.
// - Endereço oficial: https://swampchill.com.br (o "www" é redirecionado para ele).
// - /sitemap.xml é gerado a partir do catálogo (só peças visíveis).
// - Cada peça tem endereço próprio, /camiseta-oversized-<id>, com título, descrição, imagem,
//   canonical, dados estruturados e o conteúdo principal já no HTML (sem depender de JavaScript).
"use strict";
const fs = require("fs");
const path = require("path");
const { products, collections } = require("./catalog-server");

const ORIGIN = (process.env.SITE_ORIGIN || "https://swampchill.com.br").replace(/\/+$/, "");
const CANONICAL_HOST = new URL(ORIGIN).host;
const PRODUCT_PREFIX = "/camiseta-oversized-";
const STATIC_PAGES = ["/", "/sobre.html", "/faq.html", "/trocas.html", "/privacidade.html", "/contato.html"];

const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const abs = u => (u ? (u.startsWith("http") ? u : ORIGIN + u) : null);
const money = c => "R$ " + (c / 100).toFixed(2).replace(".", ",");
const productUrl = id => ORIGIN + PRODUCT_PREFIX + id;

// Peças que aparecem no site (sem coleção escondida e sem itens ocultos, como o produto de teste).
function visibleProducts() { return products().filter(p => !p.hidden); }
function findProduct(id) { return visibleProducts().find(p => p.id === id) || null; }

// "www.swampchill.com.br" → endereço oficial. Devolve a URL de destino ou null.
// A API não é redirecionada: o navegador chama /api/* no mesmo endereço e um 301 quebraria a chamada.
function hostRedirect(req) {
  if (String(req.url).startsWith("/api/")) return null;
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().toLowerCase();
  if (host === "www." + CANONICAL_HOST) return ORIGIN + req.url;
  return null;
}

// Endereço antigo /produto.html?p=<id> → endereço novo da peça (mantém ?cor=).
function legacyProductRedirect(url) {
  if (url.pathname !== "/produto.html") return null;
  const id = url.searchParams.get("p");
  if (!id || !findProduct(id)) return null;
  const cor = url.searchParams.get("cor");
  return PRODUCT_PREFIX + id + (cor ? "?cor=" + encodeURIComponent(cor) : "");
}

function sitemap() {
  const today = new Date().toISOString().slice(0, 10);
  const urls = STATIC_PAGES.map(p => ({ loc: ORIGIN + p, image: null }))
    .concat(visibleProducts().map(p => ({ loc: productUrl(p.id), image: abs(firstPhoto(p)) })));
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' +
    urls.map(u => "  <url><loc>" + esc(u.loc) + "</loc><lastmod>" + today + "</lastmod>" +
      (u.image ? "<image:image><image:loc>" + esc(u.image) + "</image:loc></image:image>" : "") + "</url>").join("\n") +
    "\n</urlset>\n";
}

function firstPhoto(p) {
  const set = p.imagesByColor && (p.imagesByColor[p.defaultColor] || Object.values(p.imagesByColor)[0]);
  return set ? set.back || set.front : null;
}

// Textos da peça, usados no HTML do servidor e pelo produto.js (mesma fórmula nos dois lados).
function productTexts(p) {
  const col = collections().find(c => c.id === p.collection);
  const colors = [...new Set(p.variants.map(v => v.color))];
  return {
    title: p.name + " · Camiseta Oversized | Swamp Chill",
    description: "Camiseta oversized " + p.name + " da Swamp Chill" + (col ? ", coleção " + col.name : "") +
      ". 100% algodão, 240 g/m², estampa DTF. " + (colors.length ? "Cores: " + colors.join(", ") + ". " : "") +
      money(p.priceCents) + ", feita sob demanda.",
    collection: col ? col.name : null,
    colors
  };
}

function productJsonLd(p, t) {
  const url = productUrl(p.id);
  const images = Object.values(p.imagesByColor || {}).flatMap(s => [s.back, s.front]).filter(Boolean).map(abs);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product", "@id": url + "#peca", name: p.name, url, description: t.description,
        category: "Camiseta Oversized", brand: { "@type": "Brand", name: "Swamp Chill" },
        image: images, sku: "SWC-" + p.id.toUpperCase(), material: "100% algodão",
        color: t.colors.join(", ") || undefined,
        offers: {
          "@type": "Offer", url, priceCurrency: "BRL", price: (p.priceCents / 100).toFixed(2),
          availability: "https://schema.org/MadeToOrder", itemCondition: "https://schema.org/NewCondition",
          seller: { "@type": "Organization", name: "Swamp Chill" },
          hasMerchantReturnPolicy: {
            "@type": "MerchantReturnPolicy", applicableCountry: "BR",
            returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
            merchantReturnDays: 7, returnMethod: "https://schema.org/ReturnByMail", returnFees: "https://schema.org/FreeReturn"
          }
        }
      },
      {
        "@type": "BreadcrumbList", itemListElement: [
          { "@type": "ListItem", position: 1, name: "Coleções", item: ORIGIN + "/#colecao" },
          ...(t.collection ? [{ "@type": "ListItem", position: 2, name: t.collection, item: ORIGIN + "/#colecao=" + encodeURIComponent(p.collection) }] : []),
          { "@type": "ListItem", position: t.collection ? 3 : 2, name: p.name, item: url }
        ]
      }
    ]
  };
}

// Monta o HTML da peça a partir de views/produto.html. O produto.js depois troca o conteúdo pela página completa.
let template = null, templateMtime = 0;
// O modelo fica fora de public/: a hospedagem entrega direto os arquivos de public/ sem passar pelo server.js.
function productTemplate() {
  const file = path.join(__dirname, "..", "views", "produto.html");
  const m = fs.statSync(file).mtimeMs;
  if (!template || m !== templateMtime) { template = fs.readFileSync(file, "utf8"); templateMtime = m; }
  return template;
}

function renderProduct(publicDir, id) {
  const p = findProduct(id);
  if (!p) return null;
  const t = productTexts(p);
  const url = productUrl(p.id);
  const fit = String(p.model || "").replace(/^Camiseta\s+/i, "").trim();
  const photo = abs(firstPhoto(p));
  // Prévia de link (WhatsApp/Instagram): JPG 1200x630 gerado por tools/og.py; sem ele, a foto da peça.
  const ogFile = path.join(publicDir, "assets", "og", p.id + ".jpg");
  const ogImage = fs.existsSync(ogFile) ? ORIGIN + "/assets/og/" + p.id + ".jpg" : photo || ORIGIN + "/assets/og.jpg";
  const head =
    '  <title>' + esc(t.title) + '</title>\n' +
    '  <meta name="description" content="' + esc(t.description) + '">\n' +
    '  <link rel="canonical" href="' + esc(url) + '">\n' +
    '  <meta property="og:title" content="' + esc(p.name + " · Swamp Chill") + '">\n' +
    '  <meta property="og:description" content="' + esc(t.description) + '">\n' +
    '  <meta property="og:url" content="' + esc(url) + '">\n' +
    (ogImage.endsWith(".jpg") ? '  <meta property="og:image:width" content="1200">\n  <meta property="og:image:height" content="630">\n' : "") +
    '  <meta property="og:image:alt" content="' + esc("Camiseta " + p.name + ", costas e frente") + '">\n' +
    '  <meta property="product:price:amount" content="' + (p.priceCents / 100).toFixed(2) + '">\n' +
    '  <meta property="product:price:currency" content="BRL">\n' +
    '  <script type="application/ld+json">' + JSON.stringify(productJsonLd(p, t)).replace(/</g, "\\u003c") + '</script>\n';
  const body =
    '<section class="p-product" id="produto" aria-live="polite">\n' +
    '      <div class="p-ssr">\n' +
    (photo ? '        <img src="' + esc(firstPhoto(p)) + '" alt="' + esc("Costas da camiseta " + p.name + (p.defaultColor ? " na cor " + p.defaultColor : "")) + '" width="900" height="1125">\n' : "") +
    '        <h1 class="p-title">' + esc(p.name) + (fit ? ' <em class="fit-tag">' + esc(fit.toLowerCase()) + '</em>' : '') + '</h1>\n' +
    '        <p class="p-price">' + money(p.priceCents) + '</p>\n' +
    '        <p>' + esc(t.description) + '</p>\n' +
    '      </div>\n    </section>';
  let html = productTemplate()
    .replace(/  <title>[\s\S]*?<\/title>\n/, "")
    .replace(/  <meta name="description" content="[^"]*">\n/, "")
    .replace(/  <meta property="og:title" content="[^"]*">\n/, "")
    .replace('<meta property="og:type" content="website">', '<meta property="og:type" content="product">')
    .replace(/<meta property="og:image" content="[^"]*">/, '<meta property="og:image" content="' + esc(ogImage) + '">')
    .replace("</head>", head + "</head>")
    .replace(/<section class="p-product" id="produto" aria-live="polite">[\s\S]*?<\/section>/, body)
    .replace('<a id="crumb-collection" href="/#colecao">—</a>', '<a id="crumb-collection" href="/#colecao=' + esc(encodeURIComponent(p.collection || "")) + '">' + esc(t.collection || "Coleção") + '</a>')
    .replace('<span id="crumb-name" aria-current="page">—</span>', '<span id="crumb-name" aria-current="page">' + esc(p.name) + '</span>');
  return html;
}

module.exports = { ORIGIN, PRODUCT_PREFIX, hostRedirect, legacyProductRedirect, sitemap, renderProduct };
