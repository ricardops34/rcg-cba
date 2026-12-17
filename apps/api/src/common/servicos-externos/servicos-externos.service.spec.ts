import { SERVICOS_EXTERNOS } from '@plataforma/contracts';
import * as pagina from './pagina-oficial';
import { ServicosExternosService } from './servicos-externos.service';

jest.mock('./pagina-oficial');
const falso = jest.mocked(pagina);

const CHAVE = 'SSW_RASTREIO';
const NOVO = 'https://ssw.inf.br/api/v2/trackingdanfe';

function montar(conteudo: string | null = null) {
  const linha = { conteudo };
  const tx = {
    empresa: { findFirst: () => Promise.resolve({ id: 'plataforma' }) },
    parametroEmpresa: {
      findFirst: () => Promise.resolve(linha),
      createMany: () => Promise.resolve({ count: 0 }),
      updateMany: ({ data }: { data: { conteudo: string } }) => {
        linha.conteudo = data.conteudo;
        return Promise.resolve({ count: 1 });
      },
    },
    $queryRaw: () => Promise.resolve([linha]),
  };
  const prisma = {
    withSistema: (fn: (t: typeof tx) => unknown) => fn(tx),
    withTenant: (_: string, fn: (t: typeof tx) => unknown) => fn(tx),
  };
  return new ServicosExternosService(prisma as never);
}
const ver = async (s: ServicosExternosService) =>
  (await s.listar()).servicos.find((x) => x.chave === CHAVE)!;

describe('endereços dos serviços', () => {
  beforeEach(() => {
    falso.lerPagina.mockResolvedValue('pagina');
    falso.respondeEm.mockResolvedValue(true);
    falso.acharEndereco.mockImplementation((chave) =>
      chave === CHAVE ? NOVO : SERVICOS_EXTERNOS[chave].padrao,
    );
  });

  it('sem nada gravado, ou com o conteúdo estragado, vale o padrão', async () => {
    expect(await montar().url(CHAVE)).toBe(SERVICOS_EXTERNOS[CHAVE].padrao);
    expect(await montar('{{').url(CHAVE)).toBe(SERVICOS_EXTERNOS[CHAVE].padrao);
  });

  it('a página oficial mudou: troca sozinho', async () => {
    const s = montar();
    await s.conferirAgora();
    expect(await s.url(CHAVE)).toBe(NOVO);
    expect(await ver(s)).toMatchObject({
      origem: 'automatica',
      conferencia: { situacao: 'atualizado' },
    });
  });

  it('não troca com a automática desligada, nem se o novo não responde', async () => {
    const s = montar();
    await s.configurar(false);
    await s.conferirAgora();
    expect(await s.url(CHAVE)).toBe(SERVICOS_EXTERNOS[CHAVE].padrao);
    expect((await ver(s)).conferencia).toMatchObject({
      situacao: 'diferente',
      encontrado: NOVO,
    });
    await s.configurar(true);
    falso.respondeEm.mockResolvedValue(false);
    await s.conferirAgora();
    expect(await s.url(CHAVE)).toBe(SERVICOS_EXTERNOS[CHAVE].padrao);
  });

  it('o gravado à mão não é trocado, e voltar ao padrão libera', async () => {
    const s = montar();
    const manual = 'https://ssw.inf.br/api/manual';
    await s.alterar(CHAVE, manual, 'Fulano');
    await s.conferirAgora();
    expect(await s.url(CHAVE)).toBe(manual);
    expect(await ver(s)).toMatchObject({
      alteradoPor: 'Fulano',
      conferencia: { situacao: 'diferente' },
    });
    await s.alterar(CHAVE, null, 'Fulano');
    await s.conferirAgora();
    expect(await s.url(CHAVE)).toBe(NOVO);
  });

  it('recusa endereço fora do domínio do serviço', async () => {
    const s = montar();
    await expect(
      s.alterar(CHAVE, 'https://exemplo.com/api', 'Fulano'),
    ).rejects.toThrow(/ssw\.inf\.br/);
    await expect(
      s.alterar(CHAVE, 'http://ssw.inf.br/api', 'Fulano'),
    ).rejects.toThrow();
  });
});
