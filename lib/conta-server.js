// SWC — Contas de cliente: entrar com código enviado por e-mail (sem senha), dados, endereços e pedidos.
// Sessão em cookie HttpOnly; no banco fica só o hash do token. Cartão nunca é guardado pela SWC.
// Os pedidos da conta são os feitos com o mesmo e-mail (o código prova que a pessoa é dona dele).
"use strict";
const crypto = require("crypto");
const { tx, isConfigured } = require("./db-server");

const COOKIE = "swc_sessao";
const SESSAO_DIAS = 60;
const CODIGO_MIN = 10;
const MAX_TENTATIVAS = 5;
const MAX_ENDERECOS = 5;
const UF = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));

const sha = s => crypto.createHash("sha256").update(String(s)).digest("hex");
const agora = () => new Date();
const ts = d => d.toISOString().replace("T", " ").replace("Z", "");
const lerTs = v => v ? (/^\d{4}-\d{2}-\d{2} /.test(v) ? v.replace(" ", "T") + "Z" : v) : null;
const uuid = () => crypto.randomUUID();
const erro = (code, status = 422) => Object.assign(new Error(code), { code, status });

function normEmail(e) {
  const s = String(e || "").trim().toLowerCase();
  return s.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) ? s : null;
}
function cpfValido(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  for (const len of [9, 10]) { let s = 0; for (let i = 0; i < len; i++) s += Number(cpf[i]) * (len + 1 - i); if ((s * 10) % 11 % 10 !== Number(cpf[len])) return false; }
  return true;
}
const texto = (v, max) => { const s = String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim(); return s ? s.slice(0, max) : null; };

/* ---------- e-mail (Hostinger Mail API, a mesma dos avisos de pedido) ---------- */
function emailLigado() { return Boolean(process.env.MAIL_API_TOKEN && process.env.MAIL_MAILBOX_ID); }
async function enviarCodigo(email, codigo) {
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#10351F">
    <div style="background:#10351F;color:#B09732;padding:16px 20px;font-size:12px;letter-spacing:3px">SWAMP CHILL · SUA CONTA</div>
    <div style="padding:22px;border:1px solid #e6dfcf">
      <p style="margin:0 0 14px">Seu código para entrar:</p>
      <p style="margin:0 0 14px;font:bold 34px Georgia,serif;letter-spacing:8px">${codigo}</p>
      <p style="margin:0;color:#666;font-size:13px">Vale por ${CODIGO_MIN} minutos. Se não foi você, é só ignorar este e-mail.</p>
    </div></div>`;
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const r = await fetch(`https://api.mail.hostinger.com/api/v1/mailboxes/${encodeURIComponent(process.env.MAIL_MAILBOX_ID)}/send`, {
      method: "POST",
      headers: { Authorization: "Bearer " + process.env.MAIL_API_TOKEN, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ to: [email], displayName: "Swamp Chill", subject: `${codigo} é seu código Swamp Chill`, html, text: `Seu código para entrar na Swamp Chill: ${codigo}\nVale por ${CODIGO_MIN} minutos. Se não foi você, ignore este e-mail.` }),
      signal: controller.signal
    });
    if (!r.ok) throw erro("email_falhou", 502);
  } finally { clearTimeout(timer); }
}

/* ---------- código e sessão ---------- */
async function pedirCodigo(emailBruto) {
  const email = normEmail(emailBruto);
  if (!email) throw erro("invalid_email");
  if (!emailLigado() && process.env.SWC_DEV_LOGIN !== "1") throw erro("email_indisponivel", 503);
  const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  await tx(async cx => {
    const n = (await cx.q("SELECT COUNT(*) AS n FROM swc_login_codes WHERE email = ? AND created_at > ?", [email, ts(new Date(Date.now() - 3600e3))]))[0].n;
    if (Number(n) >= 5) throw erro("too_many_requests", 429);
    await cx.q("UPDATE swc_login_codes SET used_at = ? WHERE email = ? AND used_at IS NULL", [ts(agora()), email]);
    await cx.q("INSERT INTO swc_login_codes (id, email, code_hash, expires_at) VALUES (?, ?, ?, ?)", [uuid(), email, sha(email + ":" + codigo), ts(new Date(Date.now() + CODIGO_MIN * 60e3))]);
    await cx.q("DELETE FROM swc_login_codes WHERE created_at < ?", [ts(new Date(Date.now() - 2 * 86400e3))]);
  });
  if (emailLigado()) await enviarCodigo(email, codigo);
  // só em teste local (variável nunca definida na hospedagem): devolve o código para dispensar o e-mail
  return process.env.SWC_DEV_LOGIN === "1" && process.env.NODE_ENV !== "production" ? { devCode: codigo } : {};
}

