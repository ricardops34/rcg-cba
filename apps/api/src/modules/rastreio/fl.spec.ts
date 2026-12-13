import { situacaoPelosEventos } from './entrega';
import { ehDaFl, lerRespostaFl } from './fl';

const resposta = (status: string, eventos = '') =>
  '<soap:Envelope xmlns:soap="x"><soap:Body><trackingByNFeResponse><trackingByNFeResult>' +
  `<Tracking><Status>${status}</Status><Eventos>${eventos}</Eventos></Tracking>` +
  '</trackingByNFeResult></trackingByNFeResponse></soap:Body></soap:Envelope>';
const evento = (data: string, descricao: string, extra = '') =>
  `<Evento><Data>${data}</Data><Descricao>${descricao}</Descricao><Cidade>CAMPO GRANDE</Cidade>${extra}</Evento>`;
const OK = 'Consulta realizada com sucesso';

describe('rastreio da FL / Tragetta', () => {
  it('reconhece a transportadora pelo nome', () => {
    expect(ehDaFl('FL BRASIL HOLDING, LOGIS. E TRANSPORTE')).toBe(true);
    expect(ehDaFl('Tragetta Transportes')).toBe(true);
    expect(ehDaFl('FLORA TRANSPORTES')).toBe(false);
    expect(ehDaFl(null)).toBe(false);
  });

  it('entrega com um evento só também é entrega', () => {
    // O fonte de referência errava este caso.
    const r = lerRespostaFl(
      resposta(
        OK,
        evento(
          '2026-12-10T10:20:30',
          'Entrega efetuada com sucesso',
          '<ComprovanteEntrega>https://exemplo.com/c.pdf</ComprovanteEntrega>',
        ),
      ),
    );
    if (!r.ok) throw new Error(r.motivo);
    expect(situacaoPelosEventos(r.eventos)).toEqual({
      situacao: 'entregue',
      entregueEm: '2026-12-10T10:20:30',
    });
    expect(r.eventos[0].comprovante).toBe('https://exemplo.com/c.pdf');
  });

  it('ordena e lê data brasileira; link que não é https fica de fora', () => {
    const r = lerRespostaFl(
      resposta(
        OK,
        evento(
          '11/12/2026 08:00',
          'Em viagem',
          '<ComprovanteEntrega>javascript:alert(1)</ComprovanteEntrega>',
        ) + evento('10/12/2026 18:00:05', 'Coletado'),
      ),
    );
    if (!r.ok) throw new Error(r.motivo);
    expect(r.eventos.map((e) => e.em)).toEqual([
      '2026-12-10T18:00:05',
      '2026-12-11T08:00:00',
    ]);
    expect(r.eventos[1].comprovante).toBeNull();
  });

  it('nota não localizada não é falha; senha recusada é', () => {
    expect(lerRespostaFl(resposta('Nota não localizada'))).toEqual({
      ok: true,
      eventos: [],
    });
    expect(lerRespostaFl(resposta('Senha inválida')).ok).toBe(false);
    expect(lerRespostaFl('<html>erro</html>').ok).toBe(false);
  });
});
