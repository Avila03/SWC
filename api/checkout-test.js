// SWC — Checkout Pix. Este arquivo atende o modo de TESTE (/api/checkout-test); api/checkout.js usa o mesmo
// código no modo de PRODUÇÃO (/api/checkout), com cobrança real.
// Cria o pedido no banco (MySQL) (transacional e idempotente) e gera a cobrança Pix no Mercado Pago.
// Teste: só com SWC_TEST_CHECKOUT=enabled, chave gubo_test_ e MP_TEST_ACCESS_TOKEN.
// Produção: só com SWC_CHECKOUT=enabled, chave de produção da Gubo e MP_ACCESS_TOKEN (APP_USR-).
// O retorno do navegador NUNCA confirma pagamento; a confirmação virá do webhook assinado.
"use strict";

const { quoteShipping } = require("../lib/gubo-server");
const { shippingProxySku } = require("../lib/catalog-server");
const { priceItems } = require("../lib/cart-server");
const { dbRpc, dbRequest, isConfigured: databaseConfigured } = require("../lib/db-server");
const crypto = require("crypto");
const { createPixOrder, createCardOrder, getOrder, isConfigured: mpConfigured } = require("../lib/mercadopago-server");
const { aplicarOrder } = require("../lib/pagamentos");
const { idDaSessao } = require("../lib/conta-server");

const UF = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));
const usage = new Map();

function respond(res, status, body) { return res.status(status).json(body); }

function limited(req) {
  const id = String(req.headers["x-vercel-forwarded-for"] || req.headers["x-forwarded-for"] || "unknown").split(",")[0].slice(0, 90);
  const now = Date.now();
  const list = (usage.get(id) || []).filter(t => now - t < 60000);
  list.push(now); usage.set(id, list);
  if (usage.size > 250) for (const [k, v] of usage) if (!v.length || now - v[v.length - 1] > 60000) usage.delete(k);
  return list.length > 5;
}

function text(value, min, max) {
  if (typeof value !== "string") return null;
  const clean = value.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim();
  return clean.length >= min && clean.length <= max ? clean : null;
}

function validCpf(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  for (const len of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const digit = (sum * 10) % 11 % 10;
    if (digit !== Number(cpf[len])) return false;
  }
  return true;
}

function validateInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: "invalid_request" };
  const idempotencyKey = typeof input.idempotencyKey === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.idempotencyKey)
    ? input.idempotencyKey.toLowerCase() : null;
  if (!idempotencyKey) return { error: "invalid_idempotency_key" };
  if (input.consent !== true) return { error: "consent_required" };

  const c = input.customer || {};
  const name = text(c.name, 5, 120);
  const email = typeof c.email === "string" && c.email.length <= 160 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c.email.trim()) ? c.email.trim().toLowerCase() : null;
  const phone = String(c.phone || "").replace(/\D/g, "");
  const cpf = String(c.cpf || "").replace(/\D/g, "");
  if (!name || !name.includes(" ")) return { error: "invalid_name" };
  if (!email) return { error: "invalid_email" };
  if (!/^\d{10,11}$/.test(phone)) return { error: "invalid_phone" };
  if (!validCpf(cpf)) return { error: "invalid_cpf" };

  const a = input.address || {};
  const cep = String(a.cep || "").replace(/\D/g, "");
  const address = {
    street: text(a.street, 2, 120),
    number: text(a.number, 1, 12),
    complement: a.complement ? text(a.complement, 1, 80) : null,
    district: text(a.district, 2, 80),
    city: text(a.city, 2, 80),
    state: typeof a.state === "string" && UF.has(a.state.toUpperCase()) ? a.state.toUpperCase() : null
  };
  if (!/^\d{8}$/.test(cep)) return { error: "invalid_cep" };
  if (!address.street || !address.number || !address.district || !address.city || !address.state ||
      (a.complement && !address.complement)) return { error: "invalid_address" };

  const service = typeof input.shippingService === "string" && /^[A-Za-z0-9._:-]{1,60}$/.test(input.shippingService)
    ? input.shippingService : null;
  if (!service) return { error: "invalid_shipping_service" };

  const method = input.method === "card" ? "card" : "pix";
  let card = null;
  if (method === "card") {
    const c = input.card || {};
    const installments = Number(c.installments);
    if (typeof c.token !== "string" || !/^[A-Za-z0-9_-]{8,200}$/.test(c.token) ||
        typeof c.paymentMethodId !== "string" || !/^[a-z_]{2,30}$/.test(c.paymentMethodId) ||
        !["credit_card", "debit_card"].includes(c.paymentTypeId) ||
        !Number.isInteger(installments) || installments < 1 || installments > 12) return { error: "invalid_card" };
    card = { token: c.token, paymentMethodId: c.paymentMethodId, paymentTypeId: c.paymentTypeId, installments };
  }

  let coupon = null;
  if (input.coupon != null && input.coupon !== "") {
    coupon = typeof input.coupon === "string" && /^[A-Za-z0-9_-]{3,30}$/.test(input.coupon.trim()) ? input.coupon.trim().toUpperCase() : null;
    if (!coupon) return { error: "coupon_invalid" };
  }

  return { idempotencyKey, name, email, phone, cpf, cep, address, service, items: input.items, method, card, coupon };
}

