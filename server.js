// SWC — Servidor Node para hospedagem própria (Hostinger).
// Reproduz o comportamento do Vercel (única dependência: mysql2, para o banco):
// - arquivos de public/ com os mesmos cabeçalhos do vercel.json (CSP, segurança, cache de assets);
// - funções de api/*.js com req.query, req.body, res.status().json() e res.send();
// - 404.html para rotas inexistentes.
// O vercel.json continua sendo a fonte única dos cabeçalhos.
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const API_DIR = path.join(ROOT, "api");
const seo = require("./lib/seo-server");
const MAX_BODY = 1024 * 1024; // 1 MB

// Variáveis de ambiente opcionais num arquivo .env (nunca versionado). O painel da hospedagem tem prioridade.
const envFile = path.join(ROOT, ".env");
if (fs.existsSync(envFile) && typeof process.loadEnvFile === "function") process.loadEnvFile(envFile);

// ---------- Cabeçalhos (lidos do vercel.json) ----------
const vercelConfig = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
const headerRules = (vercelConfig.headers || []).map(rule => ({
  test: new RegExp("^" + rule.source.replace(/[.+?^${}|[\]\\]/g, "\\$&").replace(/\(\\\.\*\)|\(\.\*\)/g, "(.*)") + "$"),
  headers: rule.headers
}));
function applyHeaderRules(res, pathname) {
  for (const rule of headerRules) if (rule.test.test(pathname)) for (const h of rule.headers) res.setHeader(h.key, h.value);
}

const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".gif": "image/gif", ".ico": "image/x-icon", ".avif": "image/avif", ".woff2": "font/woff2", ".woff": "font/woff",
  ".webmanifest": "application/manifest+json", ".mp4": "video/mp4"
};
const COMPRESSIBLE = new Set([".html", ".css", ".js", ".json", ".txt", ".xml", ".svg", ".webmanifest"]);

// ---------- Arquivos estáticos ----------
const fileCache = new Map(); // caminho -> { mtimeMs, body, etag, gzip, br }
function loadFile(file, stat) {
  const hit = fileCache.get(file);
  if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit;
  const body = fs.readFileSync(file);
  const entry = { mtimeMs: stat.mtimeMs, size: stat.size, body, etag: '"' + crypto.createHash("sha1").update(body).digest("hex").slice(0, 27) + '"' };
  if (COMPRESSIBLE.has(path.extname(file).toLowerCase()) && body.length > 512) {
    entry.br = zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } });
    entry.gzip = zlib.gzipSync(body, { level: 9 });
  }
  fileCache.set(file, entry);
  return entry;
}

function resolveStatic(pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return null; }
  if (rel.includes("\0")) return null;
  let file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) return null;
  try {
    let stat = fs.statSync(file);
    if (stat.isDirectory()) { file = path.join(file, "index.html"); stat = fs.statSync(file); }
    return stat.isFile() ? { file, stat } : null;
  } catch { return null; }
}

function sendStatic(req, res, found, status) {
  const entry = loadFile(found.file, found.stat);
  const ext = path.extname(found.file).toLowerCase();
  res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
  if (!res.hasHeader("Cache-Control")) res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
  res.setHeader("ETag", entry.etag);
  res.setHeader("Last-Modified", new Date(entry.mtimeMs).toUTCString());
  if (entry.gzip) res.setHeader("Vary", "Accept-Encoding");
  if (status === 200 && req.headers["if-none-match"] === entry.etag) { res.statusCode = 304; return res.end(); }
  let body = entry.body;
  const accept = String(req.headers["accept-encoding"] || "");
  if (entry.br && /\bbr\b/.test(accept)) { body = entry.br; res.setHeader("Content-Encoding", "br"); }
  else if (entry.gzip && /\bgzip\b/.test(accept)) { body = entry.gzip; res.setHeader("Content-Encoding", "gzip"); }
  res.statusCode = status;
  res.setHeader("Content-Length", body.length);
  return req.method === "HEAD" ? res.end() : res.end(body);
}

function sendNotFound(req, res) {
  const page = resolveStatic("/404.html");
  if (page) return sendStatic(req, res, page, 404);
  res.statusCode = 404; res.setHeader("Content-Type", "text/plain; charset=utf-8"); return res.end("Not Found");
}

// Resposta gerada na hora (sitemap, página da peça), comprimida como os arquivos estáticos.
function sendText(req, res, status, type, text, cache) {
  let body = Buffer.from(text);
  res.setHeader("Content-Type", type);
  res.setHeader("Cache-Control", cache);
  res.setHeader("Vary", "Accept-Encoding");
  const accept = String(req.headers["accept-encoding"] || "");
  if (/\bbr\b/.test(accept)) { body = zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }); res.setHeader("Content-Encoding", "br"); }
  else if (/\bgzip\b/.test(accept)) { body = zlib.gzipSync(body); res.setHeader("Content-Encoding", "gzip"); }
  res.statusCode = status;
  res.setHeader("Content-Length", body.length);
  return req.method === "HEAD" ? res.end() : res.end(body);
}

