// SWC — Cupons de desconto. Cadastro no SWC Central (central_cupons); a loja só lê e aplica.
// Tipos: "percentual" (% nas peças), "valor" (R$ no pedido, abatido das peças) e "frete" (frete grátis).
// "1 uso por cliente": o mesmo e-mail, CPF ou conta não usa duas vezes (conta pedido pago ou Pix recém-gerado).
// O desconto é sempre recalculado no servidor; o valor mostrado no navegador é só prévia.
"use strict";

const PAGOS = ["paid", "production_pending", "in_production", "shipped", "delivered"];
const RESERVA_MIN = 60; // pedido aguardando pagamento segura o cupom por 1 hora

function normCodigo(c) {
  const s = String(c || "").trim().toUpperCase();
  return /^[A-Z0-9_-]{3,30}$/.test(s) ? s : null;
}

async function buscarCupom(cx, codigo) {
  try { return (await cx.q("SELECT id, codigo, tipo, valor, um_por_cliente FROM central_cupons WHERE codigo = ? AND ativo = 1 LIMIT 1", [codigo]))[0] || null; }
  catch (e) { if (e && e.code === "ER_NO_SUCH_TABLE") return null; throw e; }
}

// peças nunca ficam abaixo de R$ 1,00 (mínimo de cobrança)
function calcularDesconto(c, subtotalCents, freteCents) {
  let pecas = 0, frete = 0;
  if (c.tipo === "percentual") pecas = Math.round(subtotalCents * Number(c.valor) / 100);
  else if (c.tipo === "valor") pecas = Math.round(Number(c.valor) * 100);
  else if (c.tipo === "frete") frete = Math.max(0, Number(freteCents) || 0);
  pecas = Math.max(0, Math.min(pecas, subtotalCents - 100));
  return { pecasCents: pecas, freteCents: frete, totalCents: pecas + frete };
}

function descricao(c) {
  if (c.tipo === "frete") return "Frete grátis";
  if (c.tipo === "percentual") return Number(c.valor).toLocaleString("pt-BR") + "% nas peças";
  return "R$ " + Number(c.valor).toFixed(2).replace(".", ",") + " de desconto";
}

async function jaUsou(cx, c, quem, env) {
  if (!Number(c.um_por_cliente)) return false;
  const email = quem.email || "", cpf = quem.cpf || "", cid = quem.customerId || null;
  const desde = new Date(Date.now() - RESERVA_MIN * 60e3).toISOString().replace("T", " ").replace("Z", "");
  const r = await cx.q(`SELECT 1 FROM swc_order_coupons oc JOIN swc_orders o ON o.id = oc.order_id
      WHERE oc.coupon_id = ? AND o.environment = ? AND (o.customer_email = ? OR o.customer_document = ? OR (? IS NOT NULL AND oc.customer_id = ?))
        AND (o.status IN (${PAGOS.map(() => "?").join(",")}) OR (o.status = 'awaiting_payment' AND o.created_at > ?)) LIMIT 1`,
    [c.id, env, email, cpf, cid, cid, ...PAGOS, desde]);
  return r.length > 0;
}

module.exports = { normCodigo, buscarCupom, calcularDesconto, descricao, jaUsou };
