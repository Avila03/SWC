// SWC — Webhook da Gubo: atualizações dos pedidos de produção (confirmado, em produção, enviado com rastreio…).
// Valida Gubo-Assinatura (HMAC-SHA256 de "<t>.<corpo bruto>" com GUBO_WEBHOOK_SECRET, tolerância de 5 min),
// deduplica pelo id do evento e só aplica versões mais novas. Responde 2xx rápido; eventos desconhecidos são aceitos.
"use strict";
const crypto = require("crypto");
const { dbRequest, isConfigured } = require("../lib/db-server");

const MAPA = { pendente: "pending", aguardando_pagamento: "awaiting_production_payment", confirmado: "confirmed", em_producao: "in_production", enviado: "shipped", entregue: "delivered", cancelado: "cancelled", recusado: "failed" };

function valida(header, raw, secret) {
  const partes = String(header || "").split(",").map(s => s.trim());
  const t = (partes.find(p => p.startsWith("t=")) || "").slice(2);
  const v1s = partes.filter(p => p.startsWith("v1=")).map(p => p.slice(3).toLowerCase());
  if (!/^\d{9,12}$/.test(t) || !v1s.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const esperado = Buffer.from(crypto.createHmac("sha256", secret).update(t + "." + raw).digest("hex"));
  return v1s.some(v => v.length === esperado.length && crypto.timingSafeEqual(Buffer.from(v), esperado));
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "method_not_allowed" }); }
  const secret = process.env.GUBO_WEBHOOK_SECRET;
  if (typeof secret !== "string" || secret.length < 16) return res.status(503).json({ error: "not_configured" });
  if (!valida(req.headers["gubo-assinatura"], req.rawBody || "", secret)) return res.status(400).json({ error: "invalid_signature" });

  const ev = req.body && typeof req.body === "object" ? req.body : {};
  const tipo = String(ev.tipo || req.headers["gubo-evento-tipo"] || "");
  const id = String(ev.id || req.headers["gubo-evento-id"] || "");
  if (tipo === "ping" || !id || !isConfigured()) return res.status(200).json({ ok: true });
  try {
    const novo = await dbRequest("swc_webhook_events", {
      method: "POST", prefer: "resolution=ignore-duplicates",
      data: { provider: "gubo", external_event_key: id.slice(0, 200), event_type: tipo.slice(0, 60), processing_status: "processing" }
    });
    if (!novo?.length) return res.status(200).json({ ok: true, duplicate: true });
    const p = ev.dados && ev.dados.pedido;
    let resultado = "ignored";
    if (p && typeof p.id === "string") {
      const atual = (await dbRequest("swc_fulfillments", { params: { select: "id,order_id,status", gubo_order_id: "eq." + p.id, limit: "1" } }))?.[0];
      const status = MAPA[p.situacao];
      if (atual && status) {
        const r = p.envio && p.envio.rastreio;
        await dbRequest("swc_fulfillments", {
          method: "PATCH", prefer: "return=minimal", params: { id: "eq." + atual.id },
          data: {
            status, last_synced_at: new Date().toISOString(), updated_at: new Date().toISOString(),
            ...(r && typeof r === "object" ? { tracking_code: r.codigo ? String(r.codigo).slice(0, 80) : null, tracking_url: typeof r.url === "string" && r.url.startsWith("https://") ? r.url.slice(0, 500) : null, carrier: r.transportadora ? String(r.transportadora).slice(0, 80) : null } : {})
          }
        });
        await dbRequest("swc_order_events", { method: "POST", prefer: "return=minimal", data: { order_id: atual.order_id, source: "gubo", event_type: "gubo_" + String(p.situacao).slice(0, 40), event_data: { versao: p.versao ?? null } } });
        resultado = "processed";
      }
    }
    await dbRequest("swc_webhook_events", { method: "PATCH", prefer: "return=minimal", params: { id: "eq." + novo[0].id }, data: { processing_status: resultado, processed_at: new Date().toISOString() } });
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("gubo_webhook_failed", error?.message, error?.code || null);
    return res.status(500).json({ error: "processing_failed" });
  }
};