// ---------- Funções da API (formato Vercel) ----------
const handlers = new Map();
for (const name of fs.readdirSync(API_DIR)) {
  if (name.endsWith(".js")) handlers.set(name.slice(0, -3), require(path.join(API_DIR, name)));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on("data", chunk => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error("payload_too_large"), { status: 413 })); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function parseBody(raw, contentType) {
  if (!raw.length) return undefined;
  const type = String(contentType || "").split(";")[0].trim().toLowerCase();
  if (type === "application/json" || type.endsWith("+json")) {
    try { return JSON.parse(raw.toString("utf8")); }
    catch { throw Object.assign(new Error("invalid_json"), { status: 400 }); }
  }
  if (type === "application/x-www-form-urlencoded") return Object.fromEntries(new URLSearchParams(raw.toString("utf8")));
  if (type.startsWith("text/")) return raw.toString("utf8");
  return raw;
}

function withHelpers(res) {
  res.status = code => { res.statusCode = code; return res; };
  res.json = data => {
    if (!res.hasHeader("Content-Type")) res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.end(JSON.stringify(data));
  };
  res.send = data => {
    if (data === undefined || data === null) return res.end();
    if (Buffer.isBuffer(data)) { if (!res.hasHeader("Content-Type")) res.setHeader("Content-Type", "application/octet-stream"); return res.end(data); }
    if (typeof data === "object") return res.json(data);
    if (!res.hasHeader("Content-Type")) res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end(String(data));
  };
  return res;
}

async function runApi(req, res, name, url) {
  const handler = handlers.get(name);
  if (!handler) return sendNotFound(req, res);
  withHelpers(res);
  req.query = {};
  for (const [k, v] of url.searchParams) req.query[k] = k in req.query ? [].concat(req.query[k], v) : v;
  try {
    const raw = await readBody(req);
    req.rawBody = raw.toString("utf8"); // assinaturas de webhook usam o corpo bruto
    req.body = parseBody(raw, req.headers["content-type"]);
    await handler(req, res);
    if (!res.writableEnded) res.end();
  } catch (err) {
    if (!err.status) console.error("[api/" + name + "]", err);
    if (!res.headersSent) {
      res.statusCode = err.status || 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify({ error: err.status ? err.message : "internal_error" }));
    } else if (!res.writableEnded) res.end();
  }
}

// ---------- Servidor ----------
const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, "http://localhost"); } catch { res.statusCode = 400; return res.end(); }
  const pathname = url.pathname;
  // Endereço único: www → swampchill.com.br (301), antes de qualquer outra coisa.
  const toHost = seo.hostRedirect(req);
  if (toHost) { res.statusCode = 301; res.setHeader("Location", toHost); return res.end(); }
  applyHeaderRules(res, pathname);
  // Igual ao Vercel: HSTS em toda resposta servida por HTTPS (o SSL da hospedagem informa via x-forwarded-proto).
  if (String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https" || req.socket.encrypted) {
    res.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }

  const api = pathname.match(/^\/api\/([a-z0-9-]+)\/?$/);
  if (api) return runApi(req, res, api[1], url);
  if (pathname.startsWith("/api/")) return sendNotFound(req, res);

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405; res.setHeader("Allow", "GET, HEAD"); return res.end();
  }
  // Busca: sitemap gerado do catálogo e página da peça já montada no servidor.
  if (pathname === "/sitemap.xml") return sendText(req, res, 200, "application/xml; charset=utf-8", seo.sitemap(), "public, max-age=3600");
  const legacy = seo.legacyProductRedirect(url);
  if (legacy) { res.statusCode = 301; res.setHeader("Location", legacy); return res.end(); }
  if (pathname.startsWith(seo.PRODUCT_PREFIX)) {
    const html = seo.renderProduct(PUBLIC_DIR, pathname.slice(seo.PRODUCT_PREFIX.length));
    return html ? sendText(req, res, 200, "text/html; charset=utf-8", html, "public, max-age=0, must-revalidate") : sendNotFound(req, res);
  }
  const found = resolveStatic(pathname);
  return found ? sendStatic(req, res, found, 200) : sendNotFound(req, res);
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
server.requestTimeout = 30000;

// Banco: cria as tabelas da loja (se faltarem) logo ao subir, para o primeiro pedido não esperar.
const db = require("./lib/db-server");
if (db.isConfigured()) db.garantirEstrutura().then(() => console.log("Banco da loja pronto")).catch(e => console.error("Banco da loja indisponível", e && e.code));

// Conferência automática dos Pix pendentes no Mercado Pago (caso algum webhook se perca).
const { conferirPendentes } = require("./lib/pagamentos");
const conferir = () => { if (db.isConfigured()) conferirPendentes().then(r => { if (r?.conferidos) console.log("conferencia_pendentes", JSON.stringify(r)); }).catch(e => console.error("conferencia_falhou", e && e.message)); };
setTimeout(conferir, 15000).unref();
setInterval(conferir, 2 * 60000).unref();

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => console.log("SWC no ar na porta " + port));

process.on("unhandledRejection", err => console.error("[unhandledRejection]", err));
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => server.close(() => process.exit(0)));
