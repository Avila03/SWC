// SWC — Homologação da API Gubo (modo teste), para liberar a chave de produção no Gubo Dev.
// Faz, com a chave gubo_test_, o que o checklist da Gubo confere: conexão, pedido de teste criado (201)
// e pago até "confirmado". Só roda com o cabeçalho X-SWC-Admin igual a SWC_ADMIN_TOKEN e nunca com chave de produção.
"use strict";
const crypto = require("crypto");
const { guboRequest } = require("../lib/gubo-server");
const { shippingProxySku } = require("../lib/catalog-server");

function autorizado(req) {
  const t = process.env.SWC_ADMIN_TOKEN, h = req.headers["x-swc-admin"];
  if (typeof t !== "string" || t.length < 32 || typeof h !== "string" || h.length !== t.length) return false;
  return crypto.timingSafeEqual(Buffer.from(h), Buffer.from(t));
}
const resumo = (r) => ({ http: r.status, situacao: r.data?.situacao ?? r.data?.pedido?.situacao ?? null, erro: r.data?.erro?.codigo ?? null, request_id: r.data?.request_id ?? null });

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "method_not_allowed" }); }
  if (!autorizado(req)) return res.status(403).json({ error: "forbidden" });
  const key = process.env.GUBO_ORDERS_API_KEY;
  if (typeof key !== "string" || !key.startsWith("gubo_test_")) return res.status(503).json({ error: "precisa_da_chave_gubo_test" });

  const out = {};
  const conexao = await guboRequest("/conexao", key);
  out.conexao = { http: conexao.status, modo: conexao.data?.modo ?? null, pagamento: conexao.data?.pagamento ?? null, escopos: conexao.data?.escopos ?? null };
  if (conexao.status !== 200) return res.status(200).json(out);

  const rodada = String((req.body && req.body.rodada) || "1").replace(/[^A-Za-z0-9-]/g, "").slice(0, 12) || "1";
  const referencia = "SWC-HOMOLOG-" + rodada;
  const sku = (req.body && typeof req.body.sku === "string" && req.body.sku) || shippingProxySku();
  const criar = await guboRequest("/pedidos/por-variante", key, {
    method: "POST", idempotencyKey: "swc-homolog-" + rodada, prefer: "wait=10", timeoutMs: 15000,
    body: {
      referencia,
      itens: [{ sku, quantidade: 1 }],
      destinatario: {
        nome: "Teste Swamp Chill", documento: "52998224725", email: "contato@swampchill.com.br",
        endereco: { cep: "01310100", logradouro: "Avenida Paulista", numero: "1000", bairro: "Bela Vista", cidade: "São Paulo", uf: "SP" }
      },
      entrega: { preferencia: "mais_barata" },
      metadados: { origem: "homologacao_swc" }
    }
  });
  out.criar = { ...resumo(criar), id: criar.data?.id ?? criar.data?.erro?.detalhes?.pedido_id ?? null, total_centavos: criar.data?.valores?.total_centavos ?? null, detalhes: criar.status >= 400 ? criar.data?.erro?.detalhes ?? null : undefined };
  const id = out.criar.id;
  if (!id) return res.status(200).json(out);

  let pedido = criar.status === 201 ? criar.data : (await guboRequest("/pedidos/" + encodeURIComponent(id), key)).data;
  if (pedido?.situacao !== "confirmado") {
    const total = pedido?.valores?.total_centavos;
    const pagar = await guboRequest("/pedidos/" + encodeURIComponent(id) + "/pagar", key, {
      method: "POST", idempotencyKey: "pagar-" + id, prefer: "wait=10", timeoutMs: 15000,
      body: Number.isSafeInteger(total) ? { valor_esperado_centavos: total } : {}
    });
    out.pagar = { ...resumo(pagar), pagamento: pagar.data?.pagamento?.situacao ?? null, detalhes: pagar.status >= 400 ? pagar.data?.erro?.detalhes ?? null : undefined };
  }
  const final = await guboRequest("/pedidos/" + encodeURIComponent(id), key, { prefer: "wait=5" });
  out.final = { http: final.status, situacao: final.data?.situacao ?? null, versao: final.data?.versao ?? null };
  return res.status(200).json(out);
};
