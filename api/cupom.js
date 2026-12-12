// SWC — Prévia do cupom no checkout: diz se o código vale e quanto desconta.
// POST { code, items, email?, cpf? }. O desconto de verdade é recalculado ao criar o pedido.
"use strict";
const { priceItems } = require("../lib/cart-server");
const { tx, isConfigured } = require("../lib/db-server");
const C = require("../lib/cupons-server");
const { idDaSessao } = require("../lib/conta-server");
const usage = new Map();

function limited(req) {
  const id = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim().slice(0, 90);
  const now = Date.now(), list = (usage.get(id) || []).filter(t => now - t < 60000);
  list.push(now); usage.set(id, list);
  if (usage.size > 500) for (const [k, v] of usage) if (!v.length || now - v[v.length - 1] > 60000) usage.delete(k);
  return list.length > 12;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "method_not_allowed" }); }
  if (!isConfigured()) return res.status(503).json({ error: "not_configured" });
  if (limited(req)) return res.status(429).json({ error: "too_many_requests" });
  const b = req.body && typeof req.body === "object" ? req.body : {};
  const codigo = C.normCodigo(b.code);
  if (!codigo) return res.status(422).json({ error: "coupon_invalid" });
  const priced = priceItems(b.items);
  if (priced.error) return res.status(422).json({ error: priced.error });
  const email = typeof b.email === "string" && b.email.length <= 160 ? b.email.trim().toLowerCase() : "";
  const cpf = String(b.cpf || "").replace(/\D/g, "").slice(0, 11);
  const env = process.env.SWC_CHECKOUT === "enabled" ? "production" : "test";
  try {
    const customerId = await idDaSessao(req);
    const r = await tx(async cx => {
      const c = await C.buscarCupom(cx, codigo);
      if (!c) return { error: "coupon_invalid" };
      if ((email || cpf || customerId) && await C.jaUsou(cx, c, { email, cpf, customerId }, env)) return { error: "coupon_used" };
      const d = C.calcularDesconto(c, priced.subtotalCents, 0);
      return { code: c.codigo, type: c.tipo, label: C.descricao(c), piecesDiscountCents: d.pecasCents, freeShipping: c.tipo === "frete" };
    });
    if (r.error) return res.status(422).json(r);
    return res.status(200).json(r);
  } catch (e) {
    console.error("cupom_falhou", e && (e.code || e.message));
    return res.status(502).json({ error: "unavailable" });
  }
};
