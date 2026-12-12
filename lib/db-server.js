// Acesso server-side às tabelas da loja no MySQL do Hostinger (substitui o Supabase).
// Mantém a mesma interface usada pela API: dbRequest(tabela, { method, params, data, prefer }) no formato
// de filtros do PostgREST (col=eq.valor, select, order, limit, on_conflict) e dbRpc(função, payload).
// Exclusivo do backend: nunca importar no navegador.
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const C = require("./cupons-server");

let mysql = null;
let pool = null;
let estrutura = null;

const COLS = {
  swc_orders: "id:uuid order_reference checkout_idempotency_key environment status customer_name customer_email customer_phone customer_document shipping_address:json shipping_postal_code shipping_service_code shipping_service_name shipping_quote_expires_at:ts currency subtotal_cents:int shipping_cents:int discount_cents:int total_cents:int paid_at:ts created_at:ts updated_at:ts",
  swc_order_items: "id:uuid order_id:uuid gubo_product_code gubo_variant_sku product_name color_name size_label quantity:int unit_price_cents:int line_total_cents:int created_at:ts",
  swc_payments: "id:uuid order_id:uuid provider method environment status amount_cents:int idempotency_key provider_payment_id provider_order_id expires_at:ts approved_at:ts created_at:ts updated_at:ts",
  swc_fulfillments: "id:uuid order_id:uuid provider environment status gubo_reference idempotency_key gubo_order_id tracking_code tracking_url carrier last_synced_at:ts created_at:ts updated_at:ts",
  swc_webhook_events: "id:uuid provider external_event_key event_type processing_status order_id:uuid payload_sha256 failure_code received_at:ts processed_at:ts",
  swc_order_events: "id:uuid order_id:uuid source event_type event_data:json created_at:ts"
};
const T = {};
for (const [t, spec] of Object.entries(COLS)) {
  T[t] = {};
  for (const p of spec.split(" ")) { const [c, tipo] = p.split(":"); T[t][c] = tipo || "text"; }
}
const FILHOS = { swc_orders: { swc_order_items: "order_id" } };
const METHODS = new Set(["GET", "POST", "PATCH"]);

function isConfigured() {
  return Boolean(process.env.DB_NAME && process.env.DB_USER && process.env.DB_PASSWORD);
}

function getPool() {
  if (pool) return pool;
  if (!isConfigured()) throw new Error("database_not_configured");
  mysql = mysql || require("mysql2/promise");
  pool = mysql.createPool({
    host: !process.env.DB_HOST || process.env.DB_HOST === "localhost" ? "127.0.0.1" : process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
    connectionLimit: 5, waitForConnections: true, timezone: "Z", dateStrings: true, decimalNumbers: true,
    supportBigNumbers: true, charset: "utf8mb4_unicode_ci"
  });
  pool.on("connection", c => { c.query("SET time_zone = '+00:00'"); });
  return pool;
}

async function garantirEstrutura() {
  if (!estrutura) {
    estrutura = (async () => {
      const sql = fs.readFileSync(path.join(__dirname, "..", "db", "loja.sql"), "utf8")
        .split("\n").filter(l => !l.trim().startsWith("--")).join("\n");
      for (const cmd of sql.split(/;\s*(?:\n|$)/).map(s => s.trim()).filter(Boolean)) await getPool().query(cmd);
      // colunas novas do aviso da Central: fora de transação (ALTER encerra transações no MySQL); falha aqui não derruba a loja
      try { await garantirColunasAviso({ q: async (q, p = []) => (await getPool().query(q, p))[0] }); }
      catch (e) { console.error("aviso_central_colunas", e && (e.code || e.message)); }
    })().catch(e => { estrutura = null; throw e; });
  }
  return estrutura;
}

async function tx(fn) {
  await garantirEstrutura();
  const conn = await getPool().getConnection();
  const cx = { q: async (sql, params = []) => (await conn.query(sql, params))[0] };
  try { await conn.beginTransaction(); const out = await fn(cx); await conn.commit(); return out; }
  catch (e) { try { await conn.rollback(); } catch {} throw e; }
  finally { conn.release(); }
}

