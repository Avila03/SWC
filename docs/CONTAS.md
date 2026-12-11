# Contas de cliente

- **Entrar:** `/conta.html`. A pessoa informa o e-mail e recebe um código de 6 dígitos (vale 10 min, 5 tentativas, até 5 códigos por hora). Não existe senha.
- **E-mail:** sai pela Hostinger Mail API, com as mesmas variáveis dos avisos de pedido (`MAIL_API_TOKEN`, `MAIL_MAILBOX_ID`). Sem elas, o login responde "envio de e-mail ainda não está ativo".
- **Sessão:** cookie `swc_sessao` (HttpOnly, SameSite=Lax, Secure em HTTPS), 60 dias. No banco fica só o hash do token (`swc_sessions`).
- **Dados guardados:** `swc_customers` (e-mail, nome, telefone, CPF, forma de pagamento preferida) e `swc_customer_addresses` (até 5). Cartão nunca é guardado.
- **Pedidos da conta:** os pedidos com o mesmo `customer_email` (o código prova a posse do e-mail). A etapa mostrada vem de `swc_orders.status` e de `swc_fulfillments` (status e `tracking_code`/`tracking_url`).
- **Checkout:** com a conta aberta, os campos vêm preenchidos e, com "Salvar na minha conta" marcado, dados e endereço são salvos ao avançar para o pagamento.
- **API:** `api/conta.js` (GET = conta; POST `action`: codigo, entrar, sair, perfil, endereco, remover-endereco). Lógica em `lib/conta-server.js`; tabelas em `db/loja.sql` (criadas sozinhas ao iniciar).
- **Teste local sem e-mail:** `SWC_DEV_LOGIN=1` devolve o código na resposta (nunca definir na hospedagem).
