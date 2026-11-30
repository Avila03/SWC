# Mercado Pago — checkout próprio da SWC

## Situação inicial

Uma captura de tela mostra o Mercado Pago conectado em outra plataforma. Isso **não transfere automaticamente** a autorização de pagamento para a SWC hospedada no Vercel.

A SWC tem a Gubo conectada para catálogo, variantes e frete; o checkout SWC e os pagamentos ainda não estão ativos.

## Configuração segura no Vercel

1. Acesse https://www.mercadopago.com.br/developers/panel/app e a aplicação que será utilizada pela SWC. Caso a conexão existente esteja em outra plataforma, mantenha-a e use uma aplicação própria para a SWC.
2. Em **Credenciais**, escolha o ambiente de **Teste** e obtenha o **Access Token** de teste. Não envie o token ao ChatGPT nem coloque-o no GitHub ou no navegador.
3. No projeto Vercel `swampchill`, em **Settings > Environment Variables**, cadastre:
   - `MP_TEST_ACCESS_TOKEN`: *Sensitive*, valor do Access Token de teste do Mercado Pago.
   - `MP_WEBHOOK_SECRET`: *Sensitive*, preencher com a assinatura secreta da integração quando configurarmos o webhook. O webhook só deve ser publicado depois de ter verificação de assinatura.
4. Faça novo deploy e consulte `GET /api/mercadopago-readiness`, que confirma apenas se essas variáveis existem. Esse endpoint **não** autentica nem processa pagamentos.
5. Nunca utilizar credenciais de produção antes de concluir o ciclo de testes, registro persistente de pedidos e bloqueios de duplicidade.

## Fluxo técnico que ainda precisa ser implementado

- Checkout da SWC deve recolher dados de entrega/contato com consentimento e transmitir ao backend seguro. Não armazenar CPF/endereço em `localStorage`.
- Criar um pedido da SWC de forma persistente (banco de dados), com itens, SKUs, endereço, preço calculado no servidor, cotação de frete e identificador imutável. Nunca confiar em preços do navegador.
- Criar cobrança Mercado Pago no ambiente de teste com chave idempotente, gerar Pix/QR Code e informar corretamente a situação inicial de pagamento.
- Receber notificações Mercado Pago por HTTPS, validar assinatura com `MP_WEBHOOK_SECRET` e consultar o pagamento diretamente na API. **Nunca usar somente o retorno do navegador como prova de pagamento.**
- Após pagamento confirmado, gravar a transição de status no banco, garantir exatamente um envio lógico para a Gubo com referência estável e `Idempotency-Key` e pagar produção conforme política de saldo da Gubo.
- Sincronizar status/rastreamento Gubo com verificação de autenticidade e segurança.
- Testar fluxo completo, cancelar/reembolsar/falhar e somente então liberar produção.

## Checkout Pix de teste (implementado em 12/11/2026, desligado por padrão)

`POST /api/checkout-test`:

1. Valida dados (nome, e-mail, telefone, CPF com dígitos verificadores, endereço, UF e consentimento).
2. Recalcula preços pelo `data/catalog.json` e revalida variantes e frete diretamente na Gubo. Preço e frete do navegador são ignorados.
3. Cria o pedido via `swc_create_order` (transacional e idempotente).
4. Cria a order Pix no Mercado Pago (`/v1/orders`, `processing_mode: automatic`, expiração `PT30M`) com `X-Idempotency-Key: swc-pix-<order_id>` e `MP_TEST_ACCESS_TOKEN`.
5. Registra a cobrança via `swc_record_payment` e devolve QR Code, copia e cola e link.
6. Repetir a mesma chave devolve o mesmo Pix sem nova cobrança.

Ligar: no Vercel, `SWC_TEST_CHECKOUT` = `enabled` (Production) e novo deploy. Desligar: remover a variável. O formulário (`checkout-test.js`) só aparece quando `/api/mercadopago-readiness` informa `testCheckoutEnabled: true`.

O pedido fica em `awaiting_payment` até o webhook assinado confirmar o pagamento. Nenhum pedido é enviado à Gubo nesta etapa.

**Estado do site nesta etapa:** catálogo e cotação da Gubo em teste disponíveis; botão de pagamento desabilitado por segurança.

Documentação:
- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/resources/credentials
- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/websites/pix
- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/optional-notifications

## Webhook do Mercado Pago (implementado em 13/11/2026)

Endpoint: `POST https://swampchill.vercel.app/api/mercadopago-webhook` (evento **Order**).