// ---------- conversões ----------
function paraBanco(tipo, v) {
  if (v === null || v === undefined) return null;
  if (tipo === "ts") { const d = new Date(v); if (isNaN(d)) throw new Error("invalid_database_value"); return d.toISOString().replace("T", " ").replace("Z", ""); }
  if (tipo === "json") return typeof v === "string" ? v : JSON.stringify(v);
  if (tipo === "int") { const n = Number(v); if (!Number.isFinite(n)) throw new Error("invalid_database_value"); return n; }
  if (tipo === "uuid") return String(v).toLowerCase();
  return typeof v === "string" ? v : String(v);
}
function doBanco(tipo, v) {
  if (v === null || v === undefined) return null;
  if (tipo === "ts") return /^\d{4}-\d{2}-\d{2} /.test(v) ? v.replace(" ", "T") + "Z" : v;
  if (tipo === "json") { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { return v; } }
  if (tipo === "int") return Number(v);
  return v;
}
const linha = (t, r, cols) => Object.fromEntries((cols || Object.keys(r)).filter(c => c in T[t]).map(c => [c, doBanco(T[t][c], r[c])]));
const q = id => "`" + id + "`";
const uuid = () => crypto.randomUUID();
const agora = () => new Date().toISOString();

function coluna(t, c) {
  if (!Object.prototype.hasOwnProperty.call(T[t], c)) throw new Error("invalid_database_filter");
  return c;
}

function lerSelect(t, str) {
  const partes = []; let nivel = 0, atual = "";
  for (const ch of String(str || "*").replace(/\s+/g, "")) {
    if (ch === "(") nivel++;
    if (ch === ")") nivel--;
    if (ch === "," && nivel === 0) { partes.push(atual); atual = ""; } else atual += ch;
  }
  if (atual) partes.push(atual);
  const cols = new Set(), filhos = [];
  for (const p of partes) {
    const m = p.match(/^([a-z_]+)\((.*)\)$/);
    if (m) {
      const fk = FILHOS[t] && FILHOS[t][m[1]];
      if (!fk) throw new Error("invalid_database_filter");
      filhos.push({ t: m[1], fk, cols: lerSelect(m[1], m[2]).cols });
    } else if (p === "*") Object.keys(T[t]).forEach(c => cols.add(c));
    else cols.add(coluna(t, p));
  }
  if (!cols.size) Object.keys(T[t]).forEach(c => cols.add(c));
  return { cols: [...cols], filhos };
}

function filtros(t, params) {
  const partes = [], valores = [];
  let select = "*", ordem = "", limite = null, onConflict = null;
  for (const [nome, valor] of Object.entries(params || {})) {
    if (typeof nome !== "string" || !/^[a-z0-9_]{1,70}$/i.test(nome) || typeof valor !== "string" || valor.length > 1500) {
      throw new Error("invalid_database_filter");
    }
    if (nome === "select") { select = valor; continue; }
    if (nome === "limit") { limite = Math.min(Math.max(parseInt(valor, 10) || 1, 1), 1000); continue; }
    if (nome === "on_conflict") { onConflict = valor.split(",").map(c => coluna(t, c)); continue; }
    if (nome === "order") {
      ordem = " ORDER BY " + valor.split(",").map(o => { const [c, dir] = o.split("."); coluna(t, c); return dir === "desc" ? `${q(c)} DESC` : `${q(c)} ASC`; }).join(", ");
      continue;
    }
    coluna(t, nome);
    const m = valor.match(/^(eq|neq|gt|gte|lt|lte|is)\.(.*)$/s);
    if (!m) throw new Error("invalid_database_filter");
    if (m[1] === "is") { partes.push(`${q(nome)} IS ${m[2] === "null" ? "" : "NOT "}NULL`); continue; }
    const op = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" }[m[1]];
    partes.push(`${q(nome)} ${op} ?`); valores.push(paraBanco(T[t][nome], m[2]));
  }
  return { where: partes.length ? " WHERE " + partes.join(" AND ") : "", valores, select, ordem, limite, onConflict };
}