async function entrar(emailBruto, codigoBruto) {
  const email = normEmail(emailBruto), codigo = String(codigoBruto || "").replace(/\D/g, "");
  if (!email || codigo.length !== 6) throw erro("invalid_code");
  const r = await tx(async cx => {
    const c = (await cx.q("SELECT id, code_hash, attempts, expires_at FROM swc_login_codes WHERE email = ? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1 FOR UPDATE", [email]))[0];
    if (!c || new Date(lerTs(c.expires_at)) < agora()) return { falha: erro("code_expired") };
    if (Number(c.attempts) >= MAX_TENTATIVAS) return { falha: erro("code_locked", 429) };
    const ok = crypto.timingSafeEqual(Buffer.from(c.code_hash), Buffer.from(sha(email + ":" + codigo)));
    if (!ok) {
      // a tentativa errada precisa ficar gravada, então a transação termina normalmente e o erro sai depois
      await cx.q("UPDATE swc_login_codes SET attempts = attempts + 1 WHERE id = ?", [c.id]);
      const travou = Number(c.attempts) + 1 >= MAX_TENTATIVAS;
      return { falha: erro(travou ? "code_locked" : "invalid_code", travou ? 429 : 422) };
    }
    const n = ts(agora());
    await cx.q("UPDATE swc_login_codes SET used_at = ? WHERE id = ?", [n, c.id]);
    await cx.q("INSERT IGNORE INTO swc_customers (id, email) VALUES (?, ?)", [uuid(), email]);
    const cli = (await cx.q("SELECT id FROM swc_customers WHERE email = ?", [email]))[0];
    await cx.q("UPDATE swc_customers SET last_login_at = ? WHERE id = ?", [n, cli.id]);
    const token = crypto.randomBytes(32).toString("base64url");
    await cx.q("INSERT INTO swc_sessions (id, customer_id, token_hash, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)", [uuid(), cli.id, sha(token), ts(new Date(Date.now() + SESSAO_DIAS * 86400e3)), n]);
    await cx.q("DELETE FROM swc_sessions WHERE expires_at < ?", [n]);
    return { token };
  });
  if (r.falha) throw r.falha;
  return r.token;
}

function tokenDoCookie(req) {
  const m = String(req.headers.cookie || "").match(new RegExp("(?:^|;\\s*)" + COOKIE + "=([A-Za-z0-9_-]{30,80})"));
  return m ? m[1] : null;
}
function seguro(req) { return String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https" || Boolean(req.socket && req.socket.encrypted); }
function cookieSessao(req, token) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSAO_DIAS * 86400}${seguro(req) ? "; Secure" : ""}`;
}
function cookieSair(req) { return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${seguro(req) ? "; Secure" : ""}`; }

async function clienteDaSessao(cx, req) {
  const token = tokenDoCookie(req);
  if (!token) return null;
  const s = (await cx.q("SELECT s.id AS sid, s.last_seen_at, c.* FROM swc_sessions s JOIN swc_customers c ON c.id = s.customer_id WHERE s.token_hash = ? AND s.expires_at > ? LIMIT 1", [sha(token), ts(agora())]))[0];
  if (!s) return null;
  if (!s.last_seen_at || Date.now() - new Date(lerTs(s.last_seen_at)).getTime() > 3600e3) await cx.q("UPDATE swc_sessions SET last_seen_at = ? WHERE id = ?", [ts(agora()), s.sid]);
  return s;
}

async function sair(req) {
  const token = tokenDoCookie(req);
  if (token) await tx(cx => cx.q("DELETE FROM swc_sessions WHERE token_hash = ?", [sha(token)]));
}

