// SWC — Checkout em etapas: sacola → entrega → dados → Pix.
// Preço, frete e pedido são sempre recalculados no servidor. Dados pessoais ficam em memória; só vão para a conta
// do cliente se ele entrou e deixou marcado "Salvar na minha conta".
(() => {
  "use strict";
  const S = window.SWC;
  const $ = s => document.querySelector(s);
  const val = id => ($(id)?.value || "").trim();
  const digits = s => String(s || "").replace(/\D/g, "");
  const UF = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));

  let products = [];
  let cart = [];
  let quote = null;         // { options, expiresAt }
  let service = null;       // opção escolhida
  let quotedFor = "";       // CEP + sacola usados na cotação
  let current = 1;
  let attempt = { key: null, fp: null };
  let testEnabled = false;  // algum modo de pagamento ligado (produção ou teste)
  let endpoint = "/api/checkout";
  let cardKey = null;       // chave pública do Mercado Pago (cartão); null = só Pix
  let payMethod = "pix";
  let brick = null, brickAmount = null;
  let busy = false;
  let conta = null;
  let cupom = null;         // { code, label, piecesDiscountCents, freeShipping } — prévia; o servidor recalcula no pedido         // conta do cliente (se entrou), para preencher e salvar dados

  const ERR = {
    coupon_invalid: "Cupom inválido ou encerrado.",
    coupon_used: "Este cupom já foi usado com este e-mail, CPF ou conta.",
    checkout_disabled: "O pagamento ainda não está disponível.",
    consent_required: "Marque a autorização para continuar.",
    invalid_card: "Confira os dados do cartão.",
    invalid_name: "Informe nome e sobrenome.", invalid_email: "Confira o e-mail.",
    invalid_phone: "Confira o telefone com DDD.", invalid_cpf: "Confira o CPF.",
    invalid_cep: "Confira o CEP.", invalid_address: "Confira o endereço.",
    invalid_shipping_service: "Escolha uma opção de frete.",
    shipping_option_changed: "O frete mudou. Calcule de novo e escolha uma opção.",
    variant_unavailable: "Uma peça ficou indisponível. Revise a sacola.",
    test_item_alone: "O produto de teste precisa ser comprado sozinho. Tire as outras peças da sacola.",
    quote_pending: "A cotação ainda está em andamento. Tente de novo.",
    too_many_requests: "Muitas tentativas. Aguarde um minuto.",
    order_already_processed: "Este pedido já foi processado."
  };

  const lines = () => cart.map(i => ({ ...i, ...(S.findBySku(products, i.sku) || {}) })).filter(l => l.product);
  const subtotal = () => lines().reduce((s, l) => s + l.product.priceCents * l.quantity, 0);
  const cartFp = () => JSON.stringify(cart);

  // ---------- Sacola ----------
  function renderItems() {
    const list = $("#c-items");
    const ls = lines();
    if (!ls.length) {
      list.replaceChildren(S.el("li", "c-empty"));
      list.firstChild.append(S.el("p", "", "Sua sacola está vazia."), Object.assign(S.el("a", "g-link", "Ver as coleções →"), { href: "/#colecao" }));
    } else {
      list.replaceChildren(...ls.map(l => {
        const li = S.el("li", "c-item");
        const fig = S.el("a", "c-item-img"); fig.href = "/camiseta-oversized-" + encodeURIComponent(l.product.id) + "?cor=" + encodeURIComponent(l.variant.color || "");
        const src = S.photo(l.product, l.variant.color, "back");
        if (src) { const img = S.el("img"); img.src = src; img.alt = ""; img.onerror = () => img.remove(); fig.append(img); }
        const meta = S.el("div", "c-item-meta");
        meta.append(S.el("strong", "", l.product.name), S.el("span", "", [l.variant.color, l.variant.size].filter(Boolean).join(" · ")), S.el("span", "c-item-price", S.money(l.product.priceCents)));
        const qty = S.el("div", "p-qty");
        const minus = S.el("button", "", "−"), plus = S.el("button", "", "+"), n = S.el("span", "", String(l.quantity));
        minus.type = plus.type = "button"; minus.setAttribute("aria-label", "Diminuir"); plus.setAttribute("aria-label", "Aumentar");
        minus.onclick = () => changeQty(l.sku, -1); plus.onclick = () => changeQty(l.sku, +1);
        qty.append(minus, n, plus);
        const rm = S.el("button", "c-remove", "Remover"); rm.type = "button"; rm.onclick = () => changeQty(l.sku, -99);
        li.append(fig, meta, qty, rm);
        return li;
      }));
    }
    $('[data-next="2"]').disabled = !ls.length;
    renderSummary();
  }
  function changeQty(sku, delta) {
    const total = cart.reduce((s, i) => s + i.quantity, 0);
    if (delta > 0 && total >= 20) return;
    cart = cart.map(i => i.sku === sku ? { ...i, quantity: Math.min(10, i.quantity + delta) } : i).filter(i => i.quantity > 0);
    S.writeCart(cart);
    invalidateQuote();
    renderItems();
    if (cupom) aplicarCupom(cupom.code, true);
  }

  // ---------- Cupom ----------
  function descontoCents() {
    if (!cupom) return 0;
    return Math.min(cupom.piecesDiscountCents, Math.max(0, subtotal() - 100)) + (cupom.freeShipping && service ? service.priceCents : 0);
  }
  function mostrarCupom() {
    const on = !!cupom;
    $("#c-coupon-on").hidden = !on; $("#f-coupon").closest(".c-coupon-row").hidden = on;
    if (on) $("#c-coupon-txt").textContent = cupom.code + " · " + cupom.label;
    renderSummary();
  }
  async function aplicarCupom(codigo, silencioso) {
    const msg = $("#c-coupon-msg"); if (!silencioso) msg.textContent = "";
    const code = String(codigo || "").trim().toUpperCase();
    if (!code) return;
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) { if (!silencioso) msg.textContent = ERR.coupon_invalid; return; }
    const btn = $("#c-coupon-btn"); btn.disabled = true;
    try {
      const r = await fetch("/api/cupom", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
        body: JSON.stringify({ code, items: cart, email: val("#f-email"), cpf: digits(val("#f-cpf")) }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.code) {
        cupom = d; try { localStorage.setItem("swc_cupom", d.code); } catch (_) {}
        msg.textContent = silencioso ? "" : "Cupom aplicado.";
      } else {
        const tinha = !!cupom; cupom = null;
        if (d.error === "coupon_invalid" || d.error === "coupon_used") { try { localStorage.removeItem("swc_cupom"); } catch (_) {} }
        if (!silencioso || tinha) msg.textContent = ERR[d.error] || "Não foi possível conferir o cupom agora.";
      }
    } catch (_) { if (!silencioso) msg.textContent = "Sem conexão para conferir o cupom."; }
    finally { btn.disabled = false; mostrarCupom(); attempt = { key: null, fp: null }; remontarCartao(); }
  }
  $("#c-coupon").addEventListener("submit", e => { e.preventDefault(); aplicarCupom($("#f-coupon").value); });
  $("#f-coupon").addEventListener("input", e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""); });
  $("#c-coupon-x").addEventListener("click", () => { cupom = null; try { localStorage.removeItem("swc_cupom"); } catch (_) {} $("#c-coupon-msg").textContent = ""; $("#f-coupon").value = ""; attempt = { key: null, fp: null }; mostrarCupom(); remontarCartao(); });
  // o formulário do cartão leva o valor: se o total mudou com o cupom, monta de novo
  function remontarCartao() { if (payMethod === "card" && brick && brickAmount !== totalCents()) montarCartao(); }

  // ---------- Resumo ----------
  function renderSummary() {
    const ls = lines();
    $("#c-mini").replaceChildren(...ls.map(l => {
      const li = S.el("li");
      const src = S.photo(l.product, l.variant.color, "back");
      const fig = S.el("span", "c-mini-img");
      if (src) { const img = S.el("img"); img.src = src; img.alt = ""; img.onerror = () => img.remove(); fig.append(img); }
      const q = S.el("b", "c-mini-q", String(l.quantity));
      fig.append(q);
      const t = S.el("span", "c-mini-t"); t.append(S.el("strong", "", l.product.name), S.el("small", "", [l.variant.color, l.variant.size].filter(Boolean).join(" · ")));
      li.append(fig, t, S.el("span", "c-mini-p", S.money(l.product.priceCents * l.quantity)));
      return li;
    }));
    const sub = subtotal();
    $("#t-sub").textContent = S.money(sub);
    const des = descontoCents();
    $("#t-disc-l").hidden = $("#t-disc").hidden = !des;
    $("#t-disc").textContent = "− " + S.money(des);
    $("#t-ship").textContent = service ? (service.priceCents && !(cupom && cupom.freeShipping) ? S.money(service.priceCents) : "Grátis") : (cupom && cupom.freeShipping ? "Grátis com o cupom" : "a calcular");
    $("#t-total").textContent = S.money(totalCents());
  }

  // ---------- Etapas ----------
  function summaryOf(step) {
    if (step === 1) { const n = cart.reduce((s, i) => s + i.quantity, 0); return n + (n > 1 ? " peças · " : " peça · ") + S.money(subtotal()); }
    if (step === 2) return [service?.name, val("#f-street") + ", " + val("#f-number"), val("#f-city") + "/" + val("#f-state").toUpperCase()].filter(Boolean).join(" · ");
    if (step === 3) return val("#f-name") + " · " + val("#f-email");
    return "";
  }
  function go(step) {
    current = step;
    if (step === 4 && payMethod === "card") setTimeout(montarCartao, 0);
    document.querySelectorAll("#c-progress li").forEach(li => {
      const n = Number(li.dataset.p); li.classList.toggle("is-active", n === step); li.classList.toggle("is-done", n < step);
    });
    document.querySelectorAll(".c-step").forEach(sec => {
      const n = Number(sec.dataset.step);
      sec.classList.toggle("is-open", n === step);
      sec.classList.toggle("is-done", n < step);
      const edit = sec.querySelector(".c-edit");
      if (edit) edit.hidden = !(n < step);
      const sum = sec.querySelector(".c-step-summary");
      if (sum) sum.textContent = n < step ? summaryOf(n) : "";
    });
    const open = document.querySelector('.c-step[data-step="' + step + '"]');
    open?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    open?.querySelector("input,button")?.focus({ preventScroll: true });
  }
  document.querySelectorAll(".c-edit").forEach(b => b.addEventListener("click", () => go(Number(b.closest(".c-step").dataset.step))));
  document.querySelectorAll("[data-next]").forEach(b => b.addEventListener("click", () => {
    const next = Number(b.dataset.next);
    if (next === 3 && !validateShipping()) return;
    if (next === 4 && !validateData()) return;
    if (next === 4) { salvarNaConta(); if (cupom) aplicarCupom(cupom.code, true); }
    go(next);
  }));

  // ---------- Entrega ----------
  function invalidateQuote() {
    quote = null; service = null; quotedFor = "";
    $("#c-options").replaceChildren();
    renderSummary();
  }
  $("#f-cep").addEventListener("input", e => {
    const d = digits(e.target.value).slice(0, 8);
    e.target.value = d.length > 5 ? d.slice(0, 5) + "-" + d.slice(5) : d;
    if (quotedFor && !quotedFor.startsWith(d + "|")) invalidateQuote();
    if (d.length === 8) fillAddress(d);
  });
  async function fillAddress(cep) {
    // Preenche rua, bairro e cidade pelo CEP (ViaCEP). Envia só o CEP.
    try {
      const r = await fetch("https://viacep.com.br/ws/" + cep + "/json/");
      const a = await r.json();
      if (a && !a.erro) {
        if (!val("#f-street")) $("#f-street").value = a.logradouro || "";
        if (!val("#f-district")) $("#f-district").value = a.bairro || "";
        $("#f-city").value = a.localidade || val("#f-city");
        $("#f-state").value = a.uf || val("#f-state");
      }
    } catch (_) { /* preenchimento manual */ }
    $("#c-address").hidden = false;
  }
  $("#c-quote").addEventListener("click", getQuote);
  $("#f-cep").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); getQuote(); } });
  async function getQuote() {
    const cep = digits(val("#f-cep")); const msg = $("#c-ship-msg");
    if (cep.length !== 8) { msg.textContent = "Digite um CEP com 8 números."; return; }
    if (!cart.length) { msg.textContent = "Sua sacola está vazia."; return; }
    const btn = $("#c-quote"); btn.disabled = true; msg.textContent = "Calculando o frete…";
    $("#c-address").hidden = false;
    try {
      for (let i = 0; i < 3; i++) {
        const r = await fetch("/api/shipping-quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cep, items: cart }) });
        const d = await r.json().catch(() => ({}));
        if (r.status === 202) { msg.textContent = "A transportadora está respondendo…"; await new Promise(res => setTimeout(res, 1800)); continue; }
        if (!r.ok || d.status !== "ready") { msg.textContent = ERR[d.error] && /variant_unavailable|test_item_alone/.test(d.error) ? ERR[d.error] : "Não foi possível calcular o frete agora. Tente de novo."; return; }
        quote = d; quotedFor = cep + "|" + cartFp();
        renderOptions(d.options, d.selection);
        msg.textContent = d.options.length ? "" : "Nenhuma opção de entrega para este CEP.";
        return;
      }
      msg.textContent = ERR.quote_pending;
    } catch (_) { msg.textContent = "Falha de conexão. Tente de novo."; }
    finally { btn.disabled = false; }
  }
  function renderOptions(options, selection) {
    const box = $("#c-options");
    box.replaceChildren(...options.map((o, i) => {
      const label = S.el("label", "c-option");
      const input = S.el("input"); input.type = "radio"; input.name = "ship"; input.value = o.service;
      const t = S.el("span", "c-option-t");
      t.append(S.el("strong", "", o.name), S.el("small", "", [o.carrier, o.businessDays ? o.businessDays + " dias úteis" : null].filter(Boolean).join(" · ")));
      label.append(input, t, S.el("b", "", o.priceCents ? S.money(o.priceCents) : "Grátis"));
      input.addEventListener("change", () => { service = o; renderSummary(); });
      if ((selection && o.service === selection) || (!selection && i === 0)) { input.checked = true; service = o; }
      return label;
    }));
    renderSummary();
  }
  function validateShipping() {
    const msg = $("#c-ship-msg");
    if (!service || quotedFor !== digits(val("#f-cep")) + "|" + cartFp()) { msg.textContent = "Calcule o frete e escolha uma opção."; return false; }
    const ok = val("#f-street").length >= 2 && val("#f-number") && val("#f-district").length >= 2 && val("#f-city").length >= 2 && UF.has(val("#f-state").toUpperCase());
    if (!ok) { msg.textContent = "Complete o endereço de entrega."; $("#c-address").hidden = false; return false; }
    msg.textContent = ""; return true;
  }

  // ---------- Dados ----------
  $("#f-cpf").addEventListener("input", e => {
    const d = digits(e.target.value).slice(0, 11);
    e.target.value = d.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  });
  $("#f-phone").addEventListener("input", e => {
    const d = digits(e.target.value).slice(0, 11);
    e.target.value = d.length > 10 ? d.replace(/(\d{2})(\d{5})(\d{0,4})/, "($1) $2-$3") : d.replace(/(\d{2})(\d{0,4})(\d{0,4})/, (m, a, b, c) => a + (b ? ") " + b : "") + (c ? "-" + c : "")).replace(/^(\d{2})\)/, "($1)");
  });
  function validCpf(cpf) {
    if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
    for (const len of [9, 10]) { let s = 0; for (let i = 0; i < len; i++) s += Number(cpf[i]) * (len + 1 - i); if ((s * 10) % 11 % 10 !== Number(cpf[len])) return false; }
    return true;
  }
  function validateData() {
    const msg = $("#c-data-msg");
    if (val("#f-name").split(" ").filter(Boolean).length < 2) return (msg.textContent = ERR.invalid_name, false);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val("#f-email"))) return (msg.textContent = ERR.invalid_email, false);
    if (!/^\d{10,11}$/.test(digits(val("#f-phone")))) return (msg.textContent = ERR.invalid_phone, false);
    if (!validCpf(digits(val("#f-cpf")))) return (msg.textContent = ERR.invalid_cpf, false);
    msg.textContent = ""; return true;
  }

  // ---------- Pagamento ----------
  $("#c-pay").addEventListener("click", async () => {
    if (busy) return;
    const msg = $("#c-pay-msg");
    if (!testEnabled) { msg.textContent = ERR.checkout_disabled; return; }
    if (!validateShipping()) return go(2);
    if (!validateData()) return go(3);
    if (!$("#f-consent").checked) { msg.textContent = ERR.consent_required; return; }
    const fp = JSON.stringify([cart, digits(val("#f-cep")), service.service, cupom ? cupom.code : ""]);
    if (!attempt.key || attempt.fp !== fp) attempt = { key: crypto.randomUUID(), fp };
    busy = true; const btn = $("#c-pay"); btn.disabled = true; btn.textContent = "Gerando Pix…"; msg.textContent = "";
    try {
      const r = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: attempt.key, consent: true,
          customer: { name: val("#f-name"), email: val("#f-email"), phone: val("#f-phone"), cpf: val("#f-cpf") },
          address: { cep: digits(val("#f-cep")), street: val("#f-street"), number: val("#f-number"), complement: val("#f-complement") || null, district: val("#f-district"), city: val("#f-city"), state: val("#f-state").toUpperCase() },
          shippingService: service.service, items: cart, coupon: cupom ? cupom.code : null
        })
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.status === "awaiting_payment") { showPix(d); return; }
      if (r.status === 422 || r.status === 409) attempt = { key: null, fp: null };
      avisoErro(ERR[d.error] || "Não foi possível gerar o Pix agora.", ERR[d.error] ? "" : "Tente de novo em instantes.");
      if (d.error === "shipping_option_changed") { invalidateQuote(); go(2); }
      if (d.error === "coupon_invalid" || d.error === "coupon_used") { cupom = null; mostrarCupom(); $("#c-coupon-msg").textContent = ERR[d.error]; }
    } catch (_) {
      msg.textContent = "Falha de conexão. Tente de novo; o mesmo pedido será reaproveitado.";
    } finally { busy = false; btn.disabled = false; btn.textContent = "Gerar Pix"; }
  });
  function showPix(d) {
    const box = $("#c-result"); box.replaceChildren();
    box.append(S.el("p", "g-kicker", "PEDIDO " + d.orderReference));
    box.append(S.el("h3", "", "Pague com Pix para garantir sua peça."));
    if (d.pix?.qrCodeBase64 && /^[A-Za-z0-9+/=]+$/.test(d.pix.qrCodeBase64)) {
      const img = S.el("img", "c-qr"); img.alt = "QR Code Pix"; img.src = "data:image/png;base64," + d.pix.qrCodeBase64; box.append(img);
    }
    if (d.pix?.qrCode) {
      const code = S.el("textarea", "c-code"); code.readOnly = true; code.value = d.pix.qrCode; code.setAttribute("aria-label", "Pix copia e cola");
      const copy = S.el("button", "p-btn", "Copiar código Pix"); copy.type = "button";
      copy.onclick = async () => { try { await navigator.clipboard.writeText(code.value); copy.textContent = "Código copiado"; } catch (_) { code.select(); } };
      box.append(code, copy);
    }
    if (d.pix?.ticketUrl) { const a = S.el("a", "g-link", "Abrir instruções do Pix →"); a.href = d.pix.ticketUrl; a.target = "_blank"; a.rel = "noopener noreferrer"; box.append(a); }
    const como = S.el("ol", "c-howto");
    ["Abra o app do seu banco e entre na área Pix.", "Escaneie o QR Code ou cole o código copiado.", "Confirme " + S.money(d.totalCents) + ". Esta tela atualiza sozinha."].forEach(t => como.append(S.el("li", "", t)));
    box.append(como);
    if (d.pix?.expiresAt) {
      const fim = new Date(d.pix.expiresAt).getTime(), timer = S.el("p", "c-timer");
      const tic = () => { const r = Math.max(0, fim - Date.now()); timer.textContent = r ? "EXPIRA EM " + String(Math.floor(r / 60000)).padStart(2, "0") + ":" + String(Math.floor(r % 60000 / 1000)).padStart(2, "0") : "PIX EXPIRADO"; if (r && box.isConnected && !box.classList.contains("is-paid")) setTimeout(tic, 1000); };
      if (isFinite(fim)) { tic(); box.append(timer); }
    }
    box.dataset.total = String(d.totalCents); box.dataset.metodo = "pix";
    box.hidden = false;
    $("#c-methods").hidden = true; $("#c-card").hidden = true;
    document.querySelector(".c-consent").hidden = true;
    $("#c-pix-actions").hidden = true;
    S.writeCart([]); // o pedido já foi criado; a sacola recomeça
    document.querySelectorAll(".c-edit").forEach(b => { b.hidden = true; b.disabled = true; });
    const status = S.el("p", "c-status", "Aguardando o pagamento…"); status.setAttribute("role", "status");
    box.append(status);
    box.scrollIntoView({ behavior: "smooth", block: "center" });
    watchPayment(d.orderReference, attempt.key, box, status);
  }

  // Consulta o estado do pedido até o Pix ser confirmado (a confirmação vem do webhook no servidor).
  function watchPayment(reference, key, box, status) {
    let tries = 0;
    const tick = async () => {
      tries += 1;
      try {
        const r = await fetch("/api/order-status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderReference: reference, key }) });
        const d = await r.json().catch(() => ({}));
        if (d.status === "paid") { telaConfirmado(box, reference, box.dataset.total ? Number(box.dataset.total) : totalCents(), box.dataset.metodo || "pix"); return; }
        if (d.status === "cancelled") { status.textContent = "Este Pix expirou ou foi cancelado. Gere um novo pedido para continuar."; return; }
      } catch (_) { /* tenta de novo */ }
      if (tries < 180) setTimeout(tick, document.hidden ? 15000 : 6000);
      else status.textContent = "Ainda não recebemos a confirmação. Se você já pagou, ela pode levar alguns minutos.";
    };
    setTimeout(tick, 6000);
  }

  // ---------- Avisos e confirmação ----------
  function avisoErro(titulo, dica) {
    const m = $("#c-pay-msg"); m.replaceChildren();
    if (!titulo) return;
    const box = S.el("div", "c-alert"); box.setAttribute("role", "alert");
    box.append(S.el("strong", "", titulo)); if (dica) box.append(S.el("span", "", dica));
    m.append(box);
  }
  function telaConfirmado(box, reference, totalCents, metodo) {
    const semEnvio = service?.service === "sem-envio";
    const ico = S.el("span", "c-done-ico");
    ico.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 10 17 19 7"/></svg>';
    const passos = S.el("ol", "c-steps-next");
    const passo = (ok, t, d) => { const li = S.el("li", ok ? "ok" : ""); li.append(S.el("strong", "", t), S.el("span", "", d)); passos.append(li); };
    passo(true, "Pagamento confirmado", (metodo === "card" ? "Cartão" : "Pix") + " · " + S.money(totalCents));
    passo(true, "Confirmação enviada", "Mandamos os detalhes para " + (val("#f-email") || "o seu e-mail") + ".");
    if (!semEnvio) {
      passo(false, "Produção da peça", "Cada peça é feita sob demanda, pra você.");
      passo(false, "Envio", "Quando sair para entrega, você recebe as informações pelo e-mail.");
    }
    const voltar = Object.assign(S.el("a", "p-btn", "Voltar à loja"), { href: "/" });
    const acompanhar = Object.assign(S.el("a", "g-link c-follow", conta ? "Acompanhar na minha conta →" : "Crie sua conta com este e-mail para acompanhar →"), { href: "/conta.html#pedidos" });
    box.replaceChildren(ico, S.el("p", "c-ref", "PEDIDO " + reference), S.el("h3", "", "Pedido confirmado."), passos, voltar, acompanhar);
    box.classList.add("is-paid"); box.hidden = false;
    box.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  // preço ao lado de cada forma de pagamento acompanha o total
  const atualizarPrecos = () => {
    const t = totalCents();
    $("#c-pix-price").textContent = t ? S.money(t) : "";
    $("#c-card-price").textContent = t ? "até 12x" : "";
  };
  new MutationObserver(atualizarPrecos).observe($("#t-total"), { childList: true, characterData: true, subtree: true });

  // ---------- Cartão (Card Payment Brick do Mercado Pago) ----------
  const totalCents = () => subtotal() + (service ? service.priceCents : 0) - descontoCents();
  function carregarSdk() {
    if (window.MercadoPago) return Promise.resolve();
    return new Promise((ok, erro) => {
      const sc = document.createElement("script"); sc.src = "https://sdk.mercadopago.com/js/v2";
      sc.onload = ok; sc.onerror = () => erro(new Error("sdk")); document.head.append(sc);
    });
  }
  async function desmontarCartao() { if (brick) { try { await brick.unmount(); } catch (_) {} brick = null; brickAmount = null; } }
  async function montarCartao() {
    const msg = $("#c-pay-msg");
    if (!cardKey || payMethod !== "card") return;
    if (!validateShipping()) return go(2);
    if (!validateData()) return go(3);
    const total = totalCents();
    if (brick && brickAmount === total) return;
    await desmontarCartao();
    try { await carregarSdk(); } catch (_) { msg.textContent = "Não foi possível carregar o pagamento com cartão. Use o Pix ou tente de novo."; return; }
    const mp = new window.MercadoPago(cardKey, { locale: "pt-BR" });
    brickAmount = total;
    brick = await mp.bricks().create("cardPayment", "cardPaymentBrick_container", {
      initialization: { amount: total / 100, payer: { email: val("#f-email") } },
      customization: {
        paymentMethods: { maxInstallments: 12 },
        visual: { style: { theme: "dark", customVariables: {
          formBackgroundColor: "#0B2416", inputBackgroundColor: "#10351F", baseColor: "#B09732",
          baseColorFirstVariant: "#C7AE4A", baseColorSecondVariant: "#8E7A28", buttonTextColor: "#10351F",
          textPrimaryColor: "#EFE8D6", textSecondaryColor: "#B8B29F", outlinePrimaryColor: "#2B4A36", outlineSecondaryColor: "#B09732",
          borderRadiusSmall: "0px", borderRadiusMedium: "0px", borderRadiusLarge: "0px", borderRadiusFull: "0px"
        } } }
      },
      callbacks: {
        onReady: () => {},
        onError: (e) => { console.error("brick", e?.type || e); },
        onSubmit: (formData, additionalData) => pagarComCartao(formData, additionalData)
      }
    });
  }
  async function pagarComCartao(formData, additionalData) {
    const msg = $("#c-pay-msg");
    if (!$("#f-consent").checked) { msg.textContent = ERR.consent_required; throw new Error("consent"); }
    if (!validateShipping()) { go(2); throw new Error("shipping"); }
    if (!validateData()) { go(3); throw new Error("data"); }
    const fp = JSON.stringify(["card", cart, digits(val("#f-cep")), service.service]);
    if (!attempt.key || attempt.fp !== fp) attempt = { key: crypto.randomUUID(), fp };
    avisoErro(""); msg.textContent = "Processando o pagamento…";
    let d = {}, r = null;
    try {
      r = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: attempt.key, consent: true, method: "card",
          card: { token: formData.token, paymentMethodId: formData.payment_method_id, paymentTypeId: additionalData?.paymentTypeId || formData.payment_type_id || "credit_card", installments: Number(formData.installments) || 1 },
          customer: { name: val("#f-name"), email: val("#f-email"), phone: val("#f-phone"), cpf: val("#f-cpf") },
          address: { cep: digits(val("#f-cep")), street: val("#f-street"), number: val("#f-number"), complement: val("#f-complement") || null, district: val("#f-district"), city: val("#f-city"), state: val("#f-state").toUpperCase() },
          shippingService: service.service, items: cart, coupon: cupom ? cupom.code : null
        })
      });
      d = await r.json().catch(() => ({}));
    } catch (_) { msg.textContent = "Falha de conexão. Confira seu e-mail antes de tentar de novo."; return; }
    if (r.ok && d.status === "paid") { await desmontarCartao(); return cartaoPago(d); }
    if (r.ok && d.status === "in_process") { await desmontarCartao(); return cartaoEmAnalise(d); }
    // recusado ou erro: o token do cartão já foi usado, então o próximo envio é um pedido novo
    attempt = { key: null, fp: null };
    if (d.reason?.titulo) avisoErro(d.reason.titulo, d.reason.dica);
    else avisoErro(ERR[d.error] || "Não foi possível pagar com o cartão.", "Tente de novo ou pague com Pix.");
    if (d.error === "shipping_option_changed") { invalidateQuote(); go(2); }
    if (d.error === "coupon_invalid" || d.error === "coupon_used") { cupom = null; mostrarCupom(); $("#c-coupon-msg").textContent = ERR[d.error]; }
    await desmontarCartao(); montarCartao();
  }
  function fecharPagamento() {
    $("#c-methods").hidden = true; $("#c-card").hidden = true; $("#c-pix-actions").hidden = true;
    document.querySelector(".c-consent").hidden = true; $("#c-pay-msg").textContent = "";
    S.writeCart([]);
    document.querySelectorAll(".c-edit").forEach(b => { b.hidden = true; b.disabled = true; });
  }
  function cartaoPago(d) {
    fecharPagamento();
    telaConfirmado($("#c-result"), d.orderReference, d.totalCents, "card");
  }
  function cartaoEmAnalise(d) {
    fecharPagamento();
    const box = $("#c-result"); box.replaceChildren(S.el("p", "g-kicker", "PEDIDO " + d.orderReference), S.el("h3", "", "Pagamento em análise."));
    const status = S.el("p", "c-status", "O Mercado Pago está analisando o pagamento. Avisamos por e-mail assim que for aprovado."); status.setAttribute("role", "status");
    box.dataset.total = String(d.totalCents); box.dataset.metodo = "card";
    box.append(status); box.hidden = false;
    watchPayment(d.orderReference, attempt.key, box, status);
  }
  document.querySelectorAll('input[name="pay"]').forEach(r => r.addEventListener("change", () => {
    payMethod = r.value;
    if (conta && $("#f-save").checked) contaPost("perfil", { profile: { preferredPayment: payMethod } });
    const cartao = payMethod === "card";
    $("#c-pix-actions").hidden = cartao; $("#c-card").hidden = !cartao; $("#c-pay-msg").textContent = "";
    if (cartao) montarCartao(); else desmontarCartao();
  }));

  // ---------- Conta do cliente ----------
  function contaPost(action, body) {
    return fetch("/api/conta", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ action, ...body }) }).catch(() => null);
  }
  function salvarNaConta() {
    if (!conta || !$("#f-save").checked) return;
    contaPost("perfil", { profile: { name: val("#f-name"), phone: val("#f-phone"), document: val("#f-cpf") } });
    contaPost("endereco", { address: { postalCode: digits(val("#f-cep")), street: val("#f-street"), number: val("#f-number"), complement: val("#f-complement"), district: val("#f-district"), city: val("#f-city"), state: val("#f-state").toUpperCase() } });
  }
  async function carregarConta() {
    try {
      const r = await fetch("/api/conta", { credentials: "same-origin", cache: "no-store" });
      if (r.status === 401) { $("#c-account-hint").hidden = false; return; }
      if (!r.ok) return;
      conta = await r.json();
    } catch (_) { return; }
    const p = conta.profile || {};
    const por = (id, v, ev) => { const i = $(id); if (i && !i.value && v) { i.value = v; if (ev) i.dispatchEvent(new Event("input")); } };
    por("#f-name", p.name); por("#f-email", p.email); por("#f-phone", p.phone, true); por("#f-cpf", p.document, true);
    const a = (conta.addresses || []).find(x => x.isDefault) || (conta.addresses || [])[0];
    if (a && !val("#f-cep")) {
      $("#f-cep").value = a.postalCode.replace(/(\d{5})(\d{3})/, "$1-$2");
      por("#f-street", a.street); por("#f-number", a.number); por("#f-complement", a.complement); por("#f-district", a.district); por("#f-city", a.city); por("#f-state", a.state);
      $("#c-address").hidden = false;
    }
    $("#c-save").hidden = false;
  }
  function preferirPagamento() {
    const pref = conta?.profile?.preferredPayment;
    if (pref === "card" && cardKey) { const r = document.querySelector('input[name="pay"][value="card"]'); if (r && !r.checked) { r.checked = true; payMethod = "card"; $("#c-pix-actions").hidden = true; $("#c-card").hidden = false; } }
  }

  // ---------- Início ----------
  async function init() {
    cart = S.readCart();
    try { products = (await S.fetchCatalog()).products; } catch (_) { products = []; }
    cart = cart.filter(i => S.findBySku(products, i.sku));
    S.writeCart(cart);
    renderItems();
    go(1);
    const contaPronta = carregarConta();
    try { const salvo = localStorage.getItem("swc_cupom"); if (salvo && cart.length) { $("#f-coupon").value = salvo; aplicarCupom(salvo, true); } } catch (_) {}
    try {
      const r = await fetch("/api/mercadopago-readiness", { cache: "no-store" }).then(x => x.json());
      const live = r?.checkoutEnabled === true, test = !live && r?.testCheckoutEnabled === true;
      testEnabled = live || test;
      endpoint = live ? "/api/checkout" : "/api/checkout-test";
      cardKey = live ? (r?.cardPublicKey || null) : test ? (r?.testCardPublicKey || null) : null;
      $("#c-card-opt").hidden = !cardKey;
      $("#c-test-note").hidden = !test;
    } catch (_) { testEnabled = false; $("#c-test-note").hidden = true; }
    if (!testEnabled) { $("#c-pay").disabled = true; $("#c-pay").textContent = "Pagamento em preparação"; }
    await contaPronta; preferirPagamento();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
