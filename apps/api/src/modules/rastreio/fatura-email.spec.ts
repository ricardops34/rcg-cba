import { lerFaturaSsw, mesmaTransportadora } from './fatura-email';

const LINK1 =
  'https://ssw.inf.br/2/comprovante?sigla=EM5&s=48905&img=2F7573722F';
const LINK2 =
  'https://ssw.inf.br/2/comprovante?sigla=EM5&s=49722&img=2F7573722F';

const html = `<html><body>
<p>Prezado Cliente,<br>EMPRESA LT</p>
<p>Segue fatura n&ordm; 0002599 referente aos servi&ccedil;os de transporte realizados por Ms Fama Transportes.<br>
Para imprimir basta clicar no seu n&uacute;mero ou <a href="https://ssw.inf.br/2/fatura?x=1">AQUI</a></p>
<p><b>Imagem (jpg) dos Comprovantes de Entrega dispon&iacute;veis:</b><br>
<a href="${LINK1.replace(/&/g, '&amp;')}"><b>CGR029517-5 - NF 118391 CLIENTE UM LTDA</b></a><br>
<a href="${LINK2.replace(/&/g, '&amp;')}">CGR029518-3 - NF 118392 CLIENTE DOIS</a><br>
<a href="https://outro.site/2/comprovante?s=1">CGR1 - NF 999 X</a>
</p></body></html>`;

function mensagem(corpo: string, cte: string, charset = 'iso-8859-1') {
  return [
    'From: Ms Fama <fatura@ssw.inf.br>',
    'Subject: Fatura 0002599',
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="b1"',
    '',
    '--b1',
    'Content-Type: text/plain; charset=iso-8859-1',
    '',
    'texto simples',
    '--b1',
    `Content-Type: text/html; charset="${charset}"`,
    `Content-Transfer-Encoding: ${cte}`,
    '',
    corpo,
    '--b1--',
    '',
  ].join('\r\n');
}

describe('e-mail de fatura do SSW', () => {
  it('lê as notas e os links dos comprovantes (base64)', () => {
    const fonte = mensagem(
      Buffer.from(html, 'latin1').toString('base64'),
      'base64',
    );
    expect(lerFaturaSsw(fonte)).toEqual({
      transportadora: 'Ms Fama Transportes',
      comprovantes: [
        { nf: '118391', link: LINK1 },
        { nf: '118392', link: LINK2 },
      ],
    });
  });

  it('lê também em quoted-printable, com linhas quebradas', () => {
    const qp = html.replace(/=/g, '=3D').replace(/(.{70})/g, '$1=\r\n');
    const r = lerFaturaSsw(mensagem(qp, 'quoted-printable'));
    expect(r?.comprovantes.map((c) => c.nf)).toEqual(['118391', '118392']);
    expect(r?.comprovantes[0].link).toBe(LINK1);
  });

  it('mensagem sem comprovante do SSW não é fatura', () => {
    const fonte = mensagem('<p><a href="https://x.com">NF 1</a></p>', '7bit');
    expect(lerFaturaSsw(fonte)).toBeNull();
  });

  it('confere a transportadora pelo nome do e-mail', () => {
    expect(
      mesmaTransportadora('Ms Fama Transportes', 'MS FAMA TRANSPORTES LTDA'),
    ).toBe(true);
    expect(
      mesmaTransportadora(
        'KM Transportes',
        'KM TRANSP. RODOVIARIOS CARGAS LTDA',
      ),
    ).toBe(true);
    expect(
      mesmaTransportadora('Ms Fama Transportes', 'GERCADI TRANSPORTES LTDA'),
    ).toBe(false);
    expect(mesmaTransportadora(null, 'MS FAMA TRANSPORTES LTDA')).toBe(false);
    expect(mesmaTransportadora('Transportes Ltda', 'QUALQUER LTDA')).toBe(
      false,
    );
  });
});