1. Valida `x-signature` com HMAC-SHA256 e o manifesto `id:<data.id em minúsculas>;request-id:<x-request-id>;ts:<ts>;`. Assinatura inválida → 401.
2. Não confia no corpo: reconsulta `GET /v1/orders/{id}` e usa só o estado oficial.
3. Ignora (200) notificações que não são de order ou cuja `external_reference` não é um pedido SWC.
4. Aplica via `swc_apply_payment_update` (atômica): confere referência e valor, atualiza pagamento e pedido, grava histórico. A mesma transição de estado nunca é aplicada duas vezes; pagamento aprovado não regride.
5. Pagamento ainda não registrado → 409 para o Mercado Pago reenviar. Erro interno → 500. Sem `MP_WEBHOOK_SECRET` → 503.

Mapeamento: aprovado/`processed`+`accredited` → pedido `paid`; recusado, cancelado, expirado ou falha → `cancelled`; estorno/chargeback → `refunded`; demais → aguardando.

**Para ativar:** no painel do Mercado Pago (Suas integrações → aplicação → Webhooks → modo de teste) cadastrar a URL acima com o evento *Order*, copiar a assinatura secreta e criar `MP_WEBHOOK_SECRET` no Vercel (Production).

## Envio do pedido pago para a Gubo (implementado em 13/11/2026, desligado por padrão)

Quando o webhook confirma que o pedido **acabou de virar `paid`**, `lib/fulfillment-server.js` cria o pedido na Gubo:
`POST /v1/pedidos/por-variante` com `referencia` = número do pedido SWC, `Idempotency-Key: swc-gubo-<id>`, itens por SKU, destinatário e o serviço de frete escolhido (`se_indisponivel: pendencia`).

- Liga com `SWC_GUBO_AUTO_SUBMIT=enabled` e só funciona com chave `gubo_test_`.
- Registra em `swc_fulfillments` (um por pedido) e no histórico (`gubo_submitted` / `gubo_submit_failed`). Pedido vai para `production_pending`.
- **Não paga a produção** (`POST /pedidos/{id}/pagar`): isso usa o saldo da conta Gubo e depende de decisão operacional.
- Falha no envio não desfaz o pagamento; fica no histórico para novo envio.

## Aviso por e-mail de pedido pago (23/11/2026, desligado até configurar)

Quando o webhook confirma que um pedido acabou de virar `paid`, `lib/notify-server.js` envia um e-mail para a SWC via Resend com número do pedido, peças (cor, tamanho, SKU), frete, total, endereço e contato. Idempotente (`Idempotency-Key: swc-paid-<id>`); registra `owner_notified` no histórico. Falha no e-mail não afeta o pagamento.

Variáveis no Vercel (Production): `RESEND_API_KEY` (começa com `re_`), `SWC_ORDER_NOTIFY_EMAIL` (destino; aceita vários separados por vírgula). Opcional: `SWC_ORDER_NOTIFY_FROM` depois de verificar um domínio na Resend.

## Checkout real (produção) — 30/11/2026

`POST /api/checkout` usa o mesmo código do teste (`api/checkout-test.js`) no modo produção: Pix real do Mercado Pago,
frete cotado na Gubo com a chave de produção e pedido gravado como `environment = production`.

Liga só quando estas variáveis existem no hPanel (Node.js do swampchill.com.br):
- `SWC_CHECKOUT=enabled`
- `MP_ACCESS_TOKEN` — credencial de **produção** do Mercado Pago (`APP_USR-...`)
- `MP_WEBHOOK_SECRET` — assinatura secreta do webhook (modo produtivo)
- `GUBO_ORDERS_API_KEY` — chave de **produção** da Gubo (usada só para o frete)

O checkout da loja escolhe sozinho: produção se `checkoutEnabled`, senão teste se `testCheckoutEnabled`.
O webhook consulta a order com a credencial do mesmo ambiente do pagamento.

**Produção na Gubo é manual**: o pedido pago gera e-mail para contato@swampchill.com.br e aviso no SWC Central.
Não criar `SWC_GUBO_AUTO_SUBMIT`. Desligar as vendas: remover `SWC_CHECKOUT`.

## Cartão de crédito e débito (30/11/2026)

O checkout tem a opção **Cartão** ao lado do Pix. O formulário é o **Card Payment Brick** do Mercado Pago (o número do
cartão vai direto para o Mercado Pago e o site só recebe um token de uso único). O servidor cria a order com
`payment_method.type = credit_card | debit_card`, em até 12x (os juros seguem a configuração da conta do Mercado Pago).

- Aparece só quando existe a chave **pública** do Mercado Pago: `MP_PUBLIC_KEY` (produção, `APP_USR-...`) ou
  `MP_TEST_PUBLIC_KEY` (teste). É a "Public Key" das credenciais, não o Access Token.
- Aprovado na hora → pedido pago, e-mails e aviso no SWC Central como no Pix. Em análise → a tela acompanha.
- Recusado → mensagem amigável pelo motivo; nova tentativa cria um pedido novo (o token do cartão vale uma vez).
- Ainda não trata desafio 3DS: se o Mercado Pago pedir, o pagamento fica pendente e expira.