// Mensagem para o cliente a partir do motivo da recusa do cartão (sem dados do cartão).
function motivoRecusa(detalhe) {
  const d = String(detalhe || "").toLowerCase();
  const M = (titulo, dica, campo) => ({ titulo, dica, campo: campo || null });
  if (/insufficient_amount|insufficient_funds/.test(d)) return M("Saldo ou limite insuficiente.", "Tente outro cartão ou pague com Pix.");
  if (/security_code|cvv/.test(d)) return M("Código de segurança incorreto.", "Confira os 3 ou 4 números no verso do cartão.", "cvv");
  if (/bad_filled_date|expiration|expired_card|card_expired/.test(d)) return M("Validade do cartão incorreta ou vencida.", "Confira mês e ano.", "date");
  if (/bad_filled_card_number|invalid_card_number|card_number/.test(d)) return M("Número do cartão incorreto.", "Confira o número e tente de novo.", "number");
  if (/bad_filled|insufficient_data|invalid_users|identification/.test(d)) return M("Algum dado não confere com o cartão.", "Confira nome e CPF do titular, como aparecem no cartão.", "holder");
  if (/call_for_authorize|rejected_call/.test(d)) return M("O banco pediu para você autorizar a compra.", "Autorize no app do banco ou ligue para ele e tente de novo.");
  if (/card_disabled|card_error|inactive/.test(d)) return M("Cartão bloqueado ou sem compras on-line.", "Ative o cartão para compras on-line no app do banco ou use outro.");
  if (/duplicated/.test(d)) return M("Pagamento repetido.", "Esse pagamento já foi feito agora há pouco. Confira seu e-mail antes de tentar de novo.");
  if (/max_attempts/.test(d)) return M("Muitas tentativas com este cartão.", "Espere um pouco, use outro cartão ou pague com Pix.");
  if (/high_risk|blacklist|fraud|prevention/.test(d)) return M("Pagamento recusado pela análise de segurança.", "Isso não é um problema com você: tente outro cartão ou pague com Pix.");
  if (/by_issuer|by_bank|rejected_other|other_reason/.test(d)) return M("O banco do cartão recusou o pagamento.", "Fale com o seu banco, tente outro cartão ou pague com Pix.");
  if (/amount|min/.test(d)) return M("Valor não aceito para cartão.", "Pague com Pix.");
  return M("Pagamento não aprovado.", "Confira os dados, tente outro cartão ou pague com Pix.");
}

function pixResponse(order, pix, env) {
  return {
    status: "awaiting_payment",
    sandbox: env !== "production",
    orderReference: order.order_reference,
    totalCents: order.total_cents,
    pix: {
      qrCode: pix.qrCode,
      qrCodeBase64: pix.qrCodeBase64,
      ticketUrl: pix.ticketUrl,
      expiresAt: pix.expiresAt
    },
    message: env === "production" ? "Pix gerado. A confirmação do pagamento acontece pelo Mercado Pago."
      : "Pix de teste gerado. A confirmação do pagamento só acontece pelo webhook do Mercado Pago."
  };
}

