# Contas de cliente

- **Entrar:** `/conta.html`, com e-mail e senha. Senha com no mínimo 8 caracteres, letras e números, guardada só como hash scrypt com sal (`swc_customer_credentials`). 5 senhas erradas travam a conta por 15 min.
- **Criar conta:** e-mail + senha; o e-mail é confirmado uma única vez por um código de 6 dígitos (os pedidos da conta são os desse e-mail, então a confirmação impede que alguém veja pedidos de outra pessoa).
- **Esqueci minha senha:** código no e-mail + senha nova (encerra as outras sessões). Código: vale 10 min, 5 tentativas, até 5 por hora.
- **Trocar senha:** aba Dados, pedindo a senha atual.
- **E-mail:** sai pela Hostinger Mail API, com as mesmas variáveis dos avisos de pedido (`MAIL_API_TOKEN`, `MAIL_MAILBOX_ID`). Sem elas, o login responde "envio de e-mail ainda não está ativo".
- **Sessão:** cookie `swc_sessao` (HttpOnly, SameSite=Lax, Secure em HTTPS), 60 dias. No banco fica só o hash do token (`swc_sessions`).
- **Dados guardados:** `swc_customers` (e-mail, nome, telefone, CPF, forma de pagamento preferida) e `swc_customer_addresses` (até 5). Cartão nunca é guardado.
- **Pedidos da conta:** os pedidos com o mesmo `customer_email` (o código prova a posse do e-mail). A etapa mostrada vem de `swc_orders.status` e de `swc_fulfillments` (status e `tracking_code`/`tracking_url`).
- **Checkout:** com a conta aberta, os campos vêm preenchidos e, com "Salvar na minha conta" marcado, dados e endereço são salvos ao avançar para o pagamento.
- **API:** `api/conta.js` (GET = conta; POST `action`: entrar, codigo, cadastrar, redefinir, senha, sair, perfil, endereco, remover-endereco). Lógica em `lib/conta-server.js`; tabelas em `db/loja.sql` (criadas sozinhas ao iniciar).
- **Teste local sem e-mail:** `SWC_DEV_LOGIN=1` devolve o código na resposta (nunca definir na hospedagem).

# Cupons
- **Cadastro:** SWC Central → Mais → Cupons (`central_cupons`). Tipos: % nas peças, R$ no pedido (abatido das peças) e frete grátis. Peças nunca ficam abaixo de R$ 1,00.
- **No site:** campo "Cupom de desconto" no resumo do checkout, ou link `swampchill.com.br/?cupom=CODIGO` (guarda o código e o checkout aplica sozinho). Prévia em `api/cupom.js`; o desconto de verdade é recalculado em `swc_create_order`.
- **1 uso por cliente:** mesmo e-mail, CPF ou conta. Conta pedido pago ou aguardando pagamento há menos de 1 hora.
- **Registro:** `swc_order_coupons` (pedido, cupom, desconto nas peças e no frete, conta logada). `swc_orders.discount_cents` guarda o desconto total.
- **Relatório:** Central lê `central_cupons_usos` (usos, clientes, se têm conta na loja e comissão do dono). O dono do cupom não tem acesso.
