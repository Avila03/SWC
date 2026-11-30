# Estrutura do site (16/11/2026)

- `public/` — tudo que o navegador recebe: `index.html` (vitrine), `produto.html?p=<id>` (peça), `checkout.html`, `404.html`, CSS, JS e `assets/`.
- `api/` — funções do servidor (catálogo, frete, checkout de teste, estado do pedido, webhook, readiness).
- `lib/`, `data/`, `docs/` — só no servidor/repositório; não são mais servidos como arquivos do site.
- `vercel.json` — cabeçalhos de segurança (CSP, nosniff, frame, referrer) e cache de `assets/`.
- `server.js` — servidor Node para a Hostinger; reproduz o Vercel lendo os cabeçalhos do `vercel.json`. Ver `docs/HOSPEDAGEM.md`.

Scripts do navegador: `swc-core.js` (sacola, catálogo, menu), `home.js`, `produto.js`, `checkout.js`, `gallery.js` (animações).
`POST /api/order-status` devolve só o estado do pedido e exige número do pedido + chave do checkout.

Se um novo script inline for adicionado a uma página, atualizar o hash em `Content-Security-Policy` no `vercel.json`.

## Catálogo próprio (25/11/2026)
- `data/catalog.json` é a fonte única: coleções, peças, cores (dos mockups), tamanhos (`defaultSizes`: P, M, G), preço e fotos.
- SKU da SWC: `SWC-<ID>-<COR>-<TAM>` (ex.: `SWC-ANJO-OFFW-M`). `guboProductCode` fica só como referência de produção.
- Produção na Gubo é feita **manualmente** a partir do e-mail/pedido. O envio automático (`SWC_GUBO_AUTO_SUBMIT`) não deve ser ligado: os SKUs da SWC não existem na Gubo.
- Frete: cotado na Gubo com `shipping.proxySku` (uma variante real de Camiseta Oversized) multiplicado pela quantidade. Se esse produto sair da Gubo, trocar o SKU no catálogo.
- Nova peça: adicionar fotos em `public/assets/pecas/<id>/<cor>-costas.webp` e `<cor>-frente.webp` e uma entrada em `products`.

## Conteúdo do site (01/12/2026)
- `public/site.json`: contatos (WhatsApp, Instagram, e-mail), responsável/CNPJ, data do próximo drop (ISO, ex. `2027-01-15T20:00:00-03:00`), fotos do lookbook (`[{ "src": "/assets/lookbook/1.webp", "alt": "...", "legenda": "..." }]`) e posts do Instagram (`[{ "src": "...", "link": "..." }]`). Campo `null` ou lista vazia = o site mostra "em breve".
- `data/catalog.json` → `models["Camiseta Oversized"]`: ficha técnica, guia de medidas (P/M/G) e cuidados, tirados da ficha oficial da Gubo. `story` em cada produto = texto de "A história" (parágrafos separados por linha em branco).
- Páginas institucionais (sobre, faq, trocas, privacidade, contato) são geradas por `tools/paginas.py` a partir do `404.html`.
