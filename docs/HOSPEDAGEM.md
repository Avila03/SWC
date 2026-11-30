# Hospedagem na Hostinger (Node.js) — 29/11/2026

O site roda igual ao Vercel através do `server.js` (única dependência: `mysql2`): serve `public/`, aplica os
cabeçalhos do `vercel.json` (CSP, segurança, cache de `assets/`), executa `api/*.js` e usa `404.html`.
`lib/`, `data/`, `docs/` e `api/*.js` nunca são servidos como arquivos.

## Configuração no hPanel
1. Sites → Adicionar site → **Node.js Web App** → **Importar repositório Git** → `Avila03/SWC`, branch `main`.
2. Versão do Node: **22** (mínimo 20.12). Comando de build: nenhum. Comando de início: `npm start`. Arquivo de entrada: `server.js`.
3. Variáveis de ambiente — copiar do Vercel (mesmos nomes e valores; criar direto no painel, nunca pelo chat):
   - `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` (banco MySQL do Hostinger; já configuradas)
   - `MP_TEST_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`
   - `GUBO_ORDERS_API_KEY` (e `GUBO_API_KEY` se existir)
   - `SWC_TEST_CHECKOUT=enabled`
   - `MAIL_API_TOKEN`, `MAIL_MAILBOX_ID`, `SWC_ORDER_NOTIFY_EMAIL` (aviso de pedido pago por contato@swampchill.com.br; já configuradas)
   - **Não** criar `SWC_GUBO_AUTO_SUBMIT`.
4. Domínio: conectar o domínio ao app e ativar o SSL.

## Depois que o domínio estiver no ar
- Mercado Pago → Suas integrações → Webhooks: trocar a URL para `https://<dominio>/api/mercadopago-webhook`
  (evento Order). Se o painel gerar uma nova assinatura secreta, atualizar `MP_WEBHOOK_SECRET`.
- Trocar `https://swampchill.vercel.app` pelas URLs do domínio nas metatags `og:` dos HTML.
- Testar: home, página de peça, frete, Pix de teste e `GET /api/mercadopago-readiness`.
- Só desligar o Vercel depois do Pix de teste aprovado no domínio novo.

## Rodar localmente
`npm start` (porta 3000, ou `PORT`). Variáveis podem ficar num `.env` local, que não é versionado.

## Cache dos arquivos .js e .css

No Hostinger, os arquivos de `public/` saem com `Cache-Control: max-age=604800` (7 dias). Por isso todo `.js` e `.css`
é chamado nos HTML com `?v=AAAAMMDD<letra>`. **Ao mudar qualquer .js ou .css, troque esse `?v=` em todos os HTML**
(ex.: `sed -i -E 's#\?v=[0-9a-z]+#?v=NOVO#g' public/*.html`), senão quem já visitou o site continua com a versão antiga.
