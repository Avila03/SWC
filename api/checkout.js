// SWC — Checkout Pix em PRODUÇÃO (cobrança real). Mesmo código do modo de teste, em api/checkout-test.js.
// Só responde com SWC_CHECKOUT=enabled, chave de produção da Gubo (frete) e MP_ACCESS_TOKEN (APP_USR-).
// O pedido pago NÃO vai sozinho para a Gubo: a SWC recebe o e-mail e o aviso no SWC Central e cria a produção à mão.
"use strict";
module.exports = require("./checkout-test").handlerFor("production");
