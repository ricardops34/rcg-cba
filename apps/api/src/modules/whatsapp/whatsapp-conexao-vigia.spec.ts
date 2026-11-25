import {
  AVISO_RECONECTAR,
  WhatsappConexaoVigiaService,
} from './whatsapp-conexao-vigia.service';

/**
 * A vigia corrige sozinha o que dá (reenvia o webhook na subida) e o que não
 * dá aparece como desconectado para o vendedor reconectar (25/11/2026).
 */
function montar(status: string | Error = 'conectada') {
  const provedores = {
    estadoConexao: jest.fn<Promise<string>, unknown[]>(() =>
      status instanceof Error
        ? Promise.reject(status)
        : Promise.resolve(status),
    ),
    pareamento: jest.fn(),
    atualizarWebhook: jest.fn<Promise<void>, unknown[]>(() =>
      Promise.resolve(),
    ),
  };
  const sessoes = {
    registrarEstado: jest.fn<Promise<unknown>, unknown[]>(() =>
      Promise.resolve({ gravado: true }),
    ),
  };
  const vigia = new WhatsappConexaoVigiaService(
    {} as never,
    provedores as never,
    sessoes as never,
  );
  return { vigia, provedores, sessoes };
}

describe('WhatsappConexaoVigiaService.conferir', () => {
  it('conectada na subida: reenvia o webhook e não mexe no estado', async () => {
    const { vigia, provedores, sessoes } = montar();
    await expect(
      vigia.conferir('e1', 's1', { reenviarWebhook: true }),
    ).resolves.toBe(true);
    expect(provedores.atualizarWebhook).toHaveBeenCalledWith('e1', 's1');
    expect(sessoes.registrarEstado).not.toHaveBeenCalled();
  });

  it('conferência periódica não reenvia o webhook', async () => {
    const { vigia, provedores } = montar();
    await vigia.conferir('e1', 's1', { reenviarWebhook: false });
    expect(provedores.atualizarWebhook).not.toHaveBeenCalled();
  });

  it('webhook não configurável: desconecta com o motivo', async () => {
    const { vigia, provedores, sessoes } = montar();
    provedores.atualizarWebhook.mockRejectedValueOnce(
      new Error('WHATSAPP_EVOLUTION_WEBHOOK_BASE_URL inválida'),
    );
    await vigia.conferir('e1', 's1', { reenviarWebhook: true });
    expect(sessoes.registrarEstado).toHaveBeenCalledWith('e1', 's1', {
      status: 'desconectada',
      numero: null,
      erro: expect.stringContaining(
        'WHATSAPP_EVOLUTION_WEBHOOK_BASE_URL',
      ) as unknown,
    });
  });

  it('fora do ar: só desconecta na segunda conferência seguida', async () => {
    const { vigia, provedores, sessoes } = montar('desconectada');
    await vigia.conferir('e1', 's1', { reenviarWebhook: false });
    expect(sessoes.registrarEstado).not.toHaveBeenCalled();
    await vigia.conferir('e1', 's1', { reenviarWebhook: false });
    expect(sessoes.registrarEstado).toHaveBeenCalledWith('e1', 's1', {
      status: 'desconectada',
      numero: null,
      erro: AVISO_RECONECTAR,
    });
    expect(provedores.atualizarWebhook).not.toHaveBeenCalled();
  });

  it('voltou entre as conferências: esquece a suspeita', async () => {
    const { vigia, provedores, sessoes } = montar('desconectada');
    await vigia.conferir('e1', 's1', { reenviarWebhook: false });
    provedores.estadoConexao.mockResolvedValueOnce('conectada');
    await vigia.conferir('e1', 's1', { reenviarWebhook: false });
    await vigia.conferir('e1', 's1', { reenviarWebhook: false });
    expect(sessoes.registrarEstado).not.toHaveBeenCalled();
  });

  it('nunca usa o pareamento, que pede QR', async () => {
    const { vigia, provedores } = montar('desconectada');
    await vigia.conferir('e1', 's1', { reenviarWebhook: true });
    await vigia.conferir('e1', 's1', { reenviarWebhook: true });
    expect(provedores.pareamento).not.toHaveBeenCalled();
  });

  it('gateway sem resposta: não mexe no estado e pede nova tentativa', async () => {
    const { vigia, sessoes } = montar(new Error('ECONNREFUSED'));
    await expect(
      vigia.conferir('e1', 's1', { reenviarWebhook: true }),
    ).resolves.toBe(false);
    expect(sessoes.registrarEstado).not.toHaveBeenCalled();
  });
});