function modoLigado(env) {
  const guboKey = process.env.GUBO_ORDERS_API_KEY;
  if (env === "production") {
    return process.env.SWC_CHECKOUT === "enabled" && typeof guboKey === "string" && guboKey.length > 10 &&
      !guboKey.startsWith("gubo_test_") && mpConfigured("production") && databaseConfigured();
  }
  return process.env.SWC_TEST_CHECKOUT === "enabled" && typeof guboKey === "string" && guboKey.startsWith("gubo_test_") &&
    mpConfigured("test") && databaseConfigured();
}

const handlerFor = (env) => async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return respond(res, 405, { error: "method_not_allowed" }); }

  // Trava principal: sem a flag explícita e as chaves do mesmo ambiente, nenhum pedido é criado.
  if (process.env[env === "production" ? "SWC_CHECKOUT" : "SWC_TEST_CHECKOUT"] !== "enabled") return respond(res, 503, { error: "checkout_disabled" });
  if (!modoLigado(env)) return respond(res, 503, { error: env === "production" ? "checkout_not_configured" : "test_mode_not_configured" });
  const guboKey = process.env.GUBO_ORDERS_API_KEY;
  if (limited(req)) return respond(res, 429, { error: "too_many_requests" });
  if (!String(req.headers["content-type"] || "").toLowerCase().includes("application/json")) return respond(res, 415, { error: "json_required" });
  if (Number(req.headers["content-length"] || 0) > 6000) return respond(res, 413, { error: "payload_too_large" });

  const input = validateInput(req.body);
  if (input.error) return respond(res, 422, { error: input.error });
  const priced = priceItems(input.items);
  if (priced.error) return respond(res, 422, { error: priced.error });

  let stage = "catalog";
  try {
    // 1. Revalida variantes e frete diretamente na Gubo (preço do navegador é ignorado).
    // 1. Frete recotado no servidor (modelo de referência na Gubo); preço do navegador é ignorado.
    let quote, shipping;
    if (priced.noShipping) {
      // produto de teste sem envio: nada de Gubo
      if (input.service !== "sem-envio") return respond(res, 409, { error: "shipping_option_changed" });
      quote = { expiresAt: null };
      shipping = { service: "sem-envio", name: "Sem envio (produto de teste)", priceCents: 0 };
    } else {
      const proxy = shippingProxySku();
      if (!proxy) return respond(res, 503, { error: "shipping_not_configured" });
      stage = "quote";
      quote = await quoteShipping(guboKey, input.cep, [{ sku: proxy, quantidade: priced.quantity }]);
      if (quote.state === "pending") return respond(res, 202, { status: "pending", error: "quote_pending" });
      if (quote.state !== "ready") return respond(res, 502, { error: "gubo_quote_failed" });
      shipping = quote.options.find(o => o.service === input.service);
      if (!shipping) return respond(res, 409, { error: "shipping_option_changed" });
    }

    // 2. Pedido transacional e idempotente no banco (MySQL).
    stage = "order";
    const customerId = input.coupon ? await idDaSessao(req) : null;
    const order = await dbRpc("swc_create_order", {
      coupon_code: input.coupon,
      customer_id: customerId,
      idempotency_key: input.idempotencyKey,
      environment: env,
      customer_name: input.name,
      customer_email: input.email,
      customer_phone: input.phone,
      customer_document: input.cpf,
      shipping_address: input.address,
      shipping_postal_code: input.cep,
      shipping_service_code: shipping.service,
      shipping_service_name: shipping.name,
      shipping_quote_expires_at: quote.expiresAt,
      shipping_cents: shipping.priceCents,
      subtotal_cents: priced.subtotalCents,
      items: priced.lines.map(l => ({
        gubo_product_code: l.productCode,
        gubo_variant_sku: l.sku,
        product_name: l.productName,
        color_name: l.color,
        size_label: l.size,
        quantity: l.quantity,
        unit_price_cents: l.unitPriceCents
      }))
    });

    // 3b. Cartão: cobra na hora (o token vale uma vez; cada tentativa tem chave própria).
    if (input.method === "card") {
      if (order.status !== "draft" && order.status !== "awaiting_payment") return respond(res, 409, { error: "order_already_processed", orderReference: order.order_reference });
      stage = "card";
      const [firstName, ...rest] = input.name.split(" ");
      const tentativa = "swc-card-" + order.order_id + "-" + crypto.createHash("sha256").update(input.card.token).digest("hex").slice(0, 16);
      const r = await createCardOrder({
        environment: env, idempotencyKey: tentativa, externalReference: order.order_reference, totalCents: order.total_cents,
        payer: { email: input.email, firstName, lastName: rest.join(" "), cpf: input.cpf }, card: input.card
      });
      stage = "record";
      await dbRpc("swc_record_payment", {
        order_id: order.order_id, amount_cents: order.total_cents, idempotency_key: tentativa, method: "card",
        provider_order_id: r.id, provider_payment_id: r.paymentId
      });
      stage = "apply";
      const aplicado = await aplicarOrder(r, { eventType: "card_checkout" });
      const st = aplicado.paymentStatus;
      console.log("checkout_cartao", env, st, r.paymentStatusDetail || r.statusDetail || "");
      if (st === "approved") return respond(res, 201, { status: "paid", method: "card", orderReference: order.order_reference, totalCents: order.total_cents });
      if (st === "pending" || st === "in_process") return respond(res, 202, { status: "in_process", method: "card", orderReference: order.order_reference, totalCents: order.total_cents });
      const motivo = motivoRecusa(r.paymentStatusDetail || r.statusDetail);
      return respond(res, 402, { error: "card_rejected", message: motivo.titulo + " " + motivo.dica, reason: motivo, orderReference: order.order_reference });
    }

    // 3. Repetição da mesma chave: devolve o Pix já existente em vez de cobrar de novo.
    if (!order.created && order.status !== "draft") {
      if (order.status !== "awaiting_payment") return respond(res, 409, { error: "order_already_processed", orderReference: order.order_reference });
      stage = "existing_payment";
      const payments = await dbRequest("swc_payments", {
        params: { select: "provider_order_id", order_id: "eq." + order.order_id, order: "created_at.desc", limit: "1" }
      });
      const pix = await getOrder(payments?.[0]?.provider_order_id, env);
      return respond(res, 200, pixResponse(order, pix, env));
    }

    // 4. Cobrança Pix de teste com chave idempotente estável por pedido.
    stage = "payment";
    const [firstName, ...rest] = input.name.split(" ");
    const pix = await createPixOrder({
      environment: env,
      idempotencyKey: "swc-pix-" + order.order_id,
      externalReference: order.order_reference,
      totalCents: order.total_cents,
      payer: { email: input.email, firstName, lastName: rest.join(" "), cpf: input.cpf }
    });
    if (!pix.providerOrderId || !pix.qrCode) return respond(res, 502, { error: "pix_unavailable" });

    stage = "record";
    await dbRpc("swc_record_payment", {
      order_id: order.order_id,
      amount_cents: order.total_cents,
      idempotency_key: "swc-pix-" + order.order_id,
      provider_order_id: pix.providerOrderId,
      provider_payment_id: pix.providerPaymentId,
      expires_at: pix.expiresAt || new Date(Date.now() + 30 * 60000).toISOString()
    });
    return respond(res, 201, pixResponse(order, pix, env));
  } catch (error) {
    // Sem dados pessoais nos logs: só etapa e códigos curtos.
    console.error(env === "production" ? "checkout_failed" : "checkout_test_failed", stage, error?.message, error?.status || null, error?.code || null, error?.detail || "");
    if (error?.name === "AbortError") return respond(res, 504, { error: "upstream_timeout", phase: stage });
    if (stage === "order" && (error?.code === "coupon_invalid" || error?.code === "coupon_used")) return respond(res, 409, { error: error.code });
    if (stage === "card" && error?.message === "mp_card_failed" && error.status >= 400 && error.status < 500) {
      const motivo = motivoRecusa(error.detail || error.code);
      return respond(res, 402, { error: "card_rejected", message: motivo.titulo + " " + motivo.dica, reason: motivo });
    }
    return respond(res, 502, { error: "checkout_failed", phase: stage, code: error?.code || null });
  }
};

module.exports = handlerFor("test");
module.exports.handlerFor = handlerFor;
module.exports.modoLigado = modoLigado;
