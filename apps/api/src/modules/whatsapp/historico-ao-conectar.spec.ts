import { WhatsappSessaoService } from './whatsapp-sessao.service';

/**
 * Ao conectar ou reconectar, o histórico é pedido sozinho (decisão de
 * 25/11/2026) — só das conversas que ainda não cobrem os dias configurados, e
 * no máximo uma vez a cada 10 minutos por sessão.
 */
function montar(opcoes: { historicoDias?: number; ativo?: boolean } = {}) {
  const dia = 24 * 60 * 60 * 1000;
  const conversas = [
    // Mais antiga há 2 dias: ainda não cobre 30 dias → pede.
    {
      contato: { jid: 'novo@s.whatsapp.net' },
      mensagens: [
        {
          externoId: 'm1',
          direcao: 'entrada',
          criadaEm: new Date(Date.now() - 2 * dia),
        },
      ],
    },
    // Mais antiga há 40 dias: já cobre → não pede.
    {
      contato: { jid: 'antigo@s.whatsapp.net' },
      mensagens: [
        {
          externoId: 'm2',
          direcao: 'saida',
          criadaEm: new Date(Date.now() - 40 * dia),
        },
      ],
    },
    // Sem mensagem: sem âncora.
    { contato: { jid: 'vazio@s.whatsapp.net' }, mensagens: [] },
  ];
  const tx = {
    whatsappConversa: { findMany: jest.fn().mockResolvedValue(conversas) },
  };
  const prisma = {
    withTenant: jest.fn((_e: string, fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const config = {
    obter: jest.fn().mockResolvedValue({
      ativo: opcoes.ativo ?? true,
      historicoDias: opcoes.historicoDias ?? 30,
    }),
  };
  const provedores = {
    importarHistorico: jest
      .fn<Promise<unknown>, unknown[]>()
      .mockResolvedValue({ encontradas: 0, conversas: 1 }),
  };
  const service = new WhatsappSessaoService(
    prisma as never,
    config as never,
    provedores as never,
  );
  return { service, provedores };
}

describe('importarHistoricoAoConectar', () => {
  it('pede só as conversas que ainda não cobrem os dias de histórico', async () => {
    const { service, provedores } = montar();
    await service.importarHistoricoAoConectar('e1', 's1');
    expect(provedores.importarHistorico).toHaveBeenCalledTimes(1);
    const ancoras = provedores.importarHistorico.mock.calls[0][3] as Array<{
      jid: string;
    }>;
    expect(ancoras.map((a) => a.jid)).toEqual(['novo@s.whatsapp.net']);
  });

  it('não repete dentro de 10 minutos na mesma sessão', async () => {
    const { service, provedores } = montar();
    await service.importarHistoricoAoConectar('e1', 's1');
    await service.importarHistoricoAoConectar('e1', 's1');
    expect(provedores.importarHistorico).toHaveBeenCalledTimes(1);
  });

  it('dias de histórico em zero: não pede nada', async () => {
    const { service, provedores } = montar({ historicoDias: 0 });
    await service.importarHistoricoAoConectar('e1', 's1');
    expect(provedores.importarHistorico).not.toHaveBeenCalled();
  });

  it('falha do gateway não estoura', async () => {
    const { service, provedores } = montar();
    provedores.importarHistorico.mockRejectedValueOnce(new Error('fora do ar'));
    await expect(
      service.importarHistoricoAoConectar('e1', 's1'),
    ).resolves.toBeUndefined();
  });
});
