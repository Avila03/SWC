// Mercado Pago — Checkout API (Orders), somente server-side.
// Teste: MP_TEST_ACCESS_TOKEN. Produção (por enquanto só o teste real de R$ 1): MP_ACCESS_TOKEN.
// Nunca importar no navegador. Nunca registrar tokens ou respostas completas em logs.
"use strict";

const BASE = "https://api.mercadopago.com";

function tokenFor(environment = "test") {
  if (environment === "production") {
    const token = process.env.MP_ACCESS_TOKEN;
    // credencial de produção do Mercado Pago começa com APP_USR-; nunca aceitar a de teste aqui
    if (typeof token !== "string" || !token.trim().startsWith("APP_USR-")) throw new Error("mp_not_configured");
    return token.trim();
  }
  const token = process.env.MP_TEST_ACCESS_TOKEN;
  if (typeof token !== "string" || token.trim().length <= 20) throw new Error("mp_not_configured");
  return token.trim();
}
const testToken = () => tokenFor("test");

async function mpRequest(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 12000);
  try {
    const response = await fetch(BASE + path, {
      method: options.method || "GET",
      headers: {
        Authorization: "Bearer " + tokenFor(options.environment),
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.idempotencyKey ? { "X-Idempotency-Key": options.idempotencyKey } : {})
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      redirect: "error",
      cache: "no-store",
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    return { status: response.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function centsToAmount(cents) {
  return (cents / 100).toFixed(2);
}

// Extrai só o necessário para exibir o Pix; não devolve o payload bruto.
function pixFromOrder(order) {
  const payment = Array.isArray(order?.transactions?.payments) ? order.transactions.payments[0] : null;
  const method = payment?.payment_method || {};
  return {
    providerOrderId: typeof order?.id === "string" ? order.id : null,
    providerPaymentId: typeof payment?.id === "string" ? payment.id : null,
    orderStatus: typeof order?.status === "string" ? order.status : null,
    statusDetail: typeof order?.status_detail === "string" ? order.status_detail : null,
    qrCode: typeof method.qr_code === "string" ? method.qr_code : null,
    qrCodeBase64: typeof method.qr_code_base64 === "string" ? method.qr_code_base64 : null,
    ticketUrl: typeof method.ticket_url === "string" && method.ticket_url.startsWith("https://") ? method.ticket_url : null,
    expiresAt: typeof payment?.date_of_expiration === "string" ? payment.date_of_expiration : null
  };
}

async function createPixOrder({ idempotencyKey, externalReference, totalCents, payer, environment = "test" }) {
  const amount = centsToAmount(totalCents);
  const r = await mpRequest("/v1/orders", {
    method: "POST",
    environment,
    idempotencyKey,
    body: {
      type: "online",
      processing_mode: "automatic",
      external_reference: externalReference,
      total_amount: amount,
      transactions: {
        payments: [{
          amount,
          payment_method: { id: "pix", type: "bank_transfer" },
          expiration_time: "PT30M"
        }]
      },
      payer: {
        email: payer.email,
        first_name: payer.firstName,
        last_name: payer.lastName || undefined,
        identification: { type: "CPF", number: payer.cpf }
      }
    }
  });
  if (r.status !== 200 && r.status !== 201) {
    const code = r.data?.errors?.[0]?.code || r.data?.error || null;
    const error = new Error("mp_create_failed");
    error.status = r.status;
    error.code = typeof code === "string" ? code.slice(0, 60) : null;
    throw error;
  }
  return pixFromOrder(r.data);
}

async function getOrder(providerOrderId, environment = "test") {
  if (typeof providerOrderId !== "string" || !/^[A-Za-z0-9_-]{4,80}$/.test(providerOrderId)) {
    throw new Error("invalid_provider_order_id");
  }
  const r = await mpRequest("/v1/orders/" + encodeURIComponent(providerOrderId), { environment });
  if (r.status !== 200) {
    const error = new Error("mp_get_failed");
    error.status = r.status;
    throw error;
  }
  return pixFromOrder(r.data);
}

// Estado oficial da order para o webhook: só campos necessários, nunca dados do pagador.
// Estado oficial da order: só campos necessários, nunca dados do pagador.
function estadoDaOrder(o = {}) {
  const payment = Array.isArray(o.transactions?.payments) ? o.transactions.payments[0] : null;
  const amount = Number(o.total_amount);
  return {
    id: typeof o.id === "string" ? o.id : null,
    status: typeof o.status === "string" ? o.status : null,
    statusDetail: typeof o.status_detail === "string" ? o.status_detail : null,
    paymentStatus: typeof payment?.status === "string" ? payment.status : null,
    paymentStatusDetail: typeof payment?.status_detail === "string" ? payment.status_detail : null,
    paymentId: typeof payment?.id === "string" ? payment.id : null,
    externalReference: typeof o.external_reference === "string" ? o.external_reference : null,
    amountCents: Number.isFinite(amount) ? Math.round(amount * 100) : null
  };
}

async function getOrderStatus(providerOrderId, environment = "test") {
  if (typeof providerOrderId !== "string" || !/^[A-Za-z0-9_-]{4,80}$/.test(providerOrderId)) {
    throw new Error("invalid_provider_order_id");
  }
  const r = await mpRequest("/v1/orders/" + encodeURIComponent(providerOrderId), { environment });
  if (r.status !== 200) {
    const error = new Error("mp_get_failed");
    error.status = r.status;
    throw error;
  }
  return estadoDaOrder(r.data || {});
}

// Pagamento com cartão (token gerado no navegador pelo Card Payment Brick; o número do cartão nunca passa pelo servidor).
async function createCardOrder({ idempotencyKey, externalReference, totalCents, payer, card, environment = "test" }) {
  const amount = centsToAmount(totalCents);
  const r = await mpRequest("/v1/orders", {
    method: "POST",
    environment,
    idempotencyKey,
    timeoutMs: 20000,
    body: {
      type: "online",
      processing_mode: "automatic",
      external_reference: externalReference,
      total_amount: amount,
      transactions: {
        payments: [{
          amount,
          payment_method: {
            id: card.paymentMethodId,
            type: card.paymentTypeId,
            token: card.token,
            installments: card.installments,
            statement_descriptor: "SWAMPCHILL"
          }
        }]
      },
      payer: {
        email: payer.email,
        first_name: payer.firstName,
        last_name: payer.lastName || undefined,
        identification: { type: "CPF", number: payer.cpf }
      }
    }
  });
  // Recusa do cartão pode vir como 4xx com a order no corpo (na raiz ou em "data"); erros de requisição não trazem order.
  const corpo = r.data || {};
  const order = typeof corpo.id === "string" ? corpo : corpo.data && typeof corpo.data.id === "string" ? corpo.data : null;
  if (order && r.status < 500) return estadoDaOrder(order);
  const erro0 = Array.isArray(corpo.errors) ? corpo.errors[0] : null;
  const detalhes = Array.isArray(erro0?.details) ? erro0.details.filter(d => typeof d === "string").join(" ") : "";
  const error = new Error("mp_card_failed");
  error.status = r.status;
  error.code = typeof (erro0?.code || corpo.error) === "string" ? String(erro0?.code || corpo.error).slice(0, 60) : null;
  // só o motivo técnico (ex.: rejected_by_issuer), nunca dados do cartão
  error.detail = (detalhes + " " + (typeof erro0?.message === "string" ? erro0.message : "")).replace(/[^A-Za-z0-9_ :.-]/g, "").slice(0, 160) || null;
  throw error;
}

module.exports = { createPixOrder, createCardOrder, getOrder, getOrderStatus, publicKey: (environment = "test") => {
  const k = environment === "production" ? process.env.MP_PUBLIC_KEY : process.env.MP_TEST_PUBLIC_KEY;
  return typeof k === "string" && /^(APP_USR|TEST)-[A-Za-z0-9-]{10,}$/.test(k.trim()) ? k.trim() : null;
}, isConfigured: (environment = "test") => {
  try { tokenFor(environment); return true; } catch { return false; }
} };
