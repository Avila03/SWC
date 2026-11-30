// SWC — estado de preparação das integrações para checkout.
const { isConfigured: databaseConfigured } = require("../lib/db-server");
// Sem transações; não retorna tokens, chaves ou dados da conta.
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  const accessTokenConfigured = Boolean(
    typeof process.env.MP_TEST_ACCESS_TOKEN === "string" &&
    process.env.MP_TEST_ACCESS_TOKEN.trim().length > 20
  );
  const liveTokenConfigured = typeof process.env.MP_ACCESS_TOKEN === "string" && process.env.MP_ACCESS_TOKEN.trim().startsWith("APP_USR-");
  const webhookSecretConfigured = Boolean(
    typeof process.env.MP_WEBHOOK_SECRET === "string" &&
    process.env.MP_WEBHOOK_SECRET.trim().length > 10
  );
  return res.status(200).json({
    provider: "mercado_pago",
    mode: "setup",
    databaseConfigured: databaseConfigured(),
    guboOrdersConfigured: Boolean(process.env.GUBO_ORDERS_API_KEY),
    testAccessTokenConfigured: accessTokenConfigured,
    liveAccessTokenConfigured: liveTokenConfigured,
    webhookSecretConfigured,
    checkoutEnabled: require("./checkout-test").modoLigado("production"),
    // chave PÚBLICA do Mercado Pago (feita para o navegador); só aparece com o checkout real ligado
    cardPublicKey: require("./checkout-test").modoLigado("production") ? require("../lib/mercadopago-server").publicKey("production") : null,
    testCardPublicKey: require("./checkout-test").modoLigado("test") ? require("../lib/mercadopago-server").publicKey("test") : null,
    ordersEnabled: false,
    testCheckoutEnabled: process.env.SWC_TEST_CHECKOUT === "enabled",
    orderEmailConfigured: require("../lib/notify-server").enabled(),
    nextStep: liveTokenConfigured && webhookSecretConfigured ? "live" : !accessTokenConfigured ? "configure_test_credentials" :
      !webhookSecretConfigured ? "configure_webhook_signature" : "implement_checkout"
  });
};