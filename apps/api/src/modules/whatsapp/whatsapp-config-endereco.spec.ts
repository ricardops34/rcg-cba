import { BadRequestException } from '@nestjs/common';
import { endpointDePushValido } from '@plataforma/contracts';
import {
  WhatsappConfigService,
  mesmoEndereco,
} from './whatsapp-config.service';
import { cifrarSegredo } from './whatsapp-cripto';

/**
 * SEC-18: a chave guardada da Evolution GO só vai para o endereço com que foi
 * guardada. SEC-19: o aviso no celular só sai para os serviços de push.
 */
describe('chave da Evolution GO presa ao endereço (SEC-18)', () => {
  const SALVO = 'http://evolution-go:8080';
  let provider: { testarGateway: jest.Mock };
  let tx: { whatsappConfig: Record<string, jest.Mock> };
  let service: WhatsappConfigService;

  beforeEach(() => {
    process.env.WHATSAPP_CRYPTO_KEY ??= Buffer.alloc(32, 7).toString('base64');
    const linha = {
      evolutionUrl: SALVO,
      evolutionApiKeyCifrada: cifrarSegredo('GLOBAL-123'),
    };
    tx = {
      whatsappConfig: {
        findUnique: jest.fn().mockResolvedValue(linha),
        upsert: jest.fn().mockResolvedValue(linha),
        update: jest.fn().mockResolvedValue(linha),
      },
    };
    const prisma = {
      withTenant: (_e: string, fn: (t: typeof tx) => unknown) => fn(tx),
    };
    provider = { testarGateway: jest.fn().mockResolvedValue({ ok: true }) };
    service = new WhatsappConfigService(prisma as never, provider as never);
  });

  it('testar outro endereço sem a chave é recusado e nada é chamado', async () => {
    await expect(
      service.testarGateway('e1', { evolutionUrl: 'https://atacante.exemplo' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(provider.testarGateway).not.toHaveBeenCalled();
  });

  it('testar o endereço salvo usa a chave guardada', async () => {
    await service.testarGateway('e1', { evolutionUrl: `${SALVO}/` });
    expect(provider.testarGateway).toHaveBeenCalledWith(
      `${SALVO}/`,
      'GLOBAL-123',
    );
  });

  it('testar outro endereço com a chave informada é permitido', async () => {
    await service.testarGateway('e1', {
      evolutionUrl: 'http://outro:8080',
      evolutionApiKey: 'NOVA',
    });
    expect(provider.testarGateway).toHaveBeenCalledWith(
      'http://outro:8080',
      'NOVA',
    );
  });

  it('trocar o endereço sem informar a chave é recusado', async () => {
    await expect(
      service.atualizar('e1', { id: 'u1' } as never, {
        evolutionUrl: 'https://atacante.exemplo',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.whatsappConfig.update).not.toHaveBeenCalled();
  });

  it('salvar sem mexer no endereço segue normal', async () => {
    await service.atualizar('e1', { id: 'u1' } as never, {
      evolutionUrl: SALVO,
      ativo: true,
    });
    expect(tx.whatsappConfig.update).toHaveBeenCalled();
  });

  it('mesmoEndereco ignora espaço, barra final e caixa', () => {
    expect(mesmoEndereco(' HTTP://Evo:8080/ ', 'http://evo:8080')).toBe(true);
    expect(mesmoEndereco('http://evo:8080', 'http://evo:8081')).toBe(false);
  });
});

describe('endpoint do aviso no celular (SEC-19)', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/QH8abc',
    'https://wns2-by3p.notify.windows.com/w/?token=abc',
  ])('aceita %s', (u) => expect(endpointDePushValido(u)).toBe(true));

  it.each([
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://minio:9000/bucket',
    'https://fcm.googleapis.com:8443/x',
    'https://user@fcm.googleapis.com/x',
    'https://fcm.googleapis.com.atacante.exemplo/x',
    'https://169.254.169.254/latest/meta-data',
  ])('recusa %s', (u) => expect(endpointDePushValido(u)).toBe(false));
});
