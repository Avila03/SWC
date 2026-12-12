// SWC — Conta do cliente.
// GET: dados da conta (perfil, endereços, pedidos) ou 401.
// POST { action }: "entrar" (e-mail e senha), "codigo" (código para confirmar o e-mail ou redefinir a senha),
// "cadastrar", "redefinir", "senha" (trocar), "sair", "perfil", "endereco", "remover-endereco".
// Só JSON, mesma origem; sessão em cookie HttpOnly. Nunca registra e-mail, senha, código ou token em logs.
"use strict";
const C = require("../lib/conta-server");
const usage = new Map();

function limited(req, peso = 1, max = 40) {
  const id = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim().slice(0, 90);
  const now = Date.now();
  const list = (usage.get(id) || []).filter(t => now - t < 60000);
  for (let i = 0; i < peso; i++) list.push(now);
  usage.set(id, list);
  if (usage.size > 500) for (const [k, v] of usage) if (!v.length || now - v[v.length - 1] > 60000) usage.delete(k);
  return list.length > max;
}
function mesmaOrigem(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // navegadores mandam Origin em POST de outro site; sem ele, vale o SameSite do cookie
  try { return new URL(origin).host === String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim(); } catch { return false; }
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (!C.isConfigured()) return res.status(503).json({ error: "not_configured" });
  try {
    if (req.method === "GET") {
      if (limited(req)) return res.status(429).json({ error: "too_many_requests" });
      const d = await C.conta(req);
      if (!d) return res.status(401).json({ error: "not_signed_in" });
      return res.status(200).json(d);
    }
    if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "method_not_allowed" }); }
    if (!String(req.headers["content-type"] || "").toLowerCase().includes("application/json")) return res.status(415).json({ error: "json_required" });
    if (!mesmaOrigem(req)) return res.status(403).json({ error: "forbidden" });
    const b = req.body && typeof req.body === "object" ? req.body : {};
    switch (b.action) {
      case "codigo": {
        if (limited(req, 4)) return res.status(429).json({ error: "too_many_requests" });
        const r = await C.pedirCodigo(b.email);
        return res.status(200).json({ ok: true, ...r });
      }
      case "entrar": {
        if (limited(req, 3)) return res.status(429).json({ error: "too_many_requests" });
        const token = await C.entrar(b.email, b.password);
        res.setHeader("Set-Cookie", C.cookieSessao(req, token));
        return res.status(200).json({ ok: true });
      }
      case "cadastrar":
      case "redefinir": {
        if (limited(req, 3)) return res.status(429).json({ error: "too_many_requests" });
        const token = await C.definirSenhaComCodigo(b.email, b.code, b.password, b.action === "cadastrar" ? "cadastro" : "redefinir");
        res.setHeader("Set-Cookie", C.cookieSessao(req, token));
        return res.status(200).json({ ok: true });
      }
      case "senha":
        if (limited(req, 3)) return res.status(429).json({ error: "too_many_requests" });
        return res.status(200).json(await C.trocarSenha(req, b.current, b.password));
      case "sair":
        await C.sair(req);
        res.setHeader("Set-Cookie", C.cookieSair(req));
        return res.status(200).json({ ok: true });
      case "perfil":
        if (limited(req)) return res.status(429).json({ error: "too_many_requests" });
        return res.status(200).json(await C.salvarPerfil(req, b.profile));
      case "endereco":
        if (limited(req)) return res.status(429).json({ error: "too_many_requests" });
        return res.status(200).json(await C.salvarEndereco(req, b.address));
      case "remover-endereco":
        if (limited(req)) return res.status(429).json({ error: "too_many_requests" });
        return res.status(200).json(await C.removerEndereco(req, b.id));
      default:
        return res.status(422).json({ error: "invalid_action" });
    }
  } catch (error) {
    if (error && error.code && error.status && error.status < 500) return res.status(error.status).json({ error: error.code });
    if (error && error.code === "email_falhou") return res.status(502).json({ error: "email_falhou" });
    if (error && error.code === "email_indisponivel") return res.status(503).json({ error: "email_indisponivel" });
    console.error("conta_falhou", error && (error.code || error.message));
    return res.status(502).json({ error: "unavailable" });
  }
};
