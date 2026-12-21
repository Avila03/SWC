"""Gera as páginas institucionais (sobre, faq, trocas, privacidade, contato) a partir do modelo do 404.html.
Rodar: python3 tools/paginas.py  (sobrescreve public/<pagina>.html)"""
import re, pathlib
PUB = pathlib.Path(__file__).resolve().parent.parent / "public"
base = (PUB / "404.html").read_text()
ATUAL = "1º de dezembro de 2026"

def page(slug, title, desc, body, index=True):
    s = base
    s = re.sub(r"<title>.*?</title>", f"<title>{title} — Swamp Chill</title>", s)
    s = re.sub(r'<meta name="description" content="[^"]*">', f'<meta name="description" content="{desc}">', s)
    s = s.replace('<meta name="robots" content="noindex">\n', "" if index else '<meta name="robots" content="noindex">\n')
    s = re.sub(r'<meta property="og:title" content="[^"]*">', f'<meta property="og:title" content="{title} — Swamp Chill">', s)
    if index:
        s = s.replace("</title>\n", f'</title>\n  <link rel="canonical" href="https://swampchill.com.br/{slug}.html">\n  <meta property="og:url" content="https://swampchill.com.br/{slug}.html">\n', 1)
    s = re.sub(r'  <main id="conteudo" class="p-main p-404">.*?</main>', f'  <main id="conteudo" class="p-main doc">\n{body}\n  </main>', s, flags=re.S)
    (PUB / f"{slug}.html").write_text(s)
    print("ok", slug)

page("sobre", "Sobre", "Swamp Chill: streetwear premium com assinatura de grafite e um universo próprio de pântano. Qualidade raiz. Exclusividade real.", """
    <p class="g-kicker">SOBRE A SWC</p>
    <h1 class="p-title">Qualidade <em>raiz.</em><br>Exclusividade <em>real.</em></h1>
    <p class="g-lead">Streetwear de respeito. Pra quem vive o hype com classe.</p>

    <h2>Do grafite <em>ao tecido.</em></h2>
    <p>A Swamp Chill nasce do traço do grafite: letras angulosas, gesto livre, assinatura dourada sobre verde profundo. Cada peça carrega esse gesto, com acabamento editorial, composição limpa e espaço pra respirar.</p>
    <p>O nome vem do pântano. Água parada que esconde vida, raízes que seguram tudo por baixo, criaturas que só aparecem pra quem olha de perto. É esse o universo que a SWC veste.</p>

    <div class="doc-quote"><p>O pântano não segue <em>tendências.</em> Ele cria suas próprias <em>raízes.</em></p></div>

    <h2>O que a gente <em>defende.</em></h2>
    <div class="doc-grid">
      <div><h3>Raiz</h3><p>Identidade antes de tendência. Cada arte nasce do nosso repertório, não de cópia.</p></div>
      <div><h3>Valor</h3><p>Peça encorpada, estampa pensada como obra. Pra quem sabe o valor.</p></div>
      <div><h3>Classe</h3><p>Streetwear com acabamento: dourado contido, serifa e silêncio no lugar certo.</p></div>
      <div><h3>Sob demanda</h3><p>Nada de estoque parado. Sua peça é produzida depois do pedido, feita pra você.</p></div>
    </div>

    <h2>A <em>assinatura.</em></h2>
    <p>O grafite SWC dentro do aro, a estrela de quatro pontas, o sublinhado curvo e os escorridos. A sigla que você vê no peito é a mesma que abre cada coleção.</p>

    <p class="doc-meta">SWAMP CHILL · EST 2026</p>
    <a class="p-btn" href="/#colecao">Ver as coleções</a>""")