async function inserir(cx, t, dados, ignorarDuplicado) {
  const row = { ...dados };
  if (!row.id) row.id = uuid();
  delete row.line_total_cents;
  const cs = Object.keys(row).map(c => coluna(t, c));
  const r = await cx.q(`INSERT ${ignorarDuplicado ? "IGNORE " : ""}INTO ${q(t)} (${cs.map(q).join(", ")}) VALUES (${cs.map(() => "?").join(", ")})`,
    cs.map(c => paraBanco(T[t][c], row[c])));
  return { id: row.id, inserido: r.affectedRows > 0 };
}

// ---------- interface usada pela API ----------
async function dbRequest(table, options = {}) {
  if (!Object.prototype.hasOwnProperty.call(T, table)) throw new Error("invalid_database_table");
  const method = String(options.method || "GET").toUpperCase();
  if (!METHODS.has(method)) throw new Error("invalid_database_method");
  const f = filtros(table, options.params);
  const devolver = !/return=minimal/.test(options.prefer || "");
  try {
    return await tx(async (cx) => {
      if (method === "GET") {
        const { cols, filhos } = lerSelect(table, f.select);
        const busca = filhos.length && !cols.includes("id") ? [...cols, "id"] : cols;
        const rows = (await cx.q(`SELECT ${busca.map(q).join(", ")} FROM ${q(table)}${f.where}${f.ordem}${f.limite ? " LIMIT " + f.limite : ""}`, f.valores)).map(r => linha(table, r, busca));
        for (const fi of filhos) {
          const ids = rows.map(r => r.id);
          const porPai = new Map();
          if (ids.length) {
            const fc = fi.cols.includes(fi.fk) ? fi.cols : [...fi.cols, fi.fk];
            for (const r of await cx.q(`SELECT ${fc.map(q).join(", ")} FROM ${q(fi.t)} WHERE ${q(fi.fk)} IN (${ids.map(() => "?").join(",")})`, ids)) {
              const o = linha(fi.t, r, fc), pai = o[fi.fk];
              if (!fi.cols.includes(fi.fk)) delete o[fi.fk];
              if (!porPai.has(pai)) porPai.set(pai, []);
              porPai.get(pai).push(o);
            }
          }
          for (const r of rows) r[fi.t] = porPai.get(r.id) || [];
        }
        if (busca !== cols) for (const r of rows) delete r.id;
        return rows;
      }
      if (method === "POST") {
        const lista = Array.isArray(options.data) ? options.data : [options.data];
        const ignorar = /resolution=ignore-duplicates/.test(options.prefer || "");
        const ids = [];
        for (const d of lista) { const r = await inserir(cx, table, d, ignorar); if (r.inserido) ids.push(r.id); }
        if (!devolver || !ids.length) return devolver ? [] : null;
        return (await cx.q(`SELECT * FROM ${q(table)} WHERE id IN (${ids.map(() => "?").join(",")})`, ids)).map(r => linha(table, r));
      }
      // PATCH
      if (!f.where) throw new Error("invalid_database_filter");
      const d = options.data || {};
      const cs = Object.keys(d).map(c => coluna(table, c)).filter(c => c !== "id" && c !== "line_total_cents");
      if (!cs.length) return devolver ? [] : null;
      const alvo = devolver ? (await cx.q(`SELECT id FROM ${q(table)}${f.where} FOR UPDATE`, f.valores)).map(r => r.id) : null;
      await cx.q(`UPDATE ${q(table)} SET ${cs.map(c => `${q(c)} = ?`).join(", ")}${f.where}`, [...cs.map(c => paraBanco(T[table][c], d[c])), ...f.valores]);
      if (!devolver || !alvo.length) return devolver ? [] : null;
      return (await cx.q(`SELECT * FROM ${q(table)} WHERE id IN (${alvo.map(() => "?").join(",")})`, alvo)).map(r => linha(table, r));
    });
  } catch (e) {
    if (e && /^invalid_/.test(e.message)) throw e;
    const error = new Error("database_request_failed");
    error.status = 500;
    error.code = e && e.code === "ER_DUP_ENTRY" ? "23505" : (e && e.code) || null;
    throw error;
  }
}

