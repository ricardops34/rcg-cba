import { ConflictException, NotFoundException } from '@nestjs/common';
import {
  IntegracaoAmarracoesService,
  partesChave,
} from './integracao-amarracoes.service';

const linha = (extra: Record<string, unknown> = {}) => ({
  id: 'a1',
  chave: '-000123-01-000456',
  codigoParceiro: 'ABC',
  descricaoParceiro: null,
  unidadeNfe: '1',
  ativo: true,
  situacaoErp: 'sincronizada',
  deletedAt: null,
  createdAt: new Date('2026-12-10T12:00:00Z'),
  updatedAt: new Date('2026-12-10T12:00:00Z'),
  createdBy: null,
  updatedBy: null,
  fornecedor: { chave: '-000123-01', codigoErp: '00012301' },
  cliente: null,
  produto: { chave: '-000456', codigoErp: '000456' },
  ...extra,
});

/** Argumento `n` da chamada `i` de um mock, tipado para o teste. */
const arg = (fn: jest.Mock, i = 0): Record<string, unknown> =>
  (fn.mock.calls[i] as Array<Record<string, unknown>>)[0];

const montar = (
  existentes: Array<unknown>,
  updateManyCount: number[] = [1],
) => {
  const findFirst = jest.fn();
  for (const e of existentes) findFirst.mockResolvedValueOnce(e);
  findFirst.mockResolvedValue(null);
  const updateMany = jest.fn();
  for (const c of updateManyCount)
    updateMany.mockResolvedValueOnce({ count: c });
  const tx = {
    fornecedor: { findFirst: jest.fn().mockResolvedValue({ id: 'f1' }) },
    produto: {
      findFirst: jest.fn().mockResolvedValue({ id: 'p1', chave: '-000456' }),
    },
    amarracaoProduto: {
      findFirst,
      updateMany,
      create: jest.fn().mockResolvedValue(linha()),
      update: jest.fn().mockResolvedValue(linha()),
    },
  };
  const prisma = {
    withTenant: (_e: string, fn: (t: typeof tx) => unknown) => fn(tx),
  };
  return { servico: new IntegracaoAmarracoesService(prisma as never), tx };
};

const entrada = {
  chave: '-000123-01-000456',
  parceiroChave: '-000123-01',
  produtoChave: '-000456',
  codigo: 'ABC',
  unidadeNfe: '2' as const,
};

describe('IntegracaoAmarracoesService', () => {
  it('separa código e loja da chave FILIAL-COD-LOJA', () => {
    expect(partesChave('-000123-01')).toEqual(['000123', '01']);
    expect(partesChave('01-000456')).toEqual(['000456']);
    expect(partesChave(null)).toEqual([]);
  });

  it('chave nova cria a amarração como sincronizada', async () => {
    const { servico, tx } = montar([null, null]);
    const r = await servico.upsert('fornecedor', 'e1', 'k1', entrada);
    expect(r.decisao).toBe('criar');
    const data = arg(tx.amarracaoProduto.create).data;
    expect(data).toMatchObject({
      fornecedorId: 'f1',
      clienteId: null,
      produtoId: 'p1',
      unidadeNfe: '2',
      situacaoErp: 'sincronizada',
      origem: 'erp',
    });
  });

  it('adota a amarração feita na tela (sem chave) com o mesmo parceiro e produto', async () => {
    const daTela = linha({ id: 't1', chave: null, situacaoErp: 'erro' });
    const { servico, tx } = montar([null, daTela]);
    const r = await servico.upsert('fornecedor', 'e1', 'k1', entrada);
    expect(r.decisao).toBe('atualizar');
    expect(tx.amarracaoProduto.create).not.toHaveBeenCalled();
    expect(arg(tx.amarracaoProduto.update)).toMatchObject({
      where: { id: 't1' },
      data: { chave: entrada.chave, situacaoErp: 'sincronizada' },
    });
  });

  it('pendente na tela: a varredura só grava a chave, não sobrescreve o usuário', async () => {
    const pendente = linha({ id: 't1', chave: null, situacaoErp: 'pendente' });
    const { servico, tx } = montar([null, pendente]);
    await servico.upsert('fornecedor', 'e1', 'k1', entrada);
    expect(arg(tx.amarracaoProduto.update).data).toEqual({
      chave: entrada.chave,
      updatedBy: 'integracao:k1',
    });
  });

  it('confirmação grava a chave e absorve a linha duplicada da varredura', async () => {
    const { servico, tx } = montar([{ situacaoErp: 'pendente' }], [1, 1]);
    const r = await servico.confirmar('fornecedor', 'e1', 'k1', 't1', {
      alteradoEm: '2026-12-10T12:00:00.000Z',
      chave: entrada.chave,
    });
    expect(r.situacaoErp).toBe('sincronizada');
    expect(arg(tx.amarracaoProduto.updateMany)).toMatchObject({
      where: { chave: entrada.chave, id: { not: 't1' } },
      data: { chave: null },
    });
  });

  it('confirmação sobre leitura antiga é 409', async () => {
    const { servico } = montar([{ situacaoErp: 'pendente' }], [0, 0]);
    await expect(
      servico.confirmar('fornecedor', 'e1', 'k1', 't1', {
        alteradoEm: '2026-12-10T12:00:00.000Z',
        chave: entrada.chave,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('confirmação de item já confirmado é 409 e de item inexistente é 404', async () => {
    const dto = { alteradoEm: '2026-12-10T12:00:00.000Z', chave: 'x' };
    await expect(
      montar([{ situacaoErp: 'sincronizada' }]).servico.confirmar(
        'fornecedor',
        'e1',
        'k1',
        't1',
        dto,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      montar([null]).servico.confirmar('fornecedor', 'e1', 'k1', 't1', dto),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
