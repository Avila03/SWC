// Diagnóstico simples: navegador, recursos que o site usa e se as páginas e scripts novos chegam e rodam aqui.
(function () {
  var t = document.getElementById("t"), rows = [], erros = [];
  window.addEventListener("error", function (e) { if (e.message) erros.push(e.message + " @ " + (e.filename || "").split("/").pop() + ":" + (e.lineno || "")); });
  function add(k, v, ok) { rows.push([k, String(v), ok]); draw(); }
  function draw() {
    t.innerHTML = "";
    rows.forEach(function (r) { var tr = document.createElement("tr"), a = document.createElement("td"), b = document.createElement("td"); a.textContent = r[0]; b.textContent = r[1]; if (r[2] === true) b.className = "ok"; if (r[2] === false) b.className = "no"; tr.appendChild(a); tr.appendChild(b); t.appendChild(tr); });
  }
  add("JavaScript", "rodando", true);
  add("Navegador", navigator.userAgent);
  add("Tela", innerWidth + "×" + innerHeight + " @" + (window.devicePixelRatio || 1) + "x");
  add("Reduzir movimento", matchMedia("(prefers-reduced-motion: reduce)").matches ? "LIGADO" : "desligado");
  var gl = null; try { gl = document.createElement("canvas").getContext("webgl"); } catch (e) {}
  add("WebGL (água)", gl ? "sim" : "NÃO", !!gl);
  var feats = { "ResizeObserver": "ResizeObserver" in window, "IntersectionObserver": "IntersectionObserver" in window, "replaceChildren": "replaceChildren" in document.body, "requestSubmit": !!HTMLFormElement.prototype.requestSubmit };
  Object.keys(feats).forEach(function (k) { add(k, feats[k] ? "sim" : "NÃO", feats[k]); });
  function check(url, needle, label) {
    return fetch(url, { cache: "no-store" }).then(function (r) { return r.text().then(function (x) { var ok = x.indexOf(needle) >= 0; add(label, (ok ? "versão nova" : "VERSÃO ANTIGA") + " · HTTP " + r.status, ok); }); }).catch(function (e) { add(label, "falhou: " + e.message, false); });
  }
  Promise.all([
    check("/", "vivo.js", "Página inicial (servidor)"),
    check("/camiseta-oversized-all-in", "peca-vivo.js", "Página da peça (servidor)"),
    check("/site.js?v=20261211a", "contaLink", "site.js (link Conta)")
  ]).then(function () {
    // carrega os scripts do site nesta página: se algum não roda neste navegador, o erro aparece abaixo
    ["/swc-core.js?v=20261211a", "/vivo.js?v=20261211a", "/peca-vivo.js?v=20261211a", "/produto.js?v=20261211a", "/site.js?v=20261211a"].forEach(function (f) {
      var sc = document.createElement("script"); sc.src = f; sc.async = false; sc.onerror = function () { erros.push("não carregou " + f); }; document.body.appendChild(sc);
    });
    setTimeout(function () { add("Erros de script", erros.length ? erros.join(" | ") : "nenhum", !erros.length); add("Hora do teste", new Date().toLocaleString("pt-BR")); }, 3500);
  });
})();
