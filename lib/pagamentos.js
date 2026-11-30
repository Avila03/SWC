// Aplica o estado oficial de uma order do Mercado Pago ao pedido da SWC (usado pelo webhook e pela conferência
// automática) e, quando o pedido vira pago, dispara os avisos: e-mail para a SWC, e-mail para o cliente e Gubo (se ligada).
"use strict";
const crypto = require("crypto");
const { dbRpc, dbRequest } = require("./db-server");
const { getOrderStatus, isConfigured: mpConfigured } = require("./mercadopago-server");
const { notifyPaidOrder, notifyCustomer } = require("./notify-server");
const { submitPaidOrder } = require("./fulfillment-server");

// Estado da order no Mercado Pago → estado do pagamento na SWC.
function mapStatus(order) {
  const p = order.paymentStatus, s = order.status, d = order.statusDetail;
  if (p === "approved" || (s === "processed" && d === "accredited")) return "approved";
  if (s === "refunded" || p === "refunded") return "refunded";
  if (s === "charged_back" || p === "charged_back") return "charged_back";
  if (p === "rejected") return "rejected";
  if (s === "canceled" || s === "cancelled" || s === "expired" || d === "expired") return "cancelled";
  if (s === "failed") return "failed";
  if (s === "processing" || p === "in_process") return "in_process";
  return "pending";
}

async function aplicarOrder(order, { eventType = "order", payloadHash = null } = {}) {
  const paymentStatus = mapStatus(order);
  const result = await dbRpc("swc_apply_payment_update", {
    // A chave do evento é a transição de estado: a mesma transição nunca é aplicada duas vezes.
    event_key: ["order", order.id, order.status, order.statusDetail, order.paymentStatus].join(":").slice(0, 200),
    event_type: String(eventType).slice(0, 60),
    payload_sha256: payloadHash,
    provider_order_id: order.id,
    provider_payment_id: order.paymentId,
    external_reference: order.externalReference,
    amount_cents: order.amountCents,
    payment_status: paymentStatus,
    status_detail: order.statusDetail
  });
  if (result?.became_paid === true && result?.order_id) await depoisDePago(result.order_id);
  return { ...result, paymentStatus };
}

// Falhas aqui não desfazem o pagamento; ficam no log para reenvio.
async function depoisDePago(orderId) {
  try { const r = await notifyPaidOrder(orderId); console.log("aviso_swc", r?.result); }
  catch (error) { console.error("owner_notify_failed", error?.status || null); }
  try { const r = await notifyCustomer(orderId); console.log("aviso_cliente", r?.result); }
  catch (error) { console.error("customer_notify_failed", error?.status || null); }
  try { await submitPaidOrder(orderId); }
  catch (error) { console.error("gubo_submit_failed", error?.status || null, error?.code || null); }
}

// Confere no Mercado Pago os Pix ainda pendentes (rede de segurança se o webhook falhar).
// orderId opcional: confere só aquele pedido.
let rodando = null;
async function conferirPendentes(orderId) {
  if (rodando) return rodando;
  rodando = (async () => {
    const params = { select: "order_id,environment,provider_order_id,status,created_at", order: "created_at.desc", limit: "30" };
    if (orderId) params.order_id = "eq." + orderId;
    const pagamentos = (await dbRequest("swc_payments", { params }))
      .filter(p => ["pending", "in_process"].includes(p.status) && p.provider_order_id &&
        Date.now() - new Date(p.created_at).getTime() < 3 * 86400000 && mpConfigured(p.environment));
    let mudou = 0;
    for (const p of pagamentos) {
      try {
        const order = await getOrderStatus(p.provider_order_id, p.environment);
        if (mapStatus(order) === "pending") continue;
        const r = await aplicarOrder(order, { eventType: "conferencia" });
        if (r?.result === "processed") mudou++;
        console.log("conferencia_pix", p.environment, r?.result, r?.paymentStatus, r?.became_paid ? "virou_pago" : "");
      } catch (error) { console.error("conferencia_pix_falhou", error?.message, error?.status || null); }
    }
    return { conferidos: pagamentos.length, mudou };
  })();
  try { return await rodando; } finally { rodando = null; }
}

const hashCorpo = (body) => crypto.createHash("sha256").update(JSON.stringify(body)).digest("hex");

module.exports = { mapStatus, aplicarOrder, conferirPendentes, hashCorpo };