page("faq", "Perguntas frequentes", "Dúvidas sobre tamanhos, pagamento, produção sob demanda, frete, trocas e cuidados com as peças Swamp Chill.", """
    <p class="g-kicker">AJUDA</p>
    <h1 class="p-title">Perguntas <em>frequentes.</em></h1>
    <p class="g-lead">Não achou o que procurava? Fale com a gente pela página de <a href="/contato.html">contato</a>.</p>
    <div class="faq">
      <details open><summary>Como funciona a produção sob demanda?</summary><div><p>Cada peça é produzida depois que o seu pagamento é confirmado. Assim a gente não trabalha com estoque parado, e a sua camiseta sai nova, feita pra você.</p></div></details>
      <details><summary>Qual tamanho devo escolher?</summary><div><p>A modelagem é oversized: ampla, com ombro caído. Em cada peça há o botão <strong>Qual meu tamanho?</strong> com as medidas de altura, tórax e manga. A dica é medir uma camiseta sua, estendida, e comparar. Se gosta do caimento mais justo, vá de um tamanho abaixo do que costuma usar.</p></div></details>
      <details><summary>Quais formas de pagamento vocês aceitam?</summary><div><p>Pix, com confirmação na hora, e cartão de crédito ou débito (Visa, Mastercard, Elo e American Express), com parcelamento em até 12x. O pagamento é processado pelo Mercado Pago.</p></div></details>
      <details><summary>Qual é o prazo de entrega?</summary><div><p>O prazo total, de produção e transporte, aparece junto com o valor do frete no checkout, antes de você pagar. Ele depende do seu CEP e da forma de envio escolhida.</p></div></details>
      <details><summary>Vocês entregam em todo o Brasil?</summary><div><p>Sim. Basta informar o CEP no checkout para ver as opções de frete e o prazo para o seu endereço.</p></div></details>
      <details><summary>Como acompanho o meu pedido?</summary><div><p>Depois do pagamento você recebe a confirmação do pedido por e-mail. Para saber em que etapa ele está, é só falar com a gente pela página de <a href="/contato.html">contato</a>, com o número do pedido.</p></div></details>
      <details><summary>Posso trocar ou devolver?</summary><div><p>Sim. Você tem 7 dias, a partir do recebimento, para desistir da compra, e até 30 dias para reclamar de defeito de fabricação. Veja tudo em <a href="/trocas.html">Trocas e devoluções</a>.</p></div></details>
      <details><summary>Que tipo de estampa vocês usam?</summary><div><p>Estampa em DTF, aplicada sobre camiseta 100% algodão, fio penteado 30.1, gramatura 240 g/m².</p></div></details>
      <details><summary>Como cuidar da minha peça?</summary><div><p>Lave do avesso, em água até 40 °C, e seque à sombra no varal. Não use secadora: ela tira o caimento da peça.</p></div></details>
      <details><summary>Meus dados estão seguros?</summary><div><p>Sim. Os dados do cartão são processados direto pelo Mercado Pago e não ficam com a gente. Os demais dados servem só para fazer e entregar o seu pedido. Veja a <a href="/privacidade.html">Política de privacidade</a>.</p></div></details>
    </div>""")

page("trocas", "Trocas e devoluções", "Política de trocas e devoluções da Swamp Chill: 7 dias para desistir da compra e 30 dias para defeitos.", f"""
    <p class="g-kicker">POLÍTICA</p>
    <h1 class="p-title">Trocas e <em>devoluções.</em></h1>
    <p class="g-lead">Comprar pela internet tem que ser seguro. Aqui está, sem letra miúda, como funciona.</p>

    <h2>Desistência em <em>7 dias.</em></h2>
    <p>Você pode desistir da compra em até <strong>7 dias corridos a partir do recebimento</strong>, sem precisar explicar o motivo, como garante o artigo 49 do Código de Defesa do Consumidor.</p>
    <ul>
      <li>A peça deve voltar sem uso, sem lavagem e com a tag.</li>
      <li>O frete de devolução é por nossa conta.</li>
      <li>Devolvemos o valor total pago, incluindo o frete de entrega.</li>
    </ul>

    <h2>Defeito de <em>fabricação.</em></h2>
    <p>Se a peça chegar com defeito (costura, estampa, tecido) ou diferente do que você pediu, avise em até <strong>30 dias a partir do recebimento</strong>. Você escolhe entre receber uma peça nova igual ou o reembolso do valor pago. Todo o frete fica por nossa conta.</p>
    <p>Para agilizar, mande fotos do defeito e da etiqueta quando entrar em contato.</p>

    <h2>Troca de <em>tamanho.</em></h2>
    <p>Como cada peça é produzida sob demanda, confira o <strong>Guia de medidas</strong> na página da peça antes de comprar. Se o tamanho não servir, você pode usar o direito de desistência dentro dos 7 dias. Fora desse prazo, fale com o atendimento e a gente avalia o seu caso.</p>

    <h2>Como <em>solicitar.</em></h2>
    <ol>
      <li>Entre em contato pela página de <a href="/contato.html">contato</a> informando o número do pedido.</li>
      <li>A gente responde com as instruções para a devolução.</li>
      <li>Assim que a peça chegar e for conferida, o reembolso ou o envio da peça nova é feito.</li>
    </ol>

    <h2>Como é feito o <em>reembolso.</em></h2>
    <ul>
      <li><strong>Pix:</strong> devolução para a conta de origem do pagamento.</li>
      <li><strong>Cartão:</strong> estorno solicitado ao Mercado Pago. O valor aparece na fatura conforme o prazo da operadora do cartão.</li>
    </ul>

    <p class="doc-meta">Atualizada em {ATUAL}</p>""")

