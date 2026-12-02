import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, PrismaService } from '../../common/prisma/prisma.service';
import type { WhatsappConfigUpdate } from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { cifrarSegredo, decifrarSeHouver, ultimos4 } from './whatsapp-cripto';
import type { TemplateSincronizado } from './providers/whatsapp-provider';
import { WhatsappProviderService } from './providers/whatsapp-provider.service';

/** Mesmo endereço do gateway, ignorando espaços e barras no fim. */
export function mesmoEndereco(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const normalizar = (u: string | null | undefined) =>
    (u ?? '').trim().replace(/\/+$/, '').toLowerCase();
  return normalizar(a) === normalizar(b);
}

/**
 * Configuração do WhatsApp por empresa (singleton, padrão do AgenteConfig e
 * do OrcamentoConfig): upsert preguiçoso no primeiro acesso, para a tela nunca
 * precisar tratar "ainda não existe".
 *
 * Aqui fica o que é decisão da empresa — transporte, endereços dos provedores,
 * credencial do gateway e retenção. O que é do vendedor (o número conectado e
 * a instância dele) mora em WhatsappSessao.
 *
 * **Duas leituras, de propósito.** `obter` devolve a linha inteira e é para
 * uso interno: quem conecta precisa da chave cifrada para decidir se dá para
 * conectar. `paraLeitura` é o que vai para o navegador, e nele a chave da
 * Evolution GO some — sobram os últimos 4 caracteres, o bastante para o
 * administrador reconhecer qual chave está lá sem que ela trafegue.
 */
