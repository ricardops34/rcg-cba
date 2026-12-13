import { quemEntrega, situacaoPelosEventos } from './entrega';
import { lerRespostaSsw } from './ssw';

const GRUPO = new Set(['11111111']);
const NOMES = ['NOSSO CARRO', 'Veículo Próprio'];
const quem = (nome: string | null, documento: string | null = null) =>
  quemEntrega({ nome, documento }, GRUPO, NOMES);

const evento = (
  data_hora: string,
  ocorrencia: string,
  tipo = 'Informativo',
) => ({
  data_hora,
  ocorrencia,
  tipo,
  cidade: 'CAMPO GRANDE / MS',
  nome_recebedor: 'FULANO',
  nro_doc_recebedor: '12345678900',
});
const ler = (...tracking: unknown[]) =>
  lerRespostaSsw({ success: true, documento: { tracking } });

describe('quemEntrega', () => {
  it('separa entrega própria, retirada e transportadora', () => {
    expect(quem('nosso  carro')).toBe('propria');
    expect(quem('VEICULO PROPRIO')).toBe('propria');
    expect(quem('OUTRA EMPRESA DO GRUPO', '11111111000199')).toBe('propria');
    expect(quem('CLIENTE RETIRA')).toBe('retira');
    expect(quem('EXPRESSO TAL LTDA', '22222222000199')).toBe('transportadora');
    expect(quem(null)).toBeNull();
  });
});

describe('rastreio', () => {
  const emitido = evento('2026-09-14T21:45:10', 'EMITIDO (80)');
  const saiu = evento('2026-09-15T09:22:43', 'SAIDA PARA ENTREGA (85)');
  const entregue = evento(
    '2026-09-15T15:19:03',
    'MERCADORIA ENTREGUE (01)',
    'Entrega',
  );

  it('ordena, tira o código da ocorrência e descarta o documento', () => {
    const eventos = ler(saiu, emitido);
    expect(eventos.map((e) => e.descricao)).toEqual([
      'EMITIDO',
      'SAIDA PARA ENTREGA',
    ]);
    expect(JSON.stringify(eventos)).not.toContain('12345678900');
  });

  it('acompanha até a entrega', () => {
    expect(situacaoPelosEventos(ler()).situacao).toBe('aguardando');
    expect(situacaoPelosEventos(ler(emitido)).situacao).toBe('em_transito');
    expect(situacaoPelosEventos(ler(emitido, saiu)).situacao).toBe(
      'saiu_entrega',
    );
    expect(situacaoPelosEventos(ler(emitido, saiu, entregue))).toEqual({
      situacao: 'entregue',
      entregueEm: '2026-09-15T15:19:03',
    });
  });

  it('tipo desconhecido vira ocorrência', () => {
    const recusa = evento('2026-09-15T10:00:00', 'RECUSADO (99)', 'Outro');
    expect(situacaoPelosEventos(ler(emitido, recusa)).situacao).toBe(
      'ocorrencia',
    );
  });

  it('resposta fora do formato não quebra', () => {
    expect(lerRespostaSsw(null)).toEqual([]);
    expect(lerRespostaSsw({ documento: { tracking: 'x' } })).toEqual([]);
  });
});
