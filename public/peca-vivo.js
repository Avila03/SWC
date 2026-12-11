// SWC — Página da peça viva.
// A · Suspensão: a peça flutua sobre a água, sobe da água ao trocar de cor e vira (costas/frente) ao toque;
//     o tom da água acompanha a cor escolhida.
// B · Relíquias: nas peças que têm desenho próprio, fragmentos a traço flutuam em volta, com profundidade.
// Só enfeita a galeria que o produto.js monta (.p-stage); sem JS ou com movimento reduzido, a página segue como antes.
(() => {
  "use strict";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const TOM = { "preto": "#0f2b1b", "cinza": "#262c28", "verde musgo": "#253822", "off-white": "#2d332b", "branco": "#2b312b" };
  const GOLD = "#B09732";

  /* ---------- relíquias (estudo): desenhos a traço da SWC, sem símbolo de terceiros ---------- */
  const G = c => `stroke="${c}" stroke-width="1.6" fill="#0b1d13" stroke-linejoin="round" stroke-linecap="round"`;
  const star = (x, y, r, c) => `<path d="M${x} ${y - r}Q${x + r * .16} ${y - r * .16} ${x + r} ${y}Q${x + r * .16} ${y + r * .16} ${x} ${y + r}Q${x - r * .16} ${y + r * .16} ${x - r} ${y}Q${x - r * .16} ${y - r * .16} ${x} ${y - r}Z" ${G(c)}/>`;
  const hatch = (x1, y1, x2, y2, n, dx, dy, c) => { let s = ""; for (let i = 0; i < n; i++) { const t = i / (n - 1 || 1); s += `<path d="M${x1 + (x2 - x1) * t} ${y1 + (y2 - y1) * t}l${dx} ${dy}" stroke="${c}" stroke-width=".8" opacity=".7"/>`; } return s; };
  const R = {
    ficha: c => { let s = `<circle cx="50" cy="50" r="44" ${G(c)}/><circle cx="50" cy="50" r="30" ${G(c)}/>`; for (let i = 0; i < 8; i++) s += `<rect x="45" y="4" width="10" height="12" ${G(c)} transform="rotate(${i * 45} 50 50)"/>`; return s + star(50, 50, 14, c) + hatch(28, 70, 40, 82, 5, 4, -4, c); },
    carta: c => `<rect x="18" y="4" width="64" height="92" rx="6" ${G(c)}/><rect x="25" y="11" width="50" height="78" rx="3" fill="none" stroke="${c}" stroke-width=".9"/>` + star(50, 50, 16, c) + star(31, 22, 5, c) + star(69, 78, 5, c) + hatch(26, 60, 26, 86, 7, 6, 0, c),
    pena: c => { let s = `<path d="M50 98C46 70 40 40 52 4C70 30 66 64 50 98Z" ${G(c)}/><path d="M50 98C52 66 51 36 52 6" stroke="${c}" stroke-width="1.2" fill="none"/>`; for (let i = 0; i < 11; i++) { const y = 20 + i * 6.5; s += `<path d="M51 ${y + 4}Q${58 + i % 3} ${y} ${62 - i * .4} ${y - 5}" stroke="${c}" stroke-width=".8" fill="none"/><path d="M50 ${y + 6}Q44 ${y + 2} ${42 + i * .3} ${y - 2}" stroke="${c}" stroke-width=".8" fill="none" opacity=".7"/>`; } return s; },
    escama: c => { let s = ""; [[20, 30], [50, 30], [35, 58], [65, 58], [50, 84]].forEach(([x, y]) => { s += `<path d="M${x - 16} ${y - 10}Q${x - 16} ${y + 14} ${x} ${y + 16}Q${x + 16} ${y + 14} ${x + 16} ${y - 10}Z" ${G(c)}/><path d="M${x - 9} ${y - 6}Q${x - 8} ${y + 8} ${x} ${y + 10}" stroke="${c}" stroke-width=".8" fill="none" opacity=".7"/>`; }); return s; },
    chama: c => `<path d="M50 98C22 92 18 64 34 44C36 56 42 60 46 58C40 40 48 18 64 4C60 24 76 36 78 58C80 80 68 96 50 98Z" ${G(c)}/><path d="M50 90C38 86 36 72 44 62C46 70 50 72 54 70C52 60 58 50 64 46C64 60 72 70 68 80C66 86 60 90 50 90Z" fill="none" stroke="${c}" stroke-width="1"/>` + hatch(30, 70, 40, 90, 6, 6, -3, c),
    faisca: c => star(50, 50, 46, c) + star(50, 50, 18, c),
    porca: c => `<path d="M50 6L88 28V72L50 94L12 72V28Z" ${G(c)}/><circle cx="50" cy="50" r="18" ${G(c)}/><path d="M50 6L50 32M88 28L66 40M88 72L66 60" stroke="${c}" stroke-width=".8" opacity=".6"/>` + hatch(14, 32, 14, 68, 7, 10, 4, c),
    fumaca: c => `<path d="M10 80C10 50 40 50 40 70C40 84 22 84 24 72C26 60 46 58 54 68C62 80 82 78 86 60C90 40 70 28 58 40" fill="none" stroke="${c}" stroke-width="1.6" stroke-linecap="round"/><path d="M20 90C40 96 60 92 70 84" fill="none" stroke="${c}" stroke-width="1" opacity=".6"/>`
  };
  // [desenho, x%, y%, tamanho (% da largura), profundidade -1 atrás … 1 na frente, rotação]
  const RELIQUIAS = {
    "all-in": [["ficha", 14, 20, 15, -.6, -14], ["carta", 86, 18, 15, -.4, 16], ["ficha", 88, 70, 11, .7, 20], ["carta", 12, 66, 17, .9, -22], ["faisca", 30, 9, 6, -.8, 0], ["faisca", 92, 44, 5, .3, 0]],
    "anjo": [["pena", 13, 22, 17, -.5, -30], ["pena", 87, 20, 15, -.6, 24], ["pena", 10, 68, 20, .9, -50], ["pena", 89, 66, 18, .8, 40], ["faisca", 70, 9, 5, -.8, 0], ["faisca", 28, 88, 4, .4, 0]],
    "drag": [["escama", 14, 22, 14, -.5, -10], ["chama", 86, 22, 15, -.4, 8], ["escama", 88, 68, 12, .8, 24], ["chama", 11, 66, 18, .9, -14], ["faisca", 32, 9, 5, -.8, 0], ["faisca", 92, 46, 4, .3, 0]],
    "pit-stop-33": [["porca", 14, 20, 12, -.5, 10], ["fumaca", 86, 20, 18, -.6, 0], ["porca", 88, 68, 11, .8, -20], ["fumaca", 11, 68, 20, .9, -8], ["faisca", 30, 9, 6, -.7, 0], ["faisca", 92, 44, 4, -.3, 0]]
  };

  function enhance(stage) {
    if (stage.dataset.pv) return; stage.dataset.pv = "1";
    const id = new URLSearchParams(location.search).get("p") || "";
    const main = stage.querySelector(".p-main-img"), reflex = stage.querySelector(".p-reflex");
    const gallery = stage.closest(".p-gallery");
    if (!main) return;
    stage.classList.add("pv-on");
    const sea = document.createElement("canvas"); sea.className = "pv-sea"; sea.setAttribute("aria-hidden", "true");
    const back = document.createElement("div"); back.className = "pv-relics pv-back"; back.setAttribute("aria-hidden", "true");
    const front = document.createElement("div"); front.className = "pv-relics pv-front"; front.setAttribute("aria-hidden", "true");
    const hint = document.createElement("span"); hint.className = "pv-hint"; hint.textContent = "toque na peça para virar";
    stage.prepend(sea, back); stage.append(front, hint);
    const ctx = sea.getContext("2d");
    let W = 0, H = 0, dpr = 1, mx = 0, my = 0, visible = true, rise = 1, riseT = 0, flipT = -1, flipping = false, relics = [];

    function size() { const r = stage.getBoundingClientRect(); W = r.width; H = r.height; dpr = Math.min(devicePixelRatio || 1, 2); sea.width = W * dpr; sea.height = H * dpr; place(); }
    function currentColor() { return (gallery?.parentElement?.querySelector('.p-swatch[aria-checked="true"]')?.getAttribute("aria-label") || "").toLowerCase(); }
    function tint() { stage.style.setProperty("--pv-tom", TOM[currentColor()] || TOM.preto); }

    // relíquias
    const set = RELIQUIAS[id] || [];
    for (const [k, x, y, s, z, r] of set) {
      const el = document.createElement("div"); el.className = "pv-relic";
      el.innerHTML = `<svg viewBox="0 0 100 100">${R[k](GOLD)}</svg>`;
      if (z > .6) el.style.filter = `blur(${((z - .6) * 3).toFixed(1)}px)`; else if (z < -.4) el.style.filter = "brightness(.7)";
      (z > 0 ? front : back).append(el);
      relics.push({ el, x, y, s: s * (1 + z * .3), z, r, ph: Math.random() * 6.28 });
    }
    if (set.length) stage.classList.add("pv-has-relics");
    function place() { for (const o of relics) { const px = o.s / 100 * W; o.el.style.width = o.el.style.height = px + "px"; o.px = px; } }

    stage.addEventListener("pointermove", e => { const r = stage.getBoundingClientRect(); mx = (e.clientX - r.left) / r.width - .5; my = (e.clientY - r.top) / r.height - .5; });
    stage.addEventListener("pointerleave", () => { mx = my = 0; });

    // virar: costas ↔ frente usando as miniaturas do próprio produto.js
    function sideBtn() {
      const btns = [...(gallery?.querySelectorAll(".p-thumb") || [])];
      const cur = btns.findIndex(b => b.getAttribute("aria-selected") === "true");
      const next = btns.find((b, i) => i !== cur && /Costas|Frente/.test(b.getAttribute("aria-label") || ""));
      return next;
    }
    main.style.cursor = "pointer";
    main.addEventListener("click", () => {
      const b = sideBtn(); if (!b || flipping) return;
      if (reduce) { flipping = true; b.click(); flipping = false; return; }
      flipping = true; flipT = performance.now();
      setTimeout(() => { b.click(); }, 230);
      setTimeout(() => { flipping = false; flipT = -1; }, 470);
      hint.classList.add("gone");
    });

    // a peça sobe da água quando a imagem muda por troca de cor (no virar, só gira)
    new MutationObserver(() => {
      tint();
      if (flipping || reduce) return;
      rise = 0; riseT = performance.now();
    }).observe(main, { attributes: true, attributeFilter: ["src"] });
    gallery?.parentElement?.addEventListener("click", e => { if (e.target.closest(".p-swatch")) setTimeout(tint, 0); });

    function drawSea(t) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const hz = H * .8;
      const halo = ctx.createRadialGradient(W / 2, H * .45, 0, W / 2, H * .45, W * .7); halo.addColorStop(0, "rgba(176,151,50,.16)"); halo.addColorStop(1, "rgba(176,151,50,0)");
      ctx.fillStyle = halo; ctx.fillRect(0, 0, W, H);
      const g = ctx.createLinearGradient(0, hz - 30, 0, H); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.4)"); ctx.fillStyle = g; ctx.fillRect(0, hz - 30, W, H);
      ctx.lineWidth = 1;
      for (let i = 0; i < 11; i++) {
        const y = hz + i * i * 1.15, amp = .8 + i * .3; ctx.strokeStyle = `rgba(176,151,50,${.1 + i * .022})`; ctx.beginPath();
        for (let x = 0; x <= W; x += 8) { const yy = y + Math.sin(x / (46 + i * 6) + t / 950 * (1 + i * .05) + i) * amp; x ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy); }
        ctx.stroke();
      }
      for (let i = 0; i < 8; i++) { const y = hz + 6 + i * i * 1.3, w = 26 + i * 9, x = W / 2 + Math.sin(t / 1300 + i) * 8 - w / 2; ctx.fillStyle = "rgba(240,214,120,.14)"; ctx.fillRect(x, y, w, 1.1); }
    }

    function frame(t) {
      requestAnimationFrame(frame);
      if (!visible || !W) return;
      if (stage.classList.contains("is-look")) { main.style.transform = ""; main.style.opacity = ""; return; }
      drawSea(reduce ? 0 : t);
      if (rise < 1) rise = Math.min(1, (t - riseT) / 900);
      const e = 1 - Math.pow(1 - rise, 3);
      let sx = 1;
      if (flipT > 0) { const p = Math.min(1, (t - flipT) / 460); sx = Math.abs(Math.cos(p * Math.PI)); sx = Math.max(.02, sx); }
      const bob = reduce ? 0 : Math.sin(t / 1100) * H * .012, tilt = reduce ? 0 : Math.sin(t / 1700) * 1.1;
      main.style.transform = `translate(${mx * -10}px, ${bob + my * -8 + (1 - e) * H * .28}px) rotate(${tilt}deg) scaleX(${sx})`;
      main.style.opacity = String(.15 + .85 * e);
      if (reflex) reflex.style.opacity = String(.12 * e);
      for (const o of relics) {
        const par = (o.z + 1.2) * W * .022, fl = reduce ? 0 : Math.sin(t / 1400 + o.ph) * (W * .01 + o.z * 4);
        const x = o.x / 100 * W - o.px / 2 + mx * -par, y = o.y / 100 * H - o.px / 2 + fl + my * -par;
        o.el.style.transform = `translate(${x}px, ${y}px) rotate(${o.r + (reduce ? 0 : Math.sin(t / 2300 + o.ph) * 7)}deg)`;
        o.el.style.opacity = String((o.z < -.4 ? .55 : .95) * (.3 + .7 * e));
      }
    }
    new ResizeObserver(size).observe(stage);
    if ("IntersectionObserver" in window) new IntersectionObserver(([en]) => { visible = en.isIntersecting; }).observe(stage);
    tint(); size(); requestAnimationFrame(frame);
  }

  const root = document.getElementById("produto");
  if (!root) return;
  const look = () => { const s = root.querySelector(".p-stage"); if (s) enhance(s); };
  new MutationObserver(look).observe(root, { childList: true, subtree: true });
  look();
})();