@Injectable()
export class WhatsappConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: WhatsappProviderService,
  ) {}

  async obter(empresaId: string) {
    return this.prisma.withTenant(empresaId, (tx) =>
      tx.whatsappConfig.upsert({
        where: { empresaId },
        create: { empresaId },
        update: {},
      }),
    );
  }

  /**
   * Só se a integração está ligada — leitura pública a qualquer usuário
   * autenticado, porque é o que decide se o Atendimento aparece no menu e na
   * tela inicial do vendedor.
   *
   * Diferente de `obter`, não faz upsert: uma consulta de menu não pode
   * escrever, e empresa sem linha é exatamente o caso de integração desligada.
   */
  async statusIntegracao(empresaId: string) {
    const config = await this.prisma.withTenant(empresaId, (tx) =>
      tx.whatsappConfig.findUnique({
        where: { empresaId },
        select: { ativo: true },
      }),
    );
    return { ativo: config?.ativo ?? false };
  }

  /** O que a tela recebe: sem a chave da Evolution GO. */
  async paraLeitura(empresaId: string) {
    return this.sanitizar(await this.obter(empresaId));
  }

  async atualizar(
    empresaId: string,
    user: AuthenticatedUser,
    input: WhatsappConfigUpdate,
  ) {
    // As chaves não são gravadas como vieram: separadas aqui, cifradas abaixo,
    // e nunca devolvidas. String vazia é o jeito de a tela apagar a chave
    // existente sem precisar de uma rota só para isso — `undefined` (campo
    // ausente) mantém a que já está lá, que é o caso de quem salvou o
    // formulário sem tocá-la.
    const {
      evolutionApiKey,
      cloudApiAccessToken,
      cloudApiAppSecret,
      ...resto
    } = input;

    const chaveEvolution =
      evolutionApiKey !== undefined
        ? evolutionApiKey?.trim() || null
        : undefined;
    const chaveCloudToken =
      cloudApiAccessToken !== undefined
        ? cloudApiAccessToken?.trim() || null
        : undefined;
    const chaveCloudSecret =
      cloudApiAppSecret !== undefined
        ? cloudApiAppSecret?.trim() || null
        : undefined;

    return this.prisma.withTenant(empresaId, async (tx) => {
      const atual = await tx.whatsappConfig.upsert({
        where: { empresaId },
        create: { empresaId },
        update: {},
        select: { evolutionUrl: true, evolutionApiKeyCifrada: true },
      });
      // A chave guardada só vai para o endereço com que foi guardada: trocar o
      // endereço mantendo a chave mandaria a GLOBAL_API_KEY para onde quem
      // editou quisesse (SEC-18).
      if (
        resto.evolutionUrl !== undefined &&
        resto.evolutionUrl?.trim() &&
        chaveEvolution === undefined &&
        atual.evolutionApiKeyCifrada &&
        !mesmoEndereco(resto.evolutionUrl, atual.evolutionUrl)
      ) {
        throw new BadRequestException(
          'Ao trocar o endereço da Evolution GO, informe a Chave de API de novo.',
        );
      }
      const atualizada = await tx.whatsappConfig.update({
        where: { empresaId },
        data: {
          ...resto,
          transporte: 'evolution_go',
          ...(chaveEvolution === undefined
            ? {}
            : {
                evolutionApiKeyCifrada: chaveEvolution
                  ? cifrarSegredo(chaveEvolution)
                  : null,
              }),
          ...(chaveCloudToken === undefined
            ? {}
            : {
                cloudApiAccessTokenCifrada: chaveCloudToken
                  ? cifrarSegredo(chaveCloudToken)
                  : null,
              }),
          ...(chaveCloudSecret === undefined
            ? {}
            : {
                cloudApiAppSecretCifrada: chaveCloudSecret
                  ? cifrarSegredo(chaveCloudSecret)
                  : null,
              }),
          updatedBy: user.id,
        },
      });
      return this.sanitizar(atualizada);
    });
  }

  /**
   * Testa conectividade com o gateway e valida a chave administrativa (GLOBAL_API_KEY).
   */
  async testarGateway(
    empresaId: string,
    input?: { evolutionUrl?: string; evolutionApiKey?: string },
  ) {
    let url = input?.evolutionUrl?.trim();
    let chave = input?.evolutionApiKey?.trim();

    if (!url || !chave) {
      const config = await this.prisma.withTenant(empresaId, (tx) =>
        tx.whatsappConfig.findUnique({
          where: { empresaId },
          select: {
            evolutionUrl: true,
            evolutionApiKeyCifrada: true,
          },
        }),
      );
      if (!url) {
        url = config?.evolutionUrl?.trim() ?? '';
      }
      // Testar outro endereço com a chave guardada entregaria a chave a ele
      // (SEC-18): para um endereço novo, a chave tem de vir junto.
      if (!chave && !mesmoEndereco(url, config?.evolutionUrl)) {
        throw new BadRequestException(
          'Para testar um endereço diferente do salvo, informe a Chave de API.',
        );
      }
      if (!chave && config?.evolutionApiKeyCifrada) {
        chave = decifrarSeHouver(config.evolutionApiKeyCifrada)?.trim() ?? '';
      }
    }

    return this.provider.testarGateway(url ?? '', chave ?? '');
  }

  /** Só o verify token — leitura direta, sem upsert (webhook não autenticado). */
  async webhookVerifyToken(empresaId: string): Promise<string | null> {
    const config = await this.prisma.withTenant(empresaId, (tx) =>
      tx.whatsappConfig.findUnique({
        where: { empresaId },
        select: { cloudApiWebhookVerifyToken: true },
      }),
    );
    return config?.cloudApiWebhookVerifyToken ?? null;
  }

  /** Templates sincronizados da empresa, para o seletor de envio. */
  async listarTemplates(empresaId: string) {
    return this.prisma.withTenant(empresaId, (tx) =>
      tx.whatsappTemplate.findMany({
        where: { empresaId },
        orderBy: { nome: 'asc' },
      }),
    );
  }

  /**
   * Upsert por `metaId` — não apaga o que não veio na resposta da Meta:
   * um template pausado ou desativado lá continua aparecendo aqui com o
   * status atualizado, e é isso que a tela precisa mostrar (não sumir sem
   * explicação).
   */
  async upsertTemplates(empresaId: string, templates: TemplateSincronizado[]) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      for (const template of templates) {
        await tx.whatsappTemplate.upsert({
          where: {
            empresaId_metaId: { empresaId, metaId: template.metaId },
          },
          create: {
            empresaId,
            metaId: template.metaId,
            nome: template.nome,
            idioma: template.idioma,
            categoria: template.categoria,
            status: template.status,
            componentes: template.componentes as Prisma.InputJsonValue,
          },
          update: {
            nome: template.nome,
            idioma: template.idioma,
            categoria: template.categoria,
            status: template.status,
            componentes: template.componentes as Prisma.InputJsonValue,
            sincronizadoEm: new Date(),
          },
        });
      }
      return tx.whatsappTemplate.findMany({
        where: { empresaId },
        orderBy: { nome: 'asc' },
      });
    });
  }

  /**
   * Troca a chave cifrada pelo rastro do que existe.
   *
   * Os últimos 4 caracteres saem da chave em claro, então dependem de a chave
   * mestra ainda decifrá-la: trocada a `WHATSAPP_CRYPTO_KEY`, a tela mostra
   * "definida" sem os dígitos — o que já é o sinal de que ela precisa ser
   * regravada.
   */
  private sanitizar<
    T extends {
      evolutionApiKeyCifrada: string | null;
      cloudApiAccessTokenCifrada: string | null;
      cloudApiAppSecretCifrada: string | null;
    },
  >(config: T) {
    const {
      evolutionApiKeyCifrada,
      cloudApiAccessTokenCifrada,
      cloudApiAppSecretCifrada,
      ...visivel
    } = config;
    const emClaro = decifrarSeHouver(evolutionApiKeyCifrada);
    return {
      ...visivel,
      evolutionApiKeyDefinida: Boolean(evolutionApiKeyCifrada),
      evolutionApiKeyUltimos4: emClaro ? ultimos4(emClaro) : null,
      // Token e App Secret nunca voltam nem em rastro de últimos dígitos —
      // diferente da Evolution GO, o Access Token da Cloud API sozinho já
      // fala pelo número da empresa inteira, sem instância nenhuma no meio.
      cloudApiAccessTokenDefinida: Boolean(cloudApiAccessTokenCifrada),
      cloudApiAppSecretDefinida: Boolean(cloudApiAppSecretCifrada),
    };
  }
}