/* ---------- leitura da conta ---------- */
const ETAPAS = ["recebido", "pago", "producao", "enviado", "entregue"];
function etapaDoPedido(o, f) {
  if (["cancelled", "failed"].includes(o.status)) return "cancelado";
  if (o.status === "refunded") return "reembolsado";
  if (o.status === "delivered" || f?.status === "delivered") return "entregue";
  if (o.status === "shipped" || f?.status === "shipped" || f?.tracking_code) return "enviado";
  if (["production_pending", "in_production"].includes(o.status) || ["confirmed", "in_production", "awaiting_production_payment", "submitted"].includes(f?.status)) return "producao";
  if (o.status === "paid") return "pago";
  return "recebido";
}
const urlSegura = u => typeof u === "string" && /^https:\/\/[^\s"<>]{4,490}$/.test(u) ? u : null;

function perfil(c) {
  return { email: c.email, name: c.name, phone: c.phone, document: c.document, preferredPayment: c.preferred_payment, since: lerTs(c.created_at) };
}
const endereco = a => ({ id: a.id, label: a.label, postalCode: a.postal_code, street: a.street, number: a.number, complement: a.complement, district: a.district, city: a.city, state: a.state, isDefault: Boolean(Number(a.is_default)) });

async function pedidosDe(cx, email) {
  const os = await cx.q(`SELECT id, order_reference, environment, status, created_at, paid_at, updated_at, subtotal_cents, shipping_cents, total_cents,
      shipping_service_name, shipping_address, shipping_postal_code FROM swc_orders WHERE customer_email = ? AND status <> 'draft' ORDER BY created_at DESC LIMIT 30`, [email]);
  if (!os.length) return [];
  const ids = os.map(o => o.id), marca = ids.map(() => "?").join(",");
  const itens = await cx.q(`SELECT order_id, product_name, color_name, size_label, quantity, unit_price_cents FROM swc_order_items WHERE order_id IN (${marca})`, ids);
  const fs = await cx.q(`SELECT order_id, status, tracking_code, tracking_url, carrier, updated_at FROM swc_fulfillments WHERE order_id IN (${marca})`, ids);
  const pags = await cx.q(`SELECT order_id, method, status FROM swc_payments WHERE order_id IN (${marca}) ORDER BY created_at DESC`, ids);
  return os.map(o => {
    const f = fs.find(x => x.order_id === o.id), p = pags.find(x => x.order_id === o.id);
    let end = null; try { end = typeof o.shipping_address === "string" ? JSON.parse(o.shipping_address) : o.shipping_address; } catch { end = null; }
    return {
      reference: o.order_reference, test: o.environment !== "production", createdAt: lerTs(o.created_at), paidAt: lerTs(o.paid_at), updatedAt: lerTs(o.updated_at),
      stage: etapaDoPedido(o, f), stages: ETAPAS,
      subtotalCents: Number(o.subtotal_cents), shippingCents: Number(o.shipping_cents), totalCents: Number(o.total_cents),
      shippingService: o.shipping_service_name, payment: p ? { method: p.method, status: p.status } : null,
      address: end ? { street: end.street, number: end.number, complement: end.complement, district: end.district, city: end.city, state: end.state, postalCode: o.shipping_postal_code } : null,
      tracking: f && f.tracking_code ? { code: f.tracking_code, url: urlSegura(f.tracking_url), carrier: f.carrier } : null,
      items: itens.filter(i => i.order_id === o.id).map(i => ({ name: i.product_name, color: i.color_name, size: i.size_label, quantity: Number(i.quantity), unitCents: Number(i.unit_price_cents) }))
    };
  });
}

async function conta(req) {
  return tx(async cx => {
    const c = await clienteDaSessao(cx, req);
    if (!c) return null;
    const ends = await cx.q("SELECT * FROM swc_customer_addresses WHERE customer_id = ? ORDER BY is_default DESC, updated_at DESC", [c.id]);
    return { profile: perfil(c), addresses: ends.map(endereco), orders: await pedidosDe(cx, c.email) };
  });
}

/* ---------- escrita ---------- */
async function comCliente(req, fn) {
  return tx(async cx => {
    const c = await clienteDaSessao(cx, req);
    if (!c) throw erro("not_signed_in", 401);
    return fn(cx, c);
  });
}

function lerPerfil(b) {
  const out = {};
  if ("name" in b) { const n = texto(b.name, 120); if (n && n.split(" ").filter(Boolean).length < 2) throw erro("invalid_name"); out.name = n; }
  if ("phone" in b) { const d = String(b.phone || "").replace(/\D/g, ""); if (d && !/^\d{10,11}$/.test(d)) throw erro("invalid_phone"); out.phone = d || null; }
  if ("document" in b) { const d = String(b.document || "").replace(/\D/g, ""); if (d && !cpfValido(d)) throw erro("invalid_cpf"); out.document = d || null; }
  if ("preferredPayment" in b) { const p = b.preferredPayment; if (p !== null && p !== "pix" && p !== "card") throw erro("invalid_payment"); out.preferred_payment = p; }
  return out;
}
async function salvarPerfil(req, b) {
  const d = lerPerfil(b || {});
  return comCliente(req, async (cx, c) => {
    const cs = Object.keys(d);
    if (cs.length) await cx.q(`UPDATE swc_customers SET ${cs.map(k => "`" + k + "` = ?").join(", ")}, updated_at = ? WHERE id = ?`, [...cs.map(k => d[k]), ts(agora()), c.id]);
    return { ok: true };
  });
}

function lerEndereco(b) {
  const cep = String(b.postalCode || "").replace(/\D/g, "");
  const a = {
    label: texto(b.label, 40), postal_code: cep, street: texto(b.street, 160), number: texto(b.number, 20), complement: texto(b.complement, 80),
    district: texto(b.district, 100), city: texto(b.city, 100), state: String(b.state || "").trim().toUpperCase()
  };
  if (!/^\d{8}$/.test(cep)) throw erro("invalid_cep");
  if (!a.street || a.street.length < 2 || !a.number || !a.district || !a.city || !UF.has(a.state)) throw erro("invalid_address");
  return a;
}
async function salvarEndereco(req, b) {
  const a = lerEndereco(b || {}), padrao = b && b.isDefault === true;
  const id = b && typeof b.id === "string" && /^[0-9a-f-]{36}$/.test(b.id) ? b.id : null;
  return comCliente(req, async (cx, c) => {
    const n = ts(agora());
    let alvo = id;
    if (alvo) {
      const r = await cx.q("SELECT id FROM swc_customer_addresses WHERE id = ? AND customer_id = ?", [alvo, c.id]);
      if (!r.length) throw erro("not_found", 404);
    } else {
      // mesmo CEP e número = mesmo endereço: atualiza em vez de duplicar (ex.: salvo de novo pelo checkout)
      const igual = (await cx.q("SELECT id FROM swc_customer_addresses WHERE customer_id = ? AND postal_code = ? AND number = ?", [c.id, a.postal_code, a.number]))[0];
      if (igual) alvo = igual.id;
      else {
        const total = (await cx.q("SELECT COUNT(*) AS n FROM swc_customer_addresses WHERE customer_id = ?", [c.id]))[0].n;
        if (Number(total) >= MAX_ENDERECOS) throw erro("too_many_addresses");
      }
    }
    const tem = (await cx.q("SELECT COUNT(*) AS n FROM swc_customer_addresses WHERE customer_id = ?", [c.id]))[0].n;
    const virarPadrao = padrao || Number(tem) === 0;
    if (virarPadrao) await cx.q("UPDATE swc_customer_addresses SET is_default = 0 WHERE customer_id = ?", [c.id]);
    if (alvo) {
      await cx.q(`UPDATE swc_customer_addresses SET label = ?, postal_code = ?, street = ?, number = ?, complement = ?, district = ?, city = ?, state = ?,
          is_default = CASE WHEN ? THEN 1 ELSE is_default END, updated_at = ? WHERE id = ? AND customer_id = ?`,
        [a.label, a.postal_code, a.street, a.number, a.complement, a.district, a.city, a.state, virarPadrao ? 1 : 0, n, alvo, c.id]);
    } else {
      alvo = uuid();
      await cx.q(`INSERT INTO swc_customer_addresses (id, customer_id, label, postal_code, street, number, complement, district, city, state, is_default)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [alvo, c.id, a.label, a.postal_code, a.street, a.number, a.complement, a.district, a.city, a.state, virarPadrao ? 1 : 0]);
    }
    return { ok: true, id: alvo };
  });
}
async function removerEndereco(req, id) {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id)) throw erro("not_found", 404);
  return comCliente(req, async (cx, c) => {
    const r = (await cx.q("SELECT is_default FROM swc_customer_addresses WHERE id = ? AND customer_id = ?", [id, c.id]))[0];
    if (!r) throw erro("not_found", 404);
    await cx.q("DELETE FROM swc_customer_addresses WHERE id = ? AND customer_id = ?", [id, c.id]);
    if (Number(r.is_default)) {
      const prox = (await cx.q("SELECT id FROM swc_customer_addresses WHERE customer_id = ? ORDER BY updated_at DESC LIMIT 1", [c.id]))[0];
      if (prox) await cx.q("UPDATE swc_customer_addresses SET is_default = 1 WHERE id = ?", [prox.id]);
    }
    return { ok: true };
  });
}

module.exports = { pedirCodigo, entrar, sair, conta, salvarPerfil, salvarEndereco, removerEndereco, cookieSessao, cookieSair, isConfigured, normEmail, cpfValido, etapaDoPedido };
