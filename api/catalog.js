// Catálogo SWC servido a partir do catálogo próprio (data/catalog.json).
"use strict";
const { products, collections } = require("../lib/catalog-server");

module.exports = function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "method_not_allowed" }); }
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=600");
  res.setHeader("X-Content-Type-Options", "nosniff");
  return res.status(200).json({ version: 3, source: "swc", collections: collections(), products: products() });
};