page("privacidade", "Política de privacidade", "Como a Swamp Chill coleta, usa e protege os seus dados pessoais, de acordo com a LGPD.", f"""
    <p class="g-kicker">POLÍTICA</p>
    <h1 class="p-title">Política de <em>privacidade.</em></h1>
    <p class="g-lead">Seus dados servem para uma coisa: fazer o seu pedido chegar até você. Esta política segue a Lei Geral de Proteção de Dados (Lei 13.709/2018).</p>

    <h2>Quem cuida dos <em>seus dados.</em></h2>
    <p>A Swamp Chill é a controladora dos dados pessoais tratados nesta loja. <span data-legal-doc hidden></span> Para qualquer assunto sobre os seus dados, fale com a gente pela página de <a href="/contato.html">contato</a>.</p>

    <h2>O que a gente <em>coleta.</em></h2>
    <ul>
      <li><strong>Para o pedido:</strong> nome, e-mail, telefone, CPF e endereço de entrega.</li>
      <li><strong>Para o pagamento:</strong> os dados do cartão são digitados em um formulário seguro do Mercado Pago e vão direto para ele. A Swamp Chill não recebe nem guarda o número do seu cartão.</li>
      <li><strong>No seu navegador:</strong> guardamos a sua sacola no próprio aparelho, para ela não sumir entre uma visita e outra. Não usamos cookies de publicidade nem ferramentas de rastreamento.</li>
    </ul>

    <h2>Para que <em>usamos.</em></h2>
    <ul>
      <li>Processar o pagamento, produzir e entregar o seu pedido.</li>
      <li>Enviar confirmações e informações sobre a entrega.</li>
      <li>Emitir documentos fiscais e cumprir obrigações legais.</li>
      <li>Atender você em trocas, devoluções e dúvidas.</li>
    </ul>
    <p>A base legal é a execução do contrato de compra e o cumprimento de obrigações legais. A gente não vende os seus dados e não envia mensagens de marketing sem a sua autorização.</p>

    <h2>Com quem <em>compartilhamos.</em></h2>
    <p>Só com quem precisa dos dados para o pedido acontecer:</p>
    <ul>
      <li><strong>Mercado Pago:</strong> processamento do pagamento.</li>
      <li><strong>Gubo:</strong> produção e envio da peça.</li>
      <li><strong>Transportadora:</strong> entrega no seu endereço.</li>
      <li><strong>Hostinger:</strong> hospedagem do site, do banco de dados e do e-mail.</li>
    </ul>

    <h2>Por quanto <em>tempo.</em></h2>
    <p>Guardamos os dados do pedido pelo tempo necessário para concluí-lo, atender trocas e garantias, e pelo prazo exigido pela legislação fiscal e de defesa do consumidor. Depois disso, eles são apagados ou anonimizados.</p>

    <h2>Seus <em>direitos.</em></h2>
    <p>Você pode, a qualquer momento, pedir para: confirmar se tratamos os seus dados, acessar, corrigir, atualizar, apagar os dados desnecessários, saber com quem foram compartilhados e revogar autorizações. É só falar com a gente pela página de <a href="/contato.html">contato</a>.</p>

    <h2><em>Segurança.</em></h2>
    <p>O site usa conexão criptografada (HTTPS), o acesso aos dados é restrito e os pagamentos são processados em ambiente certificado do Mercado Pago.</p>

    <p class="doc-meta">Atualizada em {ATUAL}</p>""")

page("contato", "Contato", "Fale com a Swamp Chill: atendimento para pedidos, trocas e dúvidas.", """
    <p class="g-kicker">CONTATO</p>
    <h1 class="p-title">Fala com <em>a gente.</em></h1>
    <p class="g-lead">Dúvida sobre tamanho, pedido, troca ou parceria. A gente responde.</p>
    <ul class="contact-list" data-contact-list aria-live="polite"></ul>
    <p>Antes de escrever, talvez a resposta já esteja nas <a href="/faq.html">perguntas frequentes</a>. Para trocas, veja a <a href="/trocas.html">política de trocas e devoluções</a>.</p>""")
