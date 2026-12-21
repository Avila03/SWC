// SWC — Site vivo (página inicial): a abertura vira água e, da água, nascem raízes em gravura que descem até a vitrine.
// - Água: WebGL próprio, emblema nítido sob a superfície, ondas ao passar o cursor ou tocar; para quando sai da tela.
// - Raízes: rede a bico de pena que cresce ao descer a página e recolhe ao subir; a peça escolhida (cursor no computador, a mais central no celular)
//   recebe uma raiz que prende a moldura, com um fio dourado.
// - Quem pede menos movimento recebe tudo parado; sem WebGL, a abertura fica como antes.
(() => {
  "use strict";
  const hero = document.querySelector(".g-hero"), col = document.querySelector("#colecao");
  if (!hero || !col) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(hover:hover) and (pointer:fine)").matches;
  const rnd = (i, k = 1) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
  document.documentElement.classList.add("vivo");

  /* ======================= ÁGUA ======================= */
  const water = (() => {
    const cv = document.createElement("canvas"); cv.className = "vivo-water"; cv.setAttribute("aria-hidden", "true");
    const gl = cv.getContext("webgl", { antialias: false, premultipliedAlpha: false });
    if (!gl) return null;
    hero.prepend(cv); hero.classList.add("vivo-on");
    const emblemImg = hero.querySelector(".g-emblem");
    let W, H, dpr, gw, gh, a, b, pack, raf = 0, idle = 0, t0 = performance.now(), bgTex, nmTex, uT, uRes, uLight, visible = true, emblem = null;
    const bgc = document.createElement("canvas"), bctx = bgc.getContext("2d");
    function emblemBox(){ const r = emblemImg.getBoundingClientRect(), h = hero.getBoundingClientRect(); return { x: r.left - h.left, y: r.top - h.top, w: r.width, h: r.height }; }
    function paintBg(){
      const w = bgc.width = Math.round(W * dpr), h = bgc.height = Math.round(H * dpr), wide = W > 760, e = emblemBox();
      const g = bctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "#0d2c1a"); g.addColorStop(.5, "#123b23"); g.addColorStop(1, "#0a2214");
      bctx.fillStyle = g; bctx.fillRect(0, 0, w, h);
      const cx = (e.x + e.w / 2) * dpr, cy = (e.y + e.h / 2) * dpr;
      const halo = bctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * .45); halo.addColorStop(0, "rgba(176,151,50,.15)"); halo.addColorStop(1, "rgba(176,151,50,0)");
      bctx.fillStyle = halo; bctx.fillRect(0, 0, w, h);
      const mx = wide ? w * .64 : w * .84, mg = bctx.createLinearGradient(mx - 40 * dpr, 0, mx + 40 * dpr, 0);
      mg.addColorStop(0, "rgba(240,214,120,0)"); mg.addColorStop(.5, "rgba(240,214,120,.09)"); mg.addColorStop(1, "rgba(240,214,120,0)");
      bctx.fillStyle = mg; bctx.fillRect(mx - 40 * dpr, 0, 80 * dpr, h);
      for (let i = 0; i < 26; i++) { const y = h * (.06 + i * .036), ww = (18 + (i * 37 % 60)) * dpr; bctx.fillStyle = `rgba(240,214,120,${.08 + (i % 4) * .04})`; bctx.fillRect(mx - ww / 2, y, ww, 1.4 * dpr); }
      bctx.strokeStyle = "rgba(119,117,60,.28)"; bctx.lineWidth = dpr;
      for (let y = h * .08; y < h; y += h / 16) { bctx.beginPath(); for (let x = 0; x <= w; x += 8 * dpr) { const yy = y + Math.sin(x / (40 * dpr) + y) * 3 * dpr; x ? bctx.lineTo(x, yy) : bctx.moveTo(x, yy); } bctx.stroke(); }
      if (emblem) bctx.drawImage(emblem, e.x * dpr, e.y * dpr, e.w * dpr, e.h * dpr);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, bgTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bgc);
    }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, "attribute vec2 p;varying vec2 uv;void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}"));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `precision mediump float;varying vec2 uv;uniform sampler2D bg,nm;uniform float t;uniform vec2 res,light;
      void main(){vec2 d=(texture2D(nm,uv).rg-.5)*2.;
        vec2 amb=vec2(sin(uv.y*22.+t*.7)*.0014+sin(uv.x*9.-t*.4)*.0009,sin(uv.x*17.+t*.55)*.0011);
        vec3 c=texture2D(bg,uv+d*vec2(.022,.022*res.x/res.y)+amb).rgb;
        vec3 N=normalize(vec3(-d*2.2,1.));
        float spec=pow(max(dot(N,normalize(vec3(light,1.2))),0.),60.)*smoothstep(.02,.25,length(d));
        c*=1.-dot(d,vec2(.35,.25))*.35;
        c+=vec3(.95,.80,.38)*(spec*.8+smoothstep(.05,.6,length(d))*.09);
        gl_FragColor=vec4(c,1.);}`));
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = unit => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
    bgTex = tex(0); nmTex = tex(1);
    gl.uniform1i(gl.getUniformLocation(prog, "bg"), 0); gl.uniform1i(gl.getUniformLocation(prog, "nm"), 1);
    uT = gl.getUniformLocation(prog, "t"); uRes = gl.getUniformLocation(prog, "res"); uLight = gl.getUniformLocation(prog, "light");
    function pushNormals(){
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const i = y * gw + x, k = i * 4;
        const dx = x > 0 && x < gw - 1 ? a[i-1] - a[i+1] : 0, dy = y > 0 && y < gh - 1 ? a[i-gw] - a[i+gw] : 0;
        pack[k] = 128 + Math.max(-127, Math.min(127, dx * 2.4)); pack[k+1] = 128 + Math.max(-127, Math.min(127, dy * 2.4)); pack[k+3] = 255; }
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, nmTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gw, gh, 0, gl.RGBA, gl.UNSIGNED_BYTE, pack);
    }
    function size(){
      const r = hero.getBoundingClientRect(); W = r.width; H = r.height; dpr = Math.min(devicePixelRatio || 1, 2);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); gl.viewport(0, 0, cv.width, cv.height);
      gw = Math.max(64, Math.round(W / 3)); gh = Math.max(64, Math.round(H / 3));
      a = new Float32Array(gw * gh); b = new Float32Array(gw * gh); pack = new Uint8Array(gw * gh * 4);
      pushNormals(); paintBg(); gl.uniform2f(uRes, W, H); gl.uniform2f(uLight, -.35, -.5); draw(performance.now());
    }
    function poke(px, py, r, power){ const gx = Math.round(px / W * gw), gy = Math.round(py / H * gh);
      for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const X = gx + x, Y = gy + y; if (X < 1 || Y < 1 || X >= gw - 1 || Y >= gh - 1) continue;
        const d = Math.hypot(x, y) / r; if (d <= 1) a[Y * gw + X] += power * (Math.cos(d * Math.PI) * .5 + .5); } }
    function step(){ for (let y = 1; y < gh - 1; y++) for (let x = 1; x < gw - 1; x++) { const i = y * gw + x; b[i] = ((a[i-1] + a[i+1] + a[i-gw] + a[i+gw]) * .5 - b[i]) * .984; } const t = a; a = b; b = t; }
    function draw(t){ gl.uniform1f(uT, reduce ? 0 : (t - t0) / 1000); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    function loop(t){ raf = requestAnimationFrame(loop); if (!visible) return;
      if (t - idle > 2400) { idle = t; poke(W * (.1 + Math.random() * .8), H * (.15 + Math.random() * .7), 3, 36); }
      step(); pushNormals(); draw(t); }
    let lastP = 0, lx = null, ly = null;
    hero.addEventListener("pointermove", e => { if (reduce) return; const r = hero.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, now = performance.now();
      if (now - lastP < 14) return; lastP = now; const sp = lx == null ? 0 : Math.min(1, Math.hypot(x - lx, y - ly) / 40); lx = x; ly = y; poke(x, y, 3, 10 + sp * 26); });
    hero.addEventListener("pointerdown", e => { if (reduce) return; const r = hero.getBoundingClientRect(); poke(e.clientX - r.left, e.clientY - r.top, 5, 100); dispatchEvent(new Event("swc:ripple")); });
    new IntersectionObserver(([en]) => { visible = en.isIntersecting; }).observe(hero);
    new ResizeObserver(() => size()).observe(hero);
    const img = new Image(); img.onload = () => { emblem = img; paintBg(); draw(performance.now()); }; img.src = emblemImg.currentSrc || emblemImg.src;
    size(); if (!reduce) raf = requestAnimationFrame(loop);
    return { emblemCenter(){ const e = emblemImg.getBoundingClientRect(); return e.left + e.width / 2; } };
  })();

  /* ======================= RAÍZES EM GRAVURA ======================= */
  const grid = col.querySelector(".g-products"), head = col.querySelector(".g-section-head");
  if (!grid || !head) return;
  col.classList.add("vivo-roots");
  const band = document.createElement("div"); band.className = "vivo-band"; band.setAttribute("aria-hidden", "true");
  head.before(band);
  const cv = document.createElement("canvas"), top = document.createElement("canvas");
  cv.className = "vivo-roots-back"; top.className = "vivo-roots-front"; cv.setAttribute("aria-hidden", "true"); top.setAttribute("aria-hidden", "true");
  col.prepend(cv, top);
  const ctx = cv.getContext("2d"), tctx = top.getContext("2d");
  const INK = "#a58e3d", HATCH = "#7d6c2f", PAPER = "#0c2616";
  let W, H, dpr = 1, raf = 0, trunk = [], net = [], cards = [], shown = 0, target = 0, drawnD = 0, clean = true, recolhe = 0, sel = null, flies = [], pulses = [], P = { x: -999, y: -999 }, narrow = false, ready = false;
  function bez(p0, p1, p2, p3, n){ const o = []; for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; o.push({ x: u*u*u*p0.x + 3*u*u*t*p1.x + 3*u*t*t*p2.x + t*t*t*p3.x, y: u*u*u*p0.y + 3*u*u*t*p1.y + 3*u*t*t*p2.y + t*t*t*p3.y }); } return o; }
  function line(p, q, step = 5){ const n = Math.max(2, Math.round(Math.hypot(q.x - p.x, q.y - p.y) / step)), o = []; for (let k = 0; k <= n; k++) o.push({ x: p.x + (q.x - p.x) * k / n, y: p.y + (q.y - p.y) * k / n }); return o; }
  function measure(pts, d0 = 0){ let s = 0; return pts.map((p, i) => { if (i) s += Math.hypot(p.x - pts[i-1].x, p.y - pts[i-1].y); return { x: p.x, y: p.y, s, d: d0 + s }; }); }
  function organic(pts, seed, amp, d0 = 0){ const m = measure(pts); return measure(m.map((p, i) => { const q = m[Math.min(i + 1, m.length - 1)], r = m[Math.max(i - 1, 0)], dx = q.x - r.x, dy = q.y - r.y, l = Math.hypot(dx, dy) || 1;
      const w = (Math.sin(p.s * .017 + seed) * 2.6 + Math.sin(p.s * .043 + seed * 2.3) * .7) * amp * Math.min(1, p.s / 30); return { x: p.x - dy / l * w, y: p.y + dx / l * w }; }), d0); }
  const len = p => p.length ? p[p.length - 1].s : 0;
  /* uma raiz a bico de pena: miolo da cor do fundo, dois contornos dourados contidos e hachura no lado da sombra */
  function root(g, pts, upto, w0, w1, seed, o = {}){
    const total = len(pts); if (upto <= 0 || pts.length < 2) return;
    const q = []; for (let i = 0; i < pts.length; i++) { if (pts[i].s <= upto) { q.push(pts[i]); continue; } const a = pts[i-1], b = pts[i], f = (upto - a.s) / (b.s - a.s); q.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, s: upto }); break; }
    if (q.length < 2) return;
    let st = 0; if (o.from > 0) { st = q.findIndex(p => p.s >= o.from); if (st < 0) return; st = Math.max(0, st - 1); }
    const wAt = s => { let w = o.width ? o.width(s) : w0 + (w1 - w0) * Math.pow(s / total, .8); for (const k of (o.knots || [])) w *= 1 + .22 * Math.exp(-((s - k) ** 2) / 160); return Math.max(.4, w); };
    const N = q.map((p, i) => { const a = q[Math.max(i - 1, 0)], b = q[Math.min(i + 1, q.length - 1)], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1; let nx = -dy / l, ny = dx / l; if (ny > 0) { nx = -nx; ny = -ny; } return { nx, ny, w: wAt(p.s) / 2 }; });
    const edge = side => { g.beginPath(); for (let i = st; i < q.length; i++) { const p = q[i], n = N[i], x = p.x + side * n.nx * n.w, y = p.y + side * n.ny * n.w; i === st ? g.moveTo(x, y) : g.lineTo(x, y); } };
    g.globalAlpha = o.alpha == null ? 1 : o.alpha; g.lineCap = "round"; g.lineJoin = "round";
    if (w0 < 1.6) { g.strokeStyle = HATCH; g.lineWidth = .7; edge(0); g.stroke(); }
    else {
      g.fillStyle = PAPER; g.beginPath();
      for (let i = st; i < q.length; i++) { const p = q[i], n = N[i]; i === st ? g.moveTo(p.x + n.nx * n.w, p.y + n.ny * n.w) : g.lineTo(p.x + n.nx * n.w, p.y + n.ny * n.w); }
      for (let i = q.length - 1; i >= st; i--) { const p = q[i], n = N[i]; g.lineTo(p.x - n.nx * n.w, p.y - n.ny * n.w); } g.closePath(); g.fill();
      g.strokeStyle = HATCH; g.lineWidth = .6;
      for (let i = Math.max(st, 1); i < q.length - 1; i++) { const n = N[i]; if (n.w < .9 || Math.round(q[i].s / 3.2) === Math.round(q[i-1].s / 3.2)) continue;
        const p = q[i], t = q[i + 1]; g.beginPath(); g.moveTo(p.x - n.nx * n.w * .92, p.y - n.ny * n.w * .92); g.lineTo(p.x - n.nx * n.w * .05 + (t.x - p.x) * 1.8, p.y - n.ny * n.w * .05 + (t.y - p.y) * 1.8); g.stroke(); }
      if (w0 > 5) { g.lineWidth = .5; for (let i = Math.max(st, 2); i < q.length - 2; i++) { const key = Math.round(q[i].s / 22); if (key === Math.round(q[i-1].s / 22) || rnd(key, seed) < .4) continue; const n = N[i], p = q[i], t = q[i + 2];
          g.beginPath(); g.moveTo(p.x + n.nx * n.w * .45, p.y + n.ny * n.w * .45); g.lineTo(t.x + n.nx * n.w * .3, t.y + n.ny * n.w * .3); g.stroke(); } }
      g.strokeStyle = INK; g.lineWidth = w0 > 6 ? 1.1 : .85; edge(1); g.stroke(); edge(-1); g.stroke();
    }
    g.globalAlpha = 1;
    if (o.vein) { g.strokeStyle = `rgba(214,184,76,${o.vein})`; g.lineWidth = 1; edge(1); g.stroke(); }
  }
  function branch(x, y, ang, L, w, depth, d0, seed, maxY, out){
    const pts = [{ x, y }]; let a = ang, px = x, py = y; const steps = Math.max(4, Math.round(L / 6)); maxY -= rnd(seed, 77) * 140;
    for (let k = 0; k < steps; k++) { a += (rnd(seed * 13 + k, 3) - .5) * (!depth && L > 420 ? .08 : .2) + (1.5708 - a) * (depth ? .028 : L > 420 ? .003 : .01); px += Math.cos(a) * 6; py += Math.sin(a) * 6; if (py > maxY) break; pts.push({ x: px, y: py }); }
    if (pts.length < 3) return;
    const m = measure(pts, d0); out.push({ pts: m, w0: w, w1: Math.max(.3, w * .35), seed });
    if (depth >= (narrow ? 3 : 4) || w < .9) return;
    for (let c = 0; c < (depth < 1 ? 3 : 2); c++) { const f = .3 + rnd(seed, c + 5) * .6, idx = Math.min(m.length - 1, Math.floor(f * (m.length - 1))), p = m[idx], nx = m[Math.min(idx + 1, m.length - 1)], dir = (c % 2 ? 1 : -1) * (rnd(seed, c + 7) > .2 ? 1 : -1);
      branch(p.x, p.y, Math.atan2(nx.y - p.y, nx.x - p.x) + dir * (.45 + rnd(seed, c + 9) * .6), L * (.5 + rnd(seed, c + 11) * .25), w * (.48 + rnd(seed, c + 13) * .14), depth + 1, p.d, seed * 7 + c + 1, maxY, out); }
  }
  function visibleCards(){ return [...grid.querySelectorAll(".product-card")].filter(c => !c.hidden && c.offsetParent); }
  function build(){
    const R = col.getBoundingClientRect(); W = R.width; H = R.height; dpr = Math.min(devicePixelRatio || 1, 2); narrow = W < 760;
    for (const c of [cv, top]) { c.width = W * dpr; c.height = H * dpr; }
    const els = visibleCards(); if (!els.length) { ready = false; ctx.clearRect(0, 0, cv.width, cv.height); return; }
    const bandB = band.getBoundingClientRect().bottom - R.top;
    const x0 = water ? water.emblemCenter() - R.left : W * (narrow ? .5 : .3), y0 = 0;
    cards = els.map((el, i) => { const v = el.querySelector(".product-visual") || el, r = v.getBoundingClientRect(), off = Math.max(0, -parseFloat(getComputedStyle(v).outlineOffset) || 0);
      return { el, i, x: r.left - R.left, y: r.top - R.top, w: r.width, h: r.height, inset: off, g: cards[i] && cards[i].el === el ? cards[i].g : 0 }; });
    const rowsY = [...new Set(cards.map(c => Math.round(c.y)))].sort((a, b) => a - b);
    const last = cards.reduce((m, c) => Math.max(m, c.y + c.h), 0) + 40;
    const cols = [...new Set(cards.map(c => Math.round(c.x)))].sort((p, q) => p - q);
    const mid = Math.max(1, Math.floor(cols.length / 2)), lc = cards.find(c => Math.round(c.x) === cols[mid - 1]), rc = cards.find(c => Math.round(c.x) === cols[mid]);
    const gx = lc && rc && lc !== rc ? (lc.x + lc.w + rc.x) / 2 : W - 18, firstY = rowsY[0] - 36;
    const hb = head.getBoundingClientRect(), ht = hb.top - R.top, hbt = hb.bottom - R.top, dx = Math.min(W - 16, hb.right - R.left + 26);
    let pts = bez({ x: x0, y: y0 }, { x: x0, y: bandB * .55 }, { x: dx, y: bandB * .6 }, { x: dx, y: ht }, 60);
    pts = pts.concat(line({ x: dx, y: ht }, { x: dx, y: hbt + 10 }).slice(1));
    pts = pts.concat(bez({ x: dx, y: hbt + 10 }, { x: dx, y: (hbt + firstY) / 2 + 20 }, { x: gx, y: (hbt + firstY) / 2 - 20 }, { x: gx, y: firstY }, 40).slice(1));
    pts = pts.concat(bez({ x: gx, y: firstY }, { x: gx, y: firstY + 200 }, { x: gx, y: last - 200 }, { x: gx, y: last }, 160).slice(1));
    trunk = organic(pts, 1.7, .45); trunk.bandS = (trunk.find(p => p.y >= bandB) || trunk[trunk.length - 1]).s;
    trunk.knots = rowsY.map(y => { const p = trunk.find(p => p.y >= y - 36); return p ? p.s : 0; });
    net = []; const maxY = bandB - 20, prim = narrow ? 6 : W < 1000 ? 8 : 10, trunkBand = Math.max(2, trunk.findIndex(p => p.y > bandB));
    for (let k = 0; k < prim; k++) { const f = .03 + k / prim * .62, i = Math.max(1, Math.floor(f * trunkBand)), p = trunk[i], dir = k % 2 ? 1 : -1, spread = (narrow ? .5 : .3) + rnd(k, 21) * .55, room = dir > 0 ? W - p.x : p.x, flat = k % 3 === 0;
      branch(p.x, p.y, Math.PI / 2 - dir * (1.57 - (flat ? .18 : spread * .9)), room * (narrow ? .6 : (dir > 0 ? .9 : .55)) * (flat ? 1 : .55 + rnd(k, 23) * .45), (narrow ? 6 : 10) * (1 - f * .6), 0, p.s, k + 3, maxY, net); }
    if (!narrow) for (let k = 0; k < 2; k++) { const i = Math.max(1, Math.floor((.12 + k * .2) * trunkBand)), p = trunk[i]; branch(p.x, p.y, .12 + k * .14, (W - p.x) * (.95 - k * .12), 7 - k, 0, p.s, 60 + k, maxY, net); }
    net.forEach(b => b.alpha = 1);
    const deep = []; for (let s = trunk.bandS + 60; s < len(trunk) - 120; s += narrow ? 210 : 150) { const i = trunk.findIndex(p => p.s >= s), p = trunk[i];
      for (const d of [-1, 1]) { const room = d > 0 ? W - p.x : p.x; branch(p.x, p.y, Math.PI / 2 - d * (1.1 + rnd(i, d + 31) * .35), room * (.55 + rnd(i, d + 33) * .4), narrow ? 3.2 : 4.6, 1, p.s, i * 3 + d + 90, last, deep); } }
    deep.forEach(b => b.alpha = .5); net.push(...deep);
    cards.forEach(c => {
      const cy = Math.round(c.y) - 36; let j = 0, best = 1e9; trunk.forEach((p, i) => { const d = Math.abs(p.y - cy); if (d < best) { best = d; j = i; } });
      const a = trunk[j], ins = c.inset || 8, tp = { x: c.x + c.w / 2, y: c.y + ins }, dir = Math.sign(tp.x - a.x) || 1;
      c.from = a.s; c.path = organic(bez(a, { x: a.x + dir * 34, y: a.y + 3 }, { x: tp.x, y: a.y - 4 }, { x: tp.x, y: tp.y - 2 }, 50), c.i * 3.1, .3);
      const Lx = c.x + ins, Rx = c.x + c.w - ins, T = c.y + ins, B = c.y + c.h - ins, r = 12;
      const wrap = sx => { const ex = sx < 0 ? Lx : Rx, back = sx < 0 ? 1 : -1;
        const raw = [].concat(line(tp, { x: ex + back * r, y: T }), line({ x: ex + back * r, y: T }, { x: ex, y: T + r }).slice(1), line({ x: ex, y: T + r }, { x: ex, y: B - r }).slice(1), line({ x: ex, y: B - r }, { x: ex + back * r, y: B }).slice(1), line({ x: ex + back * r, y: B }, { x: ex + back * (r + 14), y: B }).slice(1));
        const e = raw[raw.length - 1]; for (let k = 1; k <= 10; k++) { const t = k / 10 * Math.PI * 1.25; raw.push({ x: e.x + back * Math.sin(t) * 6, y: e.y - (1 - Math.cos(t)) * 6 }); }
        return organic(raw, c.i * 5 + sx, .12); };
      c.wrapL = wrap(-1); c.wrapR = wrap(1);
    });
    if (!flies.length) flies = Array.from({ length: narrow ? 8 : 14 }, () => ({ x: Math.random() * W, y: Math.random() * H * .5, vx: 0, vy: 0, ph: Math.random() * 6.28 }));
    ready = true; target = progress(); if (reduce) shown = target = 1; drawnD = 0;
  }
  function progress(){ const R = col.getBoundingClientRect(), vh = innerHeight; return Math.max(0, Math.min(1, (vh * 1.05 - R.top) / (R.height - vh * .1))); }
  const trunkW = s => { const topW = narrow ? 13 : 20, midW = narrow ? 5 : 7.5, end = narrow ? 2.6 : 3.6, k = trunk.bandS || 300; return s < k ? topW + (midW - topW) * Math.pow(s / k, .7) : midW + (end - midW) * ((s - k) / Math.max(1, len(trunk) - k)); };
  function drawNet(D, from){
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); if (!from) ctx.clearRect(0, 0, W, H);
    for (const b of net) { const d0 = b.pts[0].d; if (D > d0) root(ctx, b.pts, D - d0, b.w0, b.w1, b.seed, { alpha: b.alpha, from: from - d0 }); }
    root(ctx, trunk, D, 20, 4, 17, { from, knots: trunk.knots, width: trunkW });
  }
  function frame(t){
    raf = requestAnimationFrame(frame); if (!ready) return;
    shown += (target - shown) * (reduce ? 1 : .07); if (Math.abs(target - shown) < .0015) shown = target;
    const D = len(trunk) * shown * 1.04;
    if (D > drawnD + .5) { drawNet(D, Math.max(0, drawnD)); drawnD = D; clean = false; }
    else if (D < drawnD - .5) {
      // subindo a página: a raiz recolhe junto (redesenha do zero, no máximo a cada 2 quadros)
      if (!(++recolhe & 1) || shown === target) { drawNet(D, 0); drawnD = D; clean = shown === target; }
    }
    else if (!clean && shown === target) { drawNet(D, 0); clean = true; }
    tctx.setTransform(dpr, 0, 0, dpr, 0, 0); tctx.clearRect(0, 0, W, H);
    for (const c of cards) {
      c.g += ((sel === c.el ? 1 : 0) - c.g) * (reduce ? 1 : .065);
      if (D <= c.from || c.g < .01) continue;
      const pg = Math.min(1, c.g / .5), wg = Math.max(0, (c.g - .4) / .6);
      root(tctx, c.path, len(c.path) * pg, narrow ? 5.5 : 8.5, narrow ? 3 : 4.2, c.i + 40, { vein: .85 * c.g });
      for (const wp of [c.wrapL, c.wrapR]) root(tctx, wp, len(wp) * wg, narrow ? 3.6 : 5.2, 1.1, c.i + 50, { vein: .8 * c.g });
    }
    pulses = pulses.filter(p => t - p.t0 < 2600);
    for (const p of pulses) { const s = (t - p.t0) * .55; if (s > D) continue; const pt = trunk.find(q => q.s >= s); if (!pt) continue; const a = .3 * (1 - (t - p.t0) / 2600);
      const g = tctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, 46); g.addColorStop(0, `rgba(230,215,150,${a})`); g.addColorStop(1, "rgba(230,215,150,0)"); tctx.fillStyle = g; tctx.beginPath(); tctx.arc(pt.x, pt.y, 46, 0, 6.29); tctx.fill(); }
    if (!reduce) for (const f of flies) {
      f.vx += Math.cos(t / 1700 + f.ph) * .02; f.vy += Math.sin(t / 2100 + f.ph * 1.3) * .02;
      const dx = f.x - P.x, dy = f.y - P.y, d2 = dx * dx + dy * dy; if (d2 < 22000) { const d = Math.sqrt(d2) || 1; f.vx += dx / d * .6; f.vy += dy / d * .6; }
      f.vx *= .95; f.vy *= .95; f.x = (f.x + f.vx + W) % W; f.y = (f.y + f.vy + H) % H;
      const al = .18 + .4 * Math.max(0, Math.sin(t / 600 + f.ph * 3)), g = tctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, 7);
      g.addColorStop(0, `rgba(230,210,130,${al})`); g.addColorStop(1, "rgba(176,151,50,0)"); tctx.fillStyle = g; tctx.beginPath(); tctx.arc(f.x, f.y, 7, 0, 6.29); tctx.fill();
    }
  }
  function choose(el, dim){ sel = el; grid.classList.toggle("vivo-has-sel", !!el && dim); grid.querySelectorAll(".product-card").forEach(c => c.classList.toggle("vivo-lit", c === el)); }
  if (fine) {
    grid.addEventListener("pointerover", e => { const c = e.target.closest(".product-card"); if (c) choose(c, true); });
    grid.addEventListener("pointerleave", () => choose(null, false));
    grid.addEventListener("focusin", e => { const c = e.target.closest(".product-card"); if (c && e.target.matches(":focus-visible")) choose(c, true); });
  }
  /* no celular: a raiz vai até a peça mais central da tela, sem mudar o toque (o toque continua abrindo a peça) */
  let tick = 0;
  function autoPick(){ if (fine || !ready) return; const mid = innerHeight * .5; let best = null, bd = innerHeight * .32;
    for (const c of visibleCards()) { const r = (c.querySelector(".product-visual") || c).getBoundingClientRect(), d = Math.abs(r.top + r.height / 2 - mid); if (d < bd) { bd = d; best = c; } }
    if (best !== sel) choose(best, false); }
  col.addEventListener("pointermove", e => { const R = col.getBoundingClientRect(); P.x = e.clientX - R.left; P.y = e.clientY - R.top; });
  col.addEventListener("pointerleave", () => { P.x = P.y = -999; });
  addEventListener("swc:ripple", () => { if (!reduce) pulses.push({ t0: performance.now() }); });
  addEventListener("scroll", () => { if (ready && !reduce) target = progress(); if (!tick) tick = requestAnimationFrame(() => { tick = 0; autoPick(); }); }, { passive: true });
  let rb = 0; const rebuild = () => { clearTimeout(rb); rb = setTimeout(() => { build(); autoPick(); }, 120); };
  new ResizeObserver(rebuild).observe(col);
  new MutationObserver(rebuild).observe(grid, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
  grid.addEventListener("load", rebuild, true);
  rebuild(); raf = requestAnimationFrame(frame);
})();
