import { ehComprovanteSsw, fotoNaPagina, lerFoto } from './canhoto-ssw';

describe('canhoto pelo comprovante do SSW', () => {
  it('só aceita o link de comprovante do próprio SSW, em https', () => {
    expect(
      ehComprovanteSsw('https://ssw.inf.br/2/comprovante?sigla=KMT&s=1&img=2F'),
    ).toBe(true);
    expect(ehComprovanteSsw('http://ssw.inf.br/2/comprovante?s=1')).toBe(false);
    expect(ehComprovanteSsw('https://ssw.inf.br.evil.com/2/comprovante')).toBe(
      false,
    );
    expect(ehComprovanteSsw('https://ssw.inf.br/2/rastreamento')).toBe(false);
    expect(ehComprovanteSsw(null)).toBe(false);
  });

  it('acha a foto na página do comprovante', () => {
    const html =
      '<script src="/scripts/x.js"></script>' +
      '<img src="https://ssw.inf.br/cgi-local/ssw0637?tipo=NEW_MOBILE&amp;img=36rp/Rha2X6SJzLn" style="width:800px;">';
    expect(fotoNaPagina(html)).toBe(
      'https://ssw.inf.br/cgi-local/ssw0637?tipo=NEW_MOBILE&img=36rp/Rha2X6SJzLn',
    );
  });

  it('ignora imagem de outro endereço', () => {
    expect(
      fotoNaPagina('<img src="https://169.254.169.254/cgi-local/ssw0637?a=1">'),
    ).toBeNull();
    expect(fotoNaPagina('<img src="/logo.png">')).toBeNull();
  });

  it('confere a foto pelos primeiros bytes', () => {
    expect(lerFoto(Buffer.from('ffd8ffe000', 'hex'))?.extensao).toBe('jpg');
    expect(lerFoto(Buffer.from('89504e470d', 'hex'))?.extensao).toBe('png');
    expect(lerFoto(Buffer.from('<html>'))).toBeNull();
    expect(lerFoto(Buffer.alloc(0))).toBeNull();
  });
});
