import { BadRequestException } from '@nestjs/common';
import { AgenteConfigService } from './agente-config.service';

/**
 * SEC-21: a credencial guardada do agente só segue para o endereço em que foi
 * cadastrada, ou para o endereço oficial do provedor.
 */
describe('credencial do agente presa ao endereço (SEC-21)', () => {
  const montar = (opcoes: {
    baseUrl?: string;
    temChave?: boolean;
    embeddingBaseUrl?: string | null;
    temChaveEmbedding?: boolean;
  }) => {
    const atual = {
      provedor: 'anthropic',
      baseUrl: opcoes.baseUrl ?? 'https://api.anthropic.com',
      embeddingBaseUrl: opcoes.embeddingBaseUrl ?? null,
      embeddingApiKeyCifrada: opcoes.temChaveEmbedding ? 'cifrada' : null,
      modelo: null,
    };
    const tx = {
      agenteConfig: {
        upsert: jest.fn().mockResolvedValue(atual),
        update: jest.fn().mockResolvedValue(atual),
      },
      agenteCredencial: {
        findUnique: jest
          .fn()
          .mockResolvedValue(
            opcoes.temChave
              ? { apiKeyCifrada: 'cifrada', refreshTokenCifrado: null }
              : null,
          ),
        upsert: jest.fn(),
        updateMany: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const prisma = {
      withTenant: (_e: string, fn: (t: typeof tx) => unknown) => fn(tx),
    };
    const service = new AgenteConfigService(
      prisma as never,
      {} as never,
      {} as never,
    );
    // A leitura final não interessa aqui.
    (service as unknown as { paraLeitura: () => object }).paraLeitura =
      () => ({});
    return { tx, service };
  };
  const user = { id: 'u1' } as never;
  beforeAll(() => {
    process.env.AGENTE_IA_CRYPTO_KEY ??= Buffer.alloc(32, 9).toString('base64');
  });

  it('trocar o endereço do chat sem a chave, com chave guardada, é recusado', async () => {
    const { tx, service } = montar({ temChave: true });
    await expect(
      service.atualizar('e1', user, {
        baseUrl: 'https://atacante.exemplo',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.agenteConfig.update).not.toHaveBeenCalled();
  });

  it('trocar o endereço informando a chave nova é permitido', async () => {
    const { tx, service } = montar({ temChave: true });
    await service.atualizar('e1', user, {
      baseUrl: 'https://proxy.minhaempresa.com.br',
      apiKey: 'sk-nova',
    });
    expect(tx.agenteConfig.update).toHaveBeenCalled();
  });

  it('voltar ao endereço oficial do provedor não exige a chave', async () => {
    const { tx, service } = montar({
      temChave: true,
      baseUrl: 'https://proxy.minhaempresa.com.br',
    });
    await service.atualizar('e1', user, {
      baseUrl: 'https://api.anthropic.com/',
    });
    expect(tx.agenteConfig.update).toHaveBeenCalled();
  });

  it('salvar sem mexer no endereço segue normal', async () => {
    const { tx, service } = montar({ temChave: true });
    await service.atualizar('e1', user, {
      baseUrl: 'https://api.anthropic.com',
      nome: 'Assistente',
    } as never);
    expect(tx.agenteConfig.update).toHaveBeenCalled();
  });

  it('trocar o endereço dos embeddings sem a chave é recusado', async () => {
    const { tx, service } = montar({
      temChaveEmbedding: true,
      embeddingBaseUrl: 'https://api.openai.com/v1',
    });
    await expect(
      service.atualizar('e1', user, {
        embeddingBaseUrl: 'https://atacante.exemplo',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.agenteConfig.update).not.toHaveBeenCalled();
  });
});
