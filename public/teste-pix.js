// Teste real de pagamento (R$ 1,00). Dados só em memória; o servidor decide o valor.
(() => {
  const $ = s => document.querySelector(s);
  const ERR = { invalid_name: "Digite nome e sobrenome.", invalid_email: "E-mail inválido.", invalid_cpf: "CPF inválido.", too_many_requests: "Muitas tentativas. Espere alguns minutos.", teste_real_desligado: "O teste real está desligado." };
  let key = null;
  const el = (tag, text, style) => { const e = document.createElement(tag); if (text) e.textContent = text; if (style) e.style.cssText = style; return e; };

  fetch("/api/teste-pix-real", { cache: "no-store" }).then(r => r.json()).then(d => {
    (d.enabled ? $("#t-form") : $("#t-off")).hidden = false;
  }).catch(() => { $("#t-off").hidden = false; });

  $("#t-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#t-go"), msg = $("#t-msg");
    key = key || crypto.randomUUID();
    btn.disabled = true; btn.textContent = "Gerando Pix…"; msg.textContent = "";
    try {
      const r = await fetch("/api/teste-pix-real", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey: key, name: $("#t-name").value, email: $("#t-email").value, cpf: $("#t-cpf").value }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.status === "awaiting_payment") return mostrar(d);
      if (r.status === 422) key = null;
      msg.textContent = ERR[d.error] || "Não foi possível gerar o Pix (" + (d.phase || d.error || r.status) + (d.code ? " · " + d.code : "") + ").";
    } catch (_) { msg.textContent = "Falha de conexão. Tente de novo."; }
    finally { btn.disabled = false; btn.textContent = "Gerar Pix de R$ 1,00"; }
  });

  function mostrar(d) {
    $("#t-form").hidden = true;
    const box = $("#t-result"); box.hidden = false; box.replaceChildren();
    box.append(el("p", "PEDIDO " + d.orderReference, "letter-spacing:.2em;font-size:11px;color:#B09732;margin:0"));
    if (d.pix?.qrCodeBase64 && /^[A-Za-z0-9+/=]+$/.test(d.pix.qrCodeBase64)) {
      const img = el("img", null, "width:220px;height:220px;background:#fff;padding:8px"); img.alt = "QR Code Pix"; img.src = "data:image/png;base64," + d.pix.qrCodeBase64; box.append(img);
    }
    if (d.pix?.qrCode) {
      const code = el("textarea", null, "width:100%;min-height:90px;background:transparent;color:inherit;border:1px solid #2b4a36;padding:10px"); code.readOnly = true; code.value = d.pix.qrCode;
      const copy = el("button", "Copiar código Pix"); copy.type = "button"; copy.className = "p-btn";
      copy.onclick = async () => { try { await navigator.clipboard.writeText(code.value); copy.textContent = "Código copiado"; } catch (_) { code.select(); } };
      box.append(code, copy);
    }
    const st = el("p", "Aguardando o pagamento… (a confirmação vem do Mercado Pago)", "margin:0"); st.setAttribute("role", "status"); box.append(st);
    let n = 0;
    const tick = async () => {
      n++;
      try {
        const r = await fetch("/api/order-status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderReference: d.orderReference, key }) });
        const s = await r.json().catch(() => ({}));
        if (s.status === "paid") { st.textContent = "✅ Pagamento confirmado pelo webhook e gravado no banco."; return; }
        if (s.status === "cancelled") { st.textContent = "Este Pix expirou ou foi cancelado."; return; }
      } catch (_) {}
      if (n < 200) setTimeout(tick, 5000);
    };
    setTimeout(tick, 5000);
  }
})();