function falha(code) { const e = new Error(code); e.rpcCode = code; return e; }

// ---------- funções transacionais (antes plpgsql no Supabase) ----------
const RPCS = {
  async swc_create_order(cx, p) {
    const key = p.idempotency_key;
    if (typeof key !== "string" || !/^[A-Za-z0-9-]{16,80}$/.test(key)) throw falha("invalid_idempotency_key");
    const env = p.environment || "test";
    const resposta = (o, criado) => ({ order_id: o.id, order_reference: o.order_reference, total_cents: Number(o.total_cents), status: o.status, created: criado });
    const existente = (await cx.q("SELECT id, order_reference, total_cents, status FROM swc_orders WHERE checkout_idempotency_key = ? FOR UPDATE", [key]))[0];
    if (existente) return resposta(existente, false);
    const itens = p.items;
    if (!Array.isArray(itens) || itens.length < 1 || itens.length > 8) throw falha("invalid_items");
    let subtotal = 0;
    for (const i of itens) subtotal += parseInt(i.quantity, 10) * Number(i.unit_price_cents);
    const frete = p.shipping_cents == null ? null : Number(p.shipping_cents);
    if (frete === null || !Number.isFinite(frete) || frete < 0) throw falha("invalid_shipping");
    if (Number(p.subtotal_cents) !== subtotal) throw falha("subtotal_mismatch");
    // cupom: validado e calculado aqui, na mesma transação do pedido
    let cupom = null, desc = { pecasCents: 0, freteCents: 0, totalCents: 0 };
    if (p.coupon_code) {
      const codigo = C.normCodigo(p.coupon_code);
      cupom = codigo && await C.buscarCupom(cx, codigo);
      if (!cupom) throw falha("coupon_invalid");
      if (await C.jaUsou(cx, cupom, { email: p.customer_email ? String(p.customer_email).toLowerCase() : "", cpf: p.customer_document, customerId: p.customer_id }, env)) throw falha("coupon_used");
      desc = C.calcularDesconto(cupom, subtotal, frete);
    }
    const ymd = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).replace(/-/g, "").slice(2);
    const ref = "SWC-" + ymd + "-" + crypto.randomBytes(3).toString("hex").toUpperCase();
    const id = uuid();
    try {
      await cx.q(`INSERT INTO swc_orders (id, order_reference, checkout_idempotency_key, environment, status, customer_name, customer_email,
          customer_phone, customer_document, shipping_address, shipping_postal_code, shipping_service_code, shipping_service_name,
          shipping_quote_expires_at, subtotal_cents, shipping_cents, discount_cents, total_cents)
        VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        id, ref, key, env, p.customer_name ?? null, p.customer_email ? String(p.customer_email).toLowerCase() : null, p.customer_phone ?? null,
        p.customer_document ?? null, p.shipping_address == null ? null : JSON.stringify(p.shipping_address), p.shipping_postal_code ?? null,
        p.shipping_service_code ?? null, p.shipping_service_name ?? null, p.shipping_quote_expires_at ? paraBanco("ts", p.shipping_quote_expires_at) : null,
        subtotal, frete, desc.totalCents, subtotal + frete - desc.totalCents
      ]);
    } catch (e) {
      if (e && e.code === "ER_DUP_ENTRY") { // requisição concorrente com a mesma chave venceu a corrida
        const o = (await cx.q("SELECT id, order_reference, total_cents, status FROM swc_orders WHERE checkout_idempotency_key = ?", [key]))[0];
        if (o) return resposta(o, false);
      }
      throw e;
    }
    for (const i of itens) {
      await inserir(cx, "swc_order_items", {
        order_id: id, gubo_product_code: i.gubo_product_code, gubo_variant_sku: i.gubo_variant_sku, product_name: i.product_name,
        color_name: i.color_name ?? null, size_label: i.size_label ?? null, quantity: parseInt(i.quantity, 10), unit_price_cents: Number(i.unit_price_cents)
      });
    }
    if (cupom) {
      await cx.q("INSERT INTO swc_order_coupons (order_id, coupon_id, coupon_code, discount_cents, shipping_discount_cents, customer_id) VALUES (?, ?, ?, ?, ?, ?)",
        [id, cupom.id, cupom.codigo, desc.pecasCents, desc.freteCents, p.customer_id || null]);
    }
    const total = subtotal + frete - desc.totalCents;
    await inserir(cx, "swc_order_events", { order_id: id, source: "swc", event_type: "order_created", event_data: { environment: env, items: itens.length, total_cents: total, coupon: cupom ? cupom.codigo : null } });
    return { order_id: id, order_reference: ref, total_cents: total, status: "draft", created: true };
  },

  async swc_record_payment(cx, p) {
    const o = (await cx.q("SELECT id, environment, total_cents, status FROM swc_orders WHERE id = ? FOR UPDATE", [String(p.order_id || "")]))[0];
    if (!o) throw falha("order_not_found");
    if (Number(p.amount_cents) !== Number(o.total_cents)) throw falha("amount_mismatch");
    const ex = (await cx.q("SELECT id FROM swc_payments WHERE idempotency_key = ? FOR UPDATE", [p.idempotency_key]))[0];
    let paymentId;
    if (ex) { paymentId = ex.id; await cx.q("UPDATE swc_payments SET updated_at = ? WHERE id = ?", [paraBanco("ts", agora()), ex.id]); }
    else {
      paymentId = (await inserir(cx, "swc_payments", {
        order_id: o.id, method: p.method === "card" ? "card" : "pix", environment: o.environment, status: "pending", amount_cents: Number(o.total_cents),
        idempotency_key: p.idempotency_key, provider_payment_id: p.provider_payment_id || null, provider_order_id: p.provider_order_id || null,
        expires_at: p.expires_at || null
      })).id;
    }
    if (o.status === "draft") {
      await cx.q("UPDATE swc_orders SET status = 'awaiting_payment', updated_at = ? WHERE id = ?", [paraBanco("ts", agora()), o.id]);
      await inserir(cx, "swc_order_events", { order_id: o.id, source: "mercado_pago", event_type: p.method === "card" ? "card_payment_created" : "pix_created", event_data: { provider_order_id: p.provider_order_id || null, environment: o.environment } });
    }
    if (o.status === "draft" && o.environment === "production") await avisarCentral(cx, o.id, "Aguardando pagamento", null);
    return { payment_id: paymentId, order_status: "awaiting_payment" };
  },

  async swc_apply_payment_update(cx, p) {
    const chave = p.event_key;
    let status = p.payment_status;
    if (typeof chave !== "string" || !chave || chave.length > 200) throw falha("invalid_event_key");
    if (!["pending", "in_process", "approved", "rejected", "cancelled", "refunded", "charged_back", "failed"].includes(status)) throw falha("invalid_payment_status");
    const pag = (await cx.q("SELECT * FROM swc_payments WHERE provider_order_id = ? LIMIT 1 FOR UPDATE", [String(p.provider_order_id || "")]))[0];
    if (!pag) return { result: "retry", reason: "payment_not_found" };
    const ev = await inserir(cx, "swc_webhook_events", {
      provider: "mercado_pago", external_event_key: chave, event_type: p.event_type ? String(p.event_type).slice(0, 60) : null,
      processing_status: "processing", payload_sha256: p.payload_sha256 || null, order_id: pag.order_id
    }, true);
    if (!ev.inserido) return { result: "duplicate" };
    const o = (await cx.q("SELECT * FROM swc_orders WHERE id = ? FOR UPDATE", [pag.order_id]))[0];
    const now = paraBanco("ts", agora());
    if (o.order_reference !== p.external_reference || Number(pag.amount_cents) !== Number(p.amount_cents)) {
      await cx.q("UPDATE swc_webhook_events SET processing_status = 'failed', failure_code = 'mismatch', processed_at = ? WHERE id = ?", [now, ev.id]);
      await inserir(cx, "swc_order_events", { order_id: o.id, source: "mercado_pago", event_type: "payment_mismatch", event_data: { provider_order_id: pag.provider_order_id } });
      return { result: "mismatch" };
    }
    if (pag.status === "approved" && ["pending", "in_process", "rejected", "cancelled", "failed"].includes(status)) status = "approved";
    await cx.q(`UPDATE swc_payments SET status = ?, provider_payment_id = COALESCE(provider_payment_id, ?),
        approved_at = CASE WHEN ? = 'approved' THEN COALESCE(approved_at, ?) ELSE approved_at END, updated_at = ? WHERE id = ?`,
      [status, p.provider_payment_id || null, status, now, now, pag.id]);
    let novo = o.status;
    if (status === "approved" && ["draft", "awaiting_payment"].includes(o.status)) novo = "paid";
    else if (["rejected", "cancelled", "failed"].includes(status) && ["draft", "awaiting_payment"].includes(o.status)) novo = "cancelled";
    else if (["refunded", "charged_back"].includes(status) && o.status !== "refunded") novo = "refunded";
    const virouPago = novo === "paid" && o.status !== "paid";
    if (novo !== o.status) {
      await cx.q("UPDATE swc_orders SET status = ?, paid_at = CASE WHEN ? = 'paid' THEN COALESCE(paid_at, ?) ELSE paid_at END, updated_at = ? WHERE id = ?",
        [novo, novo, now, now, o.id]);
    }
    await inserir(cx, "swc_order_events", {
      order_id: o.id, source: "mercado_pago", event_type: "payment_" + status,
      event_data: { provider_order_id: pag.provider_order_id, order_status: novo, status_detail: p.status_detail ? String(p.status_detail).slice(0, 60) : null }
    });
    await cx.q("UPDATE swc_webhook_events SET processing_status = 'processed', processed_at = ? WHERE id = ?", [now, ev.id]);
    if (novo !== o.status && o.environment === "production") {
      const situacao = { paid: "Pago", cancelled: "Recusado", refunded: "Reembolsado" }[novo];
      if (situacao) await avisarCentral(cx, o.id, situacao, novo === "paid" ? now : null);
    }
    return { result: "processed", order_id: o.id, order_status: novo, payment_status: status, became_paid: virouPago };
  }
};

// Pedido de produção vira aviso no SWC Central e o aviso acompanha a situação:
// "Aguardando pagamento" (Pix gerado ou cartão enviado), "Pago", "Recusado" e "Reembolsado".
// Vai com nome, telefone, e-mail, CPF, endereço, peças, frete e total. Pedido já registrado na Central só volta como aviso se for reembolsado.
// Falha aqui nunca desfaz o pagamento.
const COLUNAS_AVISO = [
  ["cliente_email", "VARCHAR(255) NULL"], ["cliente_cpf", "VARCHAR(20) NULL"], ["endereco", "VARCHAR(500) NULL"],
  ["frete", "DECIMAL(12,2) NULL"], ["situacao", "VARCHAR(30) NOT NULL DEFAULT 'Pago'"], ["atualizado_em", "DATETIME(3) NULL"]
];
let colunasAvisoOk = false;
async function garantirColunasAviso(cx) {
  if (colunasAvisoOk) return;
  const tem = await cx.q("SELECT COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'central_avisos_site'");
  const nomes = new Set(tem.map(r => r.c));
  if (!nomes.size) throw Object.assign(new Error("central_sem_tabela"), { code: "central_sem_tabela" });
  for (const [c, def] of COLUNAS_AVISO) if (!nomes.has(c)) await cx.q(`ALTER TABLE central_avisos_site ADD COLUMN \`${c}\` ${def}`);
  colunasAvisoOk = true;
}
function enderecoTexto(o) {
  let a = o.shipping_address; try { if (typeof a === "string") a = JSON.parse(a); } catch { a = null; }
  if (!a) return null;
  const cep = String(o.shipping_postal_code || "").replace(/(\d{5})(\d{3})/, "$1-$2");
  return [[a.street, a.number].filter(Boolean).join(", "), a.complement, a.district, [a.city, a.state].filter(Boolean).join("/"), cep && "CEP " + cep]
    .filter(Boolean).join(" · ").slice(0, 500);
}
async function avisarCentral(cx, orderId, situacao, pagoEm) {
  if (!colunasAvisoOk) { console.error("aviso_central_colunas", "pendente"); return; }
  try {
    await cx.q("SAVEPOINT aviso_central");
    const o = (await cx.q(`SELECT id, order_reference, environment, customer_name, customer_phone, customer_email, customer_document,
        shipping_address, shipping_postal_code, shipping_cents, total_cents, paid_at FROM swc_orders WHERE id = ?`, [orderId]))[0];
    if (!o || o.environment !== "production") { await cx.q("RELEASE SAVEPOINT aviso_central"); return; }
    let jaRegistrado = false;
    try { jaRegistrado = (await cx.q("SELECT 1 FROM central_pedidos WHERE site_order_id = ? LIMIT 1", [orderId])).length > 0; } catch (_) {}
    // já virou pedido na Central: só volta a avisar se o pagamento for estornado
    if (jaRegistrado && situacao !== "Reembolsado") { await cx.q("RELEASE SAVEPOINT aviso_central"); return; }
    const itens = await cx.q("SELECT quantity, product_name, color_name, size_label FROM swc_order_items WHERE order_id = ?", [orderId]);
    let texto = itens.map(i => `${i.quantity}× ${[i.product_name, i.color_name, i.size_label].filter(Boolean).join(" · ")}`).join(", ");
    const cup = (await cx.q("SELECT coupon_code, discount_cents, shipping_discount_cents FROM swc_order_coupons WHERE order_id = ?", [orderId]))[0];
    if (cup) texto += ` · cupom ${cup.coupon_code} (−R$ ${((Number(cup.discount_cents) + Number(cup.shipping_discount_cents)) / 100).toFixed(2).replace(".", ",")})`;
    const now = paraBanco("ts", agora());
    await cx.q(`INSERT INTO central_avisos_site (id, site_order_id, site_ref, cliente_nome, cliente_contato, cliente_email, cliente_cpf, endereco,
        itens, frete, total, situacao, pago_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE situacao = VALUES(situacao), pago_em = COALESCE(VALUES(pago_em), pago_em), atualizado_em = VALUES(atualizado_em),
        cliente_nome = VALUES(cliente_nome), cliente_contato = VALUES(cliente_contato), cliente_email = VALUES(cliente_email),
        cliente_cpf = VALUES(cliente_cpf), endereco = VALUES(endereco), itens = VALUES(itens), frete = VALUES(frete), total = VALUES(total)`,
      [uuid(), o.id, o.order_reference, o.customer_name, o.customer_phone || null, o.customer_email || null, o.customer_document || null,
        enderecoTexto(o), texto || null, Number(o.shipping_cents || 0) / 100, Number(o.total_cents) / 100, situacao,
        pagoEm || o.paid_at || null, now]);
    await cx.q("UPDATE central_revisao SET rev = rev + 1 WHERE id = 1");
    await cx.q("RELEASE SAVEPOINT aviso_central");
  } catch (e) {
    try { await cx.q("ROLLBACK TO SAVEPOINT aviso_central"); } catch {}
    console.error("aviso_central_falhou", e && e.code);
  }
}

async function dbRpc(fn, payload) {
  if (!Object.prototype.hasOwnProperty.call(RPCS, fn)) throw new Error("invalid_database_function");
  try {
    return await tx(cx => RPCS[fn](cx, payload || {}));
  } catch (e) {
    const error = new Error("database_rpc_failed");
    error.status = 500;
    error.code = e && e.rpcCode ? e.rpcCode : null;
    if (!e || !e.rpcCode) console.error("db_rpc_failed", fn, e && e.code);
    throw error;
  }
}

module.exports = { dbRequest, dbRpc, isConfigured, garantirEstrutura, tx };
