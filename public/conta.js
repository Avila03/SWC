// SWC — Minha conta: entrar com código no e-mail, pedidos com acompanhamento, dados, endereços e pagamento preferido.
(() => {
  "use strict";
  const $ = s => document.querySelector(s);
  const S = window.SWC;
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const digits = s => String(s || "").replace(/\D/g, "");
  const money = c => (Number(c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const ERR = {
    invalid_email: "Confira o e-mail.", invalid_code: "Código incorreto. Confira e tente de novo.", code_expired: "O código expirou. Peça um novo.",
    code_locked: "Muitas tentativas com este código. Peça um novo.", too_many_requests: "Muitas tentativas. Aguarde alguns minutos.",
    email_indisponivel: "O envio de e-mail ainda não está ativo. Tente mais tarde.", email_falhou: "Não conseguimos enviar o e-mail agora. Tente de novo.",
    invalid_name: "Informe nome e sobrenome.", invalid_phone: "Confira o telefone com DDD.", invalid_cpf: "Confira o CPF.",
    invalid_cep: "Confira o CEP.", invalid_address: "Complete o endereço.", too_many_addresses: "Limite de 5 endereços. Remova um para adicionar outro.",
    not_signed_in: "Sua sessão terminou. Entre de novo."
  };
  const voltar = (() => { const v = new URLSearchParams(location.search).get("voltar"); return v && /^\/(?!\/)[\w\-./?=&%]*$/.test(v) ? v : null; })();
  let conta = null, email = "";

  async function api(action, body) {
    const r = await fetch("/api/conta", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ action, ...body }) });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401) { mostrarLogin(); throw new Error("not_signed_in"); }
    if (!r.ok) throw new Error(d.error || "unavailable");
    return d;
  }
  const falha = e => ERR[e.message] || "Não foi possível agora. Tente de novo.";

  /* ---------- entrar ---------- */
  function mostrarLogin() { $("#a-loading").hidden = true; $("#a-dash").hidden = true; $("#a-login").hidden = false; }
  $("#a-form-email").addEventListener("submit", async e => {
    e.preventDefault();
    email = $("#a-email").value.trim();
    const msg = $("#a-login-msg"); msg.textContent = "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = ERR.invalid_email; return; }
    const b = $("#a-send"); b.disabled = true; b.textContent = "Enviando…";
    try {
      const d = await api("codigo", { email });
      $("#a-form-email").hidden = true; $("#a-form-code").hidden = false;
      $("#a-sent").textContent = "Mandamos um código para " + email + ". Confira também o spam.";
      if (d.devCode) $("#a-code").value = d.devCode; // só em teste local
      $("#a-code").focus();
    } catch (err) { msg.textContent = falha(err); }
    finally { b.disabled = false; b.textContent = "Receber código"; }
  });
  $("#a-code").addEventListener("input", e => { e.target.value = digits(e.target.value).slice(0, 6); if (e.target.value.length === 6) $("#a-form-code").requestSubmit(); });
  $("#a-form-code").addEventListener("submit", async e => {
    e.preventDefault();
    const msg = $("#a-login-msg"); msg.textContent = "";
    const code = digits($("#a-code").value);
    if (code.length !== 6) { msg.textContent = ERR.invalid_code; return; }
    const b = $("#a-enter"); b.disabled = true; b.textContent = "Entrando…";
    try {
      await api("entrar", { email, code });
      if (voltar) { location.href = voltar; return; }
      await carregar();
    } catch (err) { msg.textContent = falha(err); $("#a-code").select(); }
    finally { b.disabled = false; b.textContent = "Entrar"; }
  });
  $("#a-resend").addEventListener("click", () => { $("#a-form-code").hidden = true; $("#a-form-email").hidden = false; $("#a-form-email").requestSubmit(); });
  $("#a-change").addEventListener("click", () => { $("#a-form-code").hidden = true; $("#a-form-email").hidden = false; $("#a-login-msg").textContent = ""; $("#a-email").focus(); });
  $("#a-logout").addEventListener("click", async () => { try { await api("sair", {}); } catch (_) {} conta = null; $("#a-form-code").hidden = true; $("#a-form-email").hidden = false; mostrarLogin(); });

  /* ---------- abas ---------- */
  const abas = [...document.querySelectorAll(".a-tabs [data-tab]")];
  function aba(nome) {
    abas.forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === nome)));
    document.querySelectorAll(".a-panel").forEach(p => { p.hidden = p.dataset.panel !== nome; });
    history.replaceState(null, "", "#" + nome);
  }
  abas.forEach(b => b.addEventListener("click", () => aba(b.dataset.tab)));

  /* ---------- pedidos ---------- */
  const ETAPA = { recebido: "Pedido recebido", pago: "Pagamento confirmado", producao: "Em produção", enviado: "Enviado", entregue: "Entregue" };
  const STATUS = { recebido: "Aguardando pagamento", pago: "Pagamento confirmado", producao: "Em produção", enviado: "A caminho", entregue: "Entregue", cancelado: "Cancelado", reembolsado: "Reembolsado" };
  const data = iso => iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" }) : "";
  function pedidos() {
    const box = $("#a-orders");
    if (!conta.orders.length) {
      const v = el("div", "a-empty"); v.append(el("p", "", "Nenhum pedido ainda."), Object.assign(el("a", "g-link", "Ver as peças →"), { href: "/#colecao" }));
      box.replaceChildren(v); return;
    }
    box.replaceChildren(...conta.orders.map(o => {
      const card = el("article", "a-order");
      const top = el("header", "a-order-top");
      const t = el("div"); t.append(el("p", "a-ref", "PEDIDO " + o.reference + (o.test ? " · TESTE" : "")), el("p", "a-date", data(o.createdAt) + " · " + money(o.totalCents)));
      top.append(t, el("span", "a-pill is-" + o.stage, STATUS[o.stage] || ""));
      card.append(top);
      if (!["cancelado", "reembolsado"].includes(o.stage)) {
        const ol = el("ol", "a-track"); const at = o.stages.indexOf(o.stage);
        o.stages.forEach((s, i) => { const li = el("li", i < at ? "ok" : i === at ? "now" : ""); li.append(el("i"), el("span", "", ETAPA[s])); ol.append(li); });
        card.append(ol);
      }
      if (o.tracking) {
        const tr = el("p", "a-tracking"); tr.append(el("b", "", "Rastreio "), document.createTextNode((o.tracking.carrier ? o.tracking.carrier + " · " : "") + o.tracking.code + " "));
        if (o.tracking.url) { const a = el("a", "g-link", "Acompanhar →"); a.href = o.tracking.url; a.target = "_blank"; a.rel = "noopener noreferrer"; tr.append(a); }
        card.append(tr);
      }
      const det = el("details", "a-order-more"); det.append(el("summary", "", "Detalhes"));
      const ul = el("ul", "a-items");
      o.items.forEach(i => { const li = el("li"); li.append(el("span", "", i.quantity + "× " + i.name + (i.color || i.size ? " · " + [i.color, i.size].filter(Boolean).join(" · ") : "")), el("b", "", money(i.unitCents * i.quantity))); ul.append(li); });
      const fr = el("li"); fr.append(el("span", "", "Frete" + (o.shippingService ? " · " + o.shippingService : "")), el("b", "", o.shippingCents ? money(o.shippingCents) : "—")); ul.append(fr);
      det.append(ul);
      if (o.address) det.append(el("p", "a-addr-line", "Entrega: " + [o.address.street + ", " + o.address.number, o.address.complement, o.address.district, o.address.city + "/" + o.address.state].filter(Boolean).join(" · ")));
      if (o.payment) det.append(el("p", "a-addr-line", "Pagamento: " + (o.payment.method === "card" ? "Cartão" : "Pix")));
      card.append(det);
      return card;
    }));
  }

  /* ---------- dados ---------- */
  const fmtCpf = d => d.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  const fmtFone = d => d.length > 10 ? d.replace(/(\d{2})(\d{5})(\d{0,4})/, "($1) $2-$3") : d.replace(/(\d{2})(\d{0,4})(\d{0,4})/, (m, a, b, c) => "(" + a + (b ? ") " + b : "") + (c ? "-" + c : ""));
  $("#d-cpf").addEventListener("input", e => { e.target.value = fmtCpf(digits(e.target.value).slice(0, 11)); });
  $("#d-phone").addEventListener("input", e => { e.target.value = fmtFone(digits(e.target.value).slice(0, 11)); });
  function dados() {
    const p = conta.profile;
    $("#d-name").value = p.name || ""; $("#d-email").value = p.email; $("#d-phone").value = p.phone ? fmtFone(p.phone) : ""; $("#d-cpf").value = p.document ? fmtCpf(p.document) : "";
    document.querySelectorAll('input[name="a-pay"]').forEach(r => { r.checked = r.value === (p.preferredPayment || "pix"); });
  }
  $("#a-form-data").addEventListener("submit", async e => {
    e.preventDefault(); const msg = $("#d-msg"); msg.textContent = "";
    try {
      await api("perfil", { profile: { name: $("#d-name").value, phone: $("#d-phone").value, document: $("#d-cpf").value } });
      msg.textContent = "Dados salvos."; await carregar(true);
    } catch (err) { msg.textContent = falha(err); }
  });
  document.querySelectorAll('input[name="a-pay"]').forEach(r => r.addEventListener("change", async () => {
    const msg = $("#p-msg"); msg.textContent = "";
    try { await api("perfil", { profile: { preferredPayment: r.value } }); msg.textContent = "Preferência salva."; conta.profile.preferredPayment = r.value; }
    catch (err) { msg.textContent = falha(err); }
  }));

  /* ---------- endereços ---------- */
  function enderecos() {
    const ul = $("#a-addrs");
    if (!conta.addresses.length) { ul.replaceChildren(el("li", "a-empty-line", "Nenhum endereço salvo.")); }
    else ul.replaceChildren(...conta.addresses.map(a => {
      const li = el("li", "a-addr" + (a.isDefault ? " is-default" : ""));
      const t = el("div");
      t.append(el("strong", "", (a.label || "Endereço") + (a.isDefault ? " · principal" : "")),
        el("span", "", a.street + ", " + a.number + (a.complement ? " · " + a.complement : "")),
        el("span", "", a.district + " · " + a.city + "/" + a.state + " · CEP " + a.postalCode.replace(/(\d{5})(\d{3})/, "$1-$2")));
      const acts = el("div", "a-addr-acts");
      const ed = el("button", "a-link", "Editar"); ed.type = "button"; ed.addEventListener("click", () => abrirForm(a));
      const rm = el("button", "a-link", "Remover"); rm.type = "button";
      rm.addEventListener("click", async () => { if (!confirm("Remover este endereço?")) return; try { await api("remover-endereco", { id: a.id }); await carregar(true); } catch (err) { alert(falha(err)); } });
      acts.append(ed, rm);
      if (!a.isDefault) { const df = el("button", "a-link", "Tornar principal"); df.type = "button"; df.addEventListener("click", async () => { try { await api("endereco", { address: { ...a, isDefault: true } }); await carregar(true); } catch (err) { alert(falha(err)); } }); acts.append(df); }
      li.append(t, acts); return li;
    }));
    $("#a-add-addr").hidden = conta.addresses.length >= 5;
  }
  const F = ["id", "label", "cep", "street", "number", "complement", "district", "city", "state"];
  function abrirForm(a) {
    const f = $("#a-form-addr"); f.hidden = false; $("#a-add-addr").hidden = true; $("#e-msg").textContent = "";
    const v = a ? { id: a.id, label: a.label, cep: a.postalCode.replace(/(\d{5})(\d{3})/, "$1-$2"), street: a.street, number: a.number, complement: a.complement, district: a.district, city: a.city, state: a.state } : {};
    F.forEach(k => { $("#e-" + k).value = v[k] || ""; });
    $("#e-default").checked = a ? a.isDefault : !conta.addresses.length;
    $("#e-cep").focus();
  }
  $("#a-add-addr").addEventListener("click", () => abrirForm(null));
  $("#e-cancel").addEventListener("click", () => { $("#a-form-addr").hidden = true; $("#a-add-addr").hidden = conta.addresses.length >= 5; });
  $("#e-cep").addEventListener("input", async e => {
    const d = digits(e.target.value).slice(0, 8); e.target.value = d.replace(/(\d{5})(\d)/, "$1-$2");
    if (d.length !== 8) return;
    try {
      const r = await fetch("https://viacep.com.br/ws/" + d + "/json/"); const j = await r.json();
      if (j && !j.erro) { if (!$("#e-street").value) $("#e-street").value = j.logradouro || ""; if (!$("#e-district").value) $("#e-district").value = j.bairro || ""; $("#e-city").value = j.localidade || ""; $("#e-state").value = j.uf || ""; $("#e-number").focus(); }
    } catch (_) {}
  });
  $("#a-form-addr").addEventListener("submit", async e => {
    e.preventDefault(); const msg = $("#e-msg"); msg.textContent = "";
    const address = { id: $("#e-id").value || undefined, label: $("#e-label").value, postalCode: $("#e-cep").value, street: $("#e-street").value, number: $("#e-number").value,
      complement: $("#e-complement").value, district: $("#e-district").value, city: $("#e-city").value, state: $("#e-state").value, isDefault: $("#e-default").checked };
    try { await api("endereco", { address }); $("#a-form-addr").hidden = true; await carregar(true); }
    catch (err) { msg.textContent = falha(err); }
  });

  /* ---------- carregar ---------- */
  async function carregar(manterAba) {
    let r;
    try { r = await fetch("/api/conta", { credentials: "same-origin", cache: "no-store" }); }
    catch (_) { $("#a-loading").textContent = "Sem conexão. Atualize a página."; return; }
    if (r.status === 401) return mostrarLogin();
    if (!r.ok) { $("#a-loading").textContent = "A conta está indisponível agora. Tente mais tarde."; $("#a-loading").hidden = false; return; }
    conta = await r.json();
    const p = conta.profile, primeiro = (p.name || "").split(" ")[0];
    $("#a-hello").textContent = primeiro ? "Olá, " + primeiro + "." : "Olá.";
    $("#a-mail").textContent = p.email;
    $("#a-loading").hidden = true; $("#a-login").hidden = true; $("#a-dash").hidden = false;
    pedidos(); dados(); enderecos();
    if (!manterAba) { const h = location.hash.slice(1); aba(["pedidos", "dados", "enderecos", "pagamento"].includes(h) ? h : "pedidos"); }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => carregar()); else carregar();
})();
