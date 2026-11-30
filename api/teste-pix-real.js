// SWC — Teste real de pagamento: Pix de R$ 1,00 em PRODUÇÃO, para conferir o caminho inteiro
// (Mercado Pago de verdade → webhook → banco → e-mail de aviso → aviso no SWC Central).
// Não envolve a Gubo: não há frete, endereço nem pedido de produção.
// Só funciona com SWC_TESTE_REAL=enabled e MP_ACCESS_TOKEN (APP_USR-...). Valor fixo no servidor.
"use strict";

const { dbRpc, dbRequest, isConfigured: databaseConfigured } = require("../lib/db-server");
const { createPixOrder, getOrder, isConfigured: mpConfigured } = require("../lib/mercadopago-server");

const PRODUTO = { code: "SWC-TESTE", sku: "SWC-TESTE-PIX-1", name: "Teste de pagamento SWC (R$ 1,00)", cents: 100 };
const usage = new Map();

function limited(req) {
  const id = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].slice(0, 90);
  const now = Date.now();
  const list = (usage.get(id) || []).filter(t => now - t < 600000);
  list.push(now); usage.set(id, list);
  return list.length > 5;
}

function validCpf(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  for (const len of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    if ((sum * 10) % 11 % 10 !== Number(cpf[len])) return false;
  }
  return true;
}

function resposta(order, pix) {
  return {
    status: "awaiting_payment", orderReference: order.order_reference, totalCents: order.total_cents,
    pix: { qrCode: pix.qrCode, qrCodeBase64: pix.qrCodeBase64, ticketUrl: pix.ticketUrl, expiresAt: pix.expiresAt }
  };
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method === "GET") {
    return res.status(200).json({ enabled: process.env.SWC_TESTE_REAL === "enabled" && mpConfigured("production") && databaseConfigured(), totalCents: PRODUTO.cents });
  }
  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "method_not_allowed" }); }
  if (process.env.SWC_TESTE_REAL !== "enabled" || !mpConfigured("production") || !databaseConfigured()) return res.status(503).json({ error: "teste_real_desligado" });
  if (limited(req)) return res.status(429).json({ error: "too_many_requests" });

  const b = req.body && typeof req.body === "object" ? req.body : {};
  const key = typeof b.idempotencyKey === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b.idempotencyKey) ? b.idempotencyKey.toLowerCase() : null;
  const name = typeof b.name === "string" ? b.name.replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim() : "";
  const email = typeof b.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(b.email.trim()) && b.email.length <= 160 ? b.email.trim().toLowerCase() : null;
  const cpf = String(b.cpf || "").replace(/\D/g, "");
  if (!key) return res.status(422).json({ error: "invalid_idempotency_key" });
  if (name.length < 5 || name.length > 120 || !name.includes(" ")) return res.status(422).json({ error: "invalid_name" });
  if (!email) return res.status(422).json({ error: "invalid_email" });
  if (!validCpf(cpf)) return res.status(422).json({ error: "invalid_cpf" });

  let stage = "order";
  try {
    const order = await dbRpc("swc_create_order", {
      idempotency_key: key, environment: "production",
      customer_name: name, customer_email: email, customer_phone: null, customer_document: cpf,
      shipping_address: null, shipping_postal_code: null, shipping_service_code: "sem-envio", shipping_service_name: "Sem envio (teste de pagamento)",
      shipping_quote_expires_at: null, shipping_cents: 0, subtotal_cents: PRODUTO.cents,
      items: [{ gubo_product_code: PRODUTO.code, gubo_variant_sku: PRODUTO.sku, product_name: PRODUTO.name, color_name: null, size_label: null, quantity: 1, unit_price_cents: PRODUTO.cents }]
    });
    if (!order.created && order.status !== "draft") {
      if (order.status !== "awaiting_payment") return res.status(409).json({ error: "order_already_processed", orderReference: order.order_reference });
      stage = "existing_payment";
      const payments = await dbRequest("swc_payments", { params: { select: "provider_order_id", order_id: "eq." + order.order_id, order: "created_at.desc", limit: "1" } });
      return res.status(200).json(resposta(order, await getOrder(payments?.[0]?.provider_order_id, "production")));
    }
    stage = "payment";
    const [firstName, ...rest] = name.split(" ");
    const pix = await createPixOrder({
      environment: "production", idempotencyKey: "swc-pix-" + order.order_id, externalReference: order.order_reference,
      totalCents: order.total_cents, payer: { email, firstName, lastName: rest.join(" "), cpf }
    });
    if (!pix.providerOrderId || !pix.qrCode) return res.status(502).json({ error: "pix_unavailable" });
    stage = "record";
    await dbRpc("swc_record_payment", {
      order_id: order.order_id, amount_cents: order.total_cents, idempotency_key: "swc-pix-" + order.order_id,
      provider_order_id: pix.providerOrderId, provider_payment_id: pix.providerPaymentId,
      expires_at: pix.expiresAt || new Date(Date.now() + 30 * 60000).toISOString()
    });
    return res.status(201).json(resposta(order, pix));
  } catch (error) {
    console.error("teste_pix_real_failed", stage, error?.message, error?.status || null, error?.code || null);
    return res.status(502).json({ error: "checkout_failed", phase: stage, code: error?.code || null });
  }
};
