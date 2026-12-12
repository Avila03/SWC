// SWC — conteúdo controlado por /site.json: contatos, rodapé, contagem regressiva, lookbook e Instagram.
(function () {
  "use strict";
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const emblem = () => { const i = el("img"); i.src = "/assets/swc-emblema-160.webp"; i.alt = ""; i.loading = "lazy"; i.setAttribute("aria-hidden", "true"); return i; };
  const safeUrl = u => typeof u === "string" && /^(https:\/\/|\/)/.test(u) ? u : null;

  const ICONS = {
    whatsapp: '<path d="M4 20l1.3-4A8 8 0 1 1 8 18.7L4 20Z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2-1.5 1Z"/>',
    instagram: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r=".6"/>',
    email: '<rect x="3" y="5.5" width="18" height="13" rx="1"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/>'
  };
  const svg = name => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.innerHTML = ICONS[name]; return s; };

  function channels(c) {
    const out = [];
    const wa = c.whatsapp && String(c.whatsapp).replace(/\D/g, "");
    out.push({ key: "whatsapp", title: "WhatsApp", text: wa ? "Atendimento direto, com resposta rápida." : "Em breve.", href: wa ? "https://wa.me/" + (wa.length <= 11 ? "55" + wa : wa) : null, cta: "Chamar" });
    const ig = c.instagram && String(c.instagram).replace(/^@/, "").replace(/[^\w.]/g, "");
    out.push({ key: "instagram", title: "Instagram", text: ig ? "@" + ig : "Nosso perfil chega em breve.", href: ig ? "https://instagram.com/" + ig : null, cta: "Seguir" });
    const em = c.email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email) ? c.email : null;
    out.push({ key: "email", title: "E-mail", text: em || "Em breve.", href: em ? "mailto:" + em : null, cta: "Escrever" });
    return out;
  }

  function renderContacts(site) {
    const list = $("[data-contact-list]");
    if (!list) return;
    list.replaceChildren(...channels(site.contato || {}).map(ch => {
      const li = el("li");
      const card = el(ch.href ? "a" : "div", "contact-card" + (ch.href ? "" : " is-soon"));
      if (ch.href) { card.href = ch.href; if (ch.key !== "email") { card.target = "_blank"; card.rel = "noopener"; } }
      const txt = el("div"); txt.append(el("strong", "", ch.title), el("span", "", ch.text));
      card.append(svg(ch.key), txt, el("em", "", ch.href ? ch.cta : "Em breve"));
      li.append(card); return li;
    }));
  }

  function renderFooter(site) {
    const r = site.responsavel || {};
    $$("[data-legal-doc]").forEach(n => {
      const parts = [r.nome, r.documento].filter(Boolean);
      n.textContent = parts.join(" · "); n.hidden = !parts.length;
    });
    $$("[data-foot-social]").forEach(n => {
      n.replaceChildren(...channels(site.contato || {}).filter(ch => ch.href && ch.key !== "email").map(ch => {
        const a = el("a"); a.href = ch.href; a.target = "_blank"; a.rel = "noopener"; a.textContent = ch.title; return a;
      }));
    });
  }

  function renderCountdown(site) {
    const box = $("[data-countdown]");
    if (!box) return;
    const note = $("[data-countdown-note]");
    const when = site.proximoDrop && site.proximoDrop.data ? new Date(site.proximoDrop.data) : null;
    const cells = ["dias", "horas", "min", "seg"].map(label => { const d = el("div"); const b = el("b", "", "––"); d.append(b, el("span", "", label)); box.append(d); return b; });
    if (!when || isNaN(when)) { if (note) note.textContent = "Data a anunciar. Fique de olho."; return; }
    const pad = n => String(n).padStart(2, "0");
    const tick = () => {
      let s = Math.max(0, Math.floor((when - Date.now()) / 1000));
      const v = [Math.floor(s / 86400), Math.floor(s % 86400 / 3600), Math.floor(s % 3600 / 60), s % 60];
      cells.forEach((c, i) => { c.textContent = pad(v[i]); });
      if (note) note.textContent = s ? "Lançamento em " + when.toLocaleDateString("pt-BR", { day: "2-digit", month: "long" }) + "." : "O drop está no ar.";
      if (!s) clearInterval(timer);
    };
    const timer = setInterval(tick, 1000); tick();
  }

  function renderLookbook(site) {
    const grid = $("[data-lookbook]");
    if (!grid) return;
    const items = (Array.isArray(site.lookbook) ? site.lookbook : []).filter(i => i && safeUrl(i.src)).slice(0, 5);
    // Sem fotos, a seção fica escondida (e o link do menu também); com fotos, aparece sozinha.
    const section = grid.closest("section");
    if (section) section.hidden = !items.length;
    $$("[data-lookbook-link]").forEach(a => { a.hidden = !items.length; });
    if (items.length) {
      grid.replaceChildren(...items.map(i => { const f = el("figure", "g-look-item"); const im = el("img"); im.src = safeUrl(i.src); im.alt = i.alt || "Lookbook Swamp Chill"; im.loading = "lazy"; f.append(im); if (i.legenda) f.append(el("figcaption", "", i.legenda)); return f; }));
    } else {
      grid.replaceChildren(...[0, 1, 2, 3, 4].map(() => { const f = el("figure", "g-look-item is-soon"); f.append(emblem(), el("figcaption", "", "Em breve")); return f; }));
    }
  }

  function renderInstagram(site) {
    const grid = $("[data-insta]");
    if (!grid) return;
    const ig = channels(site.contato || {}).find(c => c.key === "instagram");
    const cta = $("[data-insta-cta]"), handle = $("[data-insta-handle]");
    if (ig.href) { cta.href = ig.href; cta.removeAttribute("aria-disabled"); cta.firstChild.textContent = "Seguir " + ig.text + " "; if (handle) handle.textContent = ig.text; }
    const posts = (Array.isArray(site.instagramPosts) ? site.instagramPosts : []).filter(p => p && safeUrl(p.src)).slice(0, 6);
    grid.replaceChildren(...(posts.length ? posts.map(p => { const a = el("a"); a.href = safeUrl(p.link) || ig.href || "#"; a.target = "_blank"; a.rel = "noopener"; const im = el("img"); im.src = safeUrl(p.src); im.alt = p.alt || "Post da Swamp Chill"; im.loading = "lazy"; a.append(im); return a; })
      : [0, 1, 2, 3, 4, 5].map(() => { const s = el("span"); s.append(emblem()); return s; })));
  }


  // Link "Conta" no topo, ao lado da sacola (em todas as páginas que têm a sacola)
  function contaLink() {
    const bag = $(".g-actions .bag-trigger");
    if (!bag || $(".g-account")) return;
    const a = el("a", "g-account"); a.href = "/conta.html"; a.setAttribute("aria-label", "Minha conta");
    a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.4-3.6 4.2-5.4 7.5-5.4s6.1 1.8 7.5 5.4"/></svg>';
    a.append(el("span", "", "Conta"));
    bag.before(a);
  }
  contaLink();

  // Link de divulgação com cupom (swampchill.com.br/?cupom=CODIGO): guarda o código para o checkout aplicar sozinho
  try {
    const q = new URLSearchParams(location.search).get("cupom");
    if (q && /^[A-Za-z0-9_-]{3,30}$/.test(q)) localStorage.setItem("swc_cupom", q.toUpperCase());
  } catch (_) {}

  function start(site) {
    renderContacts(site); renderFooter(site); renderCountdown(site); renderLookbook(site); renderInstagram(site);
  }
  const go = () => fetch("/site.json", { cache: "no-cache" }).then(r => r.ok ? r.json() : {}).catch(() => ({})).then(start);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
})();
