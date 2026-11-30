// Aviso por e-mail de pedido PAGO para a SWC, enviado de contato@swampchill.com.br pela Hostinger Mail API.
// Desligado até existirem MAIL_API_TOKEN, MAIL_MAILBOX_ID e SWC_ORDER_NOTIFY_EMAIL. Nunca registra dados do cliente em logs.
"use strict";
const { dbRequest } = require("./db-server");

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = c => (Number(c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function enabled() {
  const to = process.env.SWC_ORDER_NOTIFY_EMAIL;
  return Boolean(process.env.MAIL_API_TOKEN && process.env.MAIL_MAILBOX_ID) &&
    typeof to === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to.split(",")[0].trim());
}

async function notifyPaidOrder(orderId) {
  if (!enabled()) return { result: "disabled" };
  const rows = await dbRequest("swc_orders", {
    params: {
      select: "id,order_reference,environment,status,customer_name,customer_email,customer_phone,customer_document,shipping_address,shipping_postal_code,shipping_service_name,subtotal_cents,shipping_cents,total_cents,paid_at,swc_order_items(product_name,color_name,size_label,quantity,unit_price_cents,gubo_variant_sku)",
      id: "eq." + orderId, limit: "1"
    }
  });
  const o = rows?.[0];
  if (!o) return { result: "not_found" };
  // não manda duas vezes o aviso do mesmo pedido (webhook repetido)
  const ja = await dbRequest("swc_order_events", { params: { select: "id", order_id: "eq." + o.id, event_type: "eq.owner_notified", limit: "1" } });
  if (ja?.length) return { result: "already_sent" };
  const a = o.shipping_address || {};
  const items = o.swc_order_items || [];
  const test = o.environment !== "production" || items.some(i => String(i.gubo_variant_sku || "").startsWith("SWC-TESTE"));
  const lines = items.map(i => `<tr><td style="padding:8px 0;border-bottom:1px solid #e6dfcf"><b>${esc(i.product_name)}</b><br><span style="color:#666">${esc(i.color_name)} · ${esc(i.size_label)} · SKU ${esc(i.gubo_variant_sku)}</span></td><td style="padding:8px 0;border-bottom:1px solid #e6dfcf;text-align:right">${i.quantity} × ${money(i.unit_price_cents)}</td></tr>`).join("");
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#10351F">
    <div style="background:#10351F;color:#B09732;padding:18px 22px;font-size:13px;letter-spacing:3px">SWAMP CHILL · NOVO PEDIDO PAGO${test ? " · TESTE" : ""}</div>
    <div style="padding:22px;border:1px solid #e6dfcf">
      <h2 style="margin:0 0 4px;font-family:Georgia,serif">${esc(o.order_reference)}</h2>
      <p style="margin:0 0 18px;color:#666">Pago em ${esc(new Date(o.paid_at || Date.now()).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }))} · Total ${money(o.total_cents)}</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px">${lines}
        <tr><td style="padding:8px 0">Frete (${esc(o.shipping_service_name)})</td><td style="text-align:right">${money(o.shipping_cents)}</td></tr>
        <tr><td style="padding:8px 0"><b>Total</b></td><td style="text-align:right"><b>${money(o.total_cents)}</b></td></tr></table>
      <h3 style="font-family:Georgia,serif;margin:22px 0 6px">Entrega</h3>
      <p style="margin:0;font-size:14px;line-height:1.6">${esc(o.customer_name)}<br>${esc(a.street)}, ${esc(a.number)}${a.complement ? " — " + esc(a.complement) : ""}<br>${esc(a.district)} · ${esc(a.city)}/${esc(a.state)} · CEP ${esc(o.shipping_postal_code)}</p>
      <h3 style="font-family:Georgia,serif;margin:22px 0 6px">Contato</h3>
      <p style="margin:0;font-size:14px;line-height:1.6">${esc(o.customer_email)} · ${esc(o.customer_phone)}<br>CPF ${esc(o.customer_document)}</p>
      <p style="margin:24px 0 0;padding:12px;background:#f6f1e4;font-size:13px">Próximo passo: criar o pedido de produção na Gubo e pagar a produção.</p>
    </div></div>`;
  const text = `Novo pedido pago ${o.order_reference}${test ? " (TESTE)" : ""}\n` +
    items.map(i => `- ${i.product_name} · ${i.color_name} · ${i.size_label} · ${i.quantity}x (SKU ${i.gubo_variant_sku})`).join("\n") +
    `\nFrete: ${o.shipping_service_name} ${money(o.shipping_cents)}\nTotal: ${money(o.total_cents)}\n\nEntrega: ${o.customer_name}, ${a.street}, ${a.number}${a.complement ? " " + a.complement : ""}, ${a.district}, ${a.city}/${a.state}, CEP ${o.shipping_postal_code}\nContato: ${o.customer_email} · ${o.customer_phone} · CPF ${o.customer_document}`;
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const r = await fetch(`https://api.mail.hostinger.com/api/v1/mailboxes/${encodeURIComponent(process.env.MAIL_MAILBOX_ID)}/send`, {
      method: "POST",
      headers: { Authorization: "Bearer " + process.env.MAIL_API_TOKEN, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        to: process.env.SWC_ORDER_NOTIFY_EMAIL.split(",").map(s => s.trim()).filter(Boolean).slice(0, 5),
        displayName: "Swamp Chill · Pedidos",
        subject: `${test ? "[TESTE] " : ""}Pedido pago ${o.order_reference} · ${money(o.total_cents)}`,
        html, text
      }),
      signal: controller.signal
    });
    if (!r.ok) { const e = new Error("notify_failed"); e.status = r.status; throw e; }
    await dbRequest("swc_order_events", { method: "POST", prefer: "return=minimal", data: { order_id: o.id, source: "system", event_type: "owner_notified", event_data: { channel: "email" } } });
    return { result: "sent" };
  } finally { clearTimeout(timer); }
}

module.exports = { notifyPaidOrder, enabled };
