import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import type {
  GeocodificacaoLoteBody,
  GeocodificacaoLoteSituacao,
} from '@plataforma/contracts';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { ClienteAlteracoesService } from '../clientes/cliente-alteracoes.service';
import {
  FILTRO_COORDENADA_VAZIA,
  GeocodificacaoService,
  textoDoEndereco,
  type RespostaGeo,
} from './geocodificacao.service';

/** Folga entre consultas: o Google aceita 50 por segundo, aqui ~10. */
const INTERVALO_MS = 100;
/** Falhas seguidas que encerram o lote: o serviço está fora. */
const MAX_FALHAS_SEGUIDAS = 10;

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

const SITUACAO_VAZIA: GeocodificacaoLoteSituacao = {
  rodando: false,
  iniciadoEm: null,
  concluidoEm: null,
  total: 0,
  processados: 0,
  encontrados: 0,
  naoEncontrados: 0,
  erros: 0,
  erro: null,
};

/**
 * Onde o lote procura: cliente ativo, sem coordenada (vazia ou 0/0) e com rua, município e
 * UF. Sem `incluirNaoEncontrados`, só quem o Google ainda não consultou.
 */
export function filtroPendentes(
  empresaId: string,
  incluirNaoEncontrados: boolean,
) {
  return {
    empresaId,
    deletedAt: null,
    ativo: true,
    OR: FILTRO_COORDENADA_VAZIA,
    AND: [
      { endereco: { not: null } },
      { endereco: { not: '' } },
      { municipio: { not: null } },
      { municipio: { not: '' } },
      { uf: { not: null } },
      { uf: { not: '' } },
    ],
    ...(incluirNaoEncontrados ? {} : { coordenadasConsultadasEm: null }),
  };
}

/**
 * Lead aberto, sem coordenada, com município e UF. Diferente do cliente, a rua
 * não é exigida: sem ela (quase sempre MEI da Receita) o lead recebe a
 * coordenada aproximada do bairro ou da cidade, marcada como tal — para ver a
 * região no mapa (decisão do usuário, 21/11/2026).
 */
export function filtroLeadsPendentes(
  empresaId: string,
  incluirNaoEncontrados: boolean,
) {
  return {
    empresaId,
    situacao: { in: ['novo' as const, 'em_atendimento' as const] },
    OR: FILTRO_COORDENADA_VAZIA,
    AND: [
      { municipio: { not: null } },
      { municipio: { not: '' } },
      { uf: { not: null } },
      { uf: { not: '' } },
    ],
    ...(incluirNaoEncontrados ? {} : { coordenadasConsultadasEm: null }),
  };
}

type ItemLote = {
  tipo: 'cliente' | 'lead';
  id: string;
  endereco: string | null;
  bairro: string | null;
  municipio: string | null;
  uf: string | null;
  cep: string | null;
  latitude: number | null;
  longitude: number | null;
};

const SELECT_ENDERECO = {
  id: true,
  endereco: true,
  bairro: true,
  municipio: true,
  uf: true,
  cep: true,
  latitude: true,
  longitude: true,
} as const;

/**
 * Lote dos clientes sem coordenadas (botão da tela Administração >
 * Geolocalização). Corre em segundo plano e a tela acompanha pela situação.
 *
 * O andamento fica em memória, um por empresa: se a API reiniciar no meio, o
 * lote para e a tela volta a mostrar os pendentes — quem já foi consultado
 * ficou marcado e não é cobrado de novo.
 *
 * Coordenada achada entra pela fila de alterações com origem `geocodificacao`,
 * aplicada direto (decisão de 16/11/2026: é preenchimento de campo vazio, e
 * vai ao ERP como qualquer alteração).
 */
@Injectable()
export class GeocodificacaoLoteService {
  private readonly logger = new Logger(GeocodificacaoLoteService.name);
  private readonly situacoes = new Map<string, GeocodificacaoLoteSituacao>();
  /** Entre o clique e o lote começar (a primeira consulta é feita antes). */
  private readonly iniciando = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly geo: GeocodificacaoService,
    private readonly alteracoes: ClienteAlteracoesService,
  ) {}

  situacao(empresaId: string): GeocodificacaoLoteSituacao {
    return this.situacoes.get(empresaId) ?? SITUACAO_VAZIA;
  }

  /** Quantos o lote pegaria e quantos o Google já não achou. */
  async contagem(empresaId: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const [pendentes, comNaoEncontrados, leadsPendentes, leadsComNao] =
        await Promise.all([
          tx.cliente.count({ where: filtroPendentes(empresaId, false) }),
          tx.cliente.count({ where: filtroPendentes(empresaId, true) }),
          tx.lead.count({ where: filtroLeadsPendentes(empresaId, false) }),
          tx.lead.count({ where: filtroLeadsPendentes(empresaId, true) }),
        ]);
      return {
        pendentes,
        naoEncontrados: comNaoEncontrados - pendentes,
        leadsPendentes,
        leadsNaoEncontrados: leadsComNao - leadsPendentes,
      };
    });
  }

  async iniciar(
    empresaId: string,
    user: AuthenticatedUser,
    body: GeocodificacaoLoteBody,
  ): Promise<GeocodificacaoLoteSituacao> {
    if (this.situacao(empresaId).rodando || this.iniciando.has(empresaId)) {
      throw new ConflictException('O lote de coordenadas já está rodando');
    }
    this.iniciando.add(empresaId);
    try {
      return await this.preparar(empresaId, user, body);
    } finally {
      this.iniciando.delete(empresaId);
    }
  }

  private async preparar(
    empresaId: string,
    user: AuthenticatedUser,
    body: GeocodificacaoLoteBody,
  ): Promise<GeocodificacaoLoteSituacao> {
    const cfg = await this.geo.config(empresaId);
    if (!this.geo.habilitado(cfg)) {
      throw new ConflictException(
        'Geolocalização desabilitada (ou o Google sem chave). Configure e salve antes de rodar o lote.',
      );
    }

    // Clientes primeiro; os leads abertos completam o limite da execução.
    const itens = await this.prisma.withTenant(empresaId, async (tx) => {
      const clientes = await tx.cliente.findMany({
        where: filtroPendentes(empresaId, body.incluirNaoEncontrados),
        orderBy: { razaoSocial: 'asc' },
        take: cfg.loteLimite,
        select: SELECT_ENDERECO,
      });
      const resta = cfg.loteLimite - clientes.length;
      const leads =
        resta > 0
          ? await tx.lead.findMany({
              where: filtroLeadsPendentes(
                empresaId,
                body.incluirNaoEncontrados,
              ),
              orderBy: { createdAt: 'desc' },
              take: resta,
              select: SELECT_ENDERECO,
            })
          : [];
      return [
        ...clientes.map((c) => ({ ...c, tipo: 'cliente' as const })),
        ...leads.map((l) => ({ ...l, tipo: 'lead' as const })),
      ] satisfies ItemLote[];
    });

    // A primeira consulta sai já, antes de responder: chave recusada, projeto
    // sem faturamento ou restrição errada valem para todos, e é melhor o
    // clique receber o motivo do que ver um lote que "começou" e parou no 1.
    // A resposta é reaproveitada no lote — o primeiro não é cobrado de novo.
    const primeiro = itens.find((i) => textoDoEndereco(i));
    let primeiraResposta: RespostaGeo | null = null;
    if (primeiro) {
      primeiraResposta = await this.geo.consultar(cfg, primeiro);
      if (primeiraResposta.tipo === 'erro' && primeiraResposta.fatal) {
        throw new BadGatewayException(
          `A consulta foi recusada: ${primeiraResposta.mensagem}`,
        );
      }
    }

    const situacao: GeocodificacaoLoteSituacao = {
      ...SITUACAO_VAZIA,
      rodando: true,
      iniciadoEm: new Date().toISOString(),
      total: itens.length,
    };
    this.situacoes.set(empresaId, situacao);

    // Sem await: a requisição volta na hora e a tela acompanha.
    const prontas = new Map<string, RespostaGeo>();
    if (primeiro && primeiraResposta)
      prontas.set(primeiro.id, primeiraResposta);
    void this.executar(empresaId, user.id, cfg, itens, situacao, prontas);
    return situacao;
  }

  /**
   * Coordenadas dos leads que uma coleta da Prospecção acabou de importar,
   * sem ninguém clicar no lote. Respeita o liga/desliga e o limite por
   * execução de Administração > Geolocalização; o que passar do limite, ou
   * chegar com outro lote rodando, fica para o botão do lote. Nunca lança:
   * a coleta já terminou e não pode virar erro por causa do mapa.
   */
  async coordenadasDaColeta(
    empresaId: string,
    autorId: string,
    coletaId: string,
  ) {
    try {
      if (this.situacao(empresaId).rodando || this.iniciando.has(empresaId))
        return;
      const cfg = await this.geo.config(empresaId);
      if (!this.geo.habilitado(cfg)) return;
      const leads = await this.prisma.withTenant(empresaId, (tx) =>
        tx.lead.findMany({
          where: { ...filtroLeadsPendentes(empresaId, false), coletaId },
          orderBy: { createdAt: 'asc' },
          take: cfg.loteLimite,
          select: SELECT_ENDERECO,
        }),
      );
      if (leads.length === 0) return;
      const situacao: GeocodificacaoLoteSituacao = {
        ...SITUACAO_VAZIA,
        rodando: true,
        iniciadoEm: new Date().toISOString(),
        total: leads.length,
      };
      this.situacoes.set(empresaId, situacao);
      await this.executar(
        empresaId,
        autorId,
        cfg,
        leads.map((l) => ({ ...l, tipo: 'lead' as const })),
        situacao,
        new Map(),
      );
    } catch (erro) {
      this.logger.warn(
        `Coordenadas da coleta ${coletaId} não consultadas: ${(erro as Error).message}`,
      );
    }
  }

  private async executar(
    empresaId: string,
    autorId: string,
    cfg: Awaited<ReturnType<GeocodificacaoService['config']>>,
    itens: ItemLote[],
    s: GeocodificacaoLoteSituacao,
    prontas: Map<string, RespostaGeo>,
  ) {
    let falhasSeguidas = 0;
    // Uma consulta aproximada por bairro: os MEIs de um bairro dividem o ponto.
    const aproximadas = new Map<string, RespostaGeo>();
    try {
      for (const item of itens) {
        const temRua = !!textoDoEndereco(item);
        if (!temRua && item.tipo === 'cliente') {
          s.processados++;
          continue;
        }
        let r: RespostaGeo = temRua
          ? (prontas.get(item.id) ?? (await this.geo.consultar(cfg, item)))
          : { tipo: 'nao_encontrado', enderecoFormatado: null, precisao: null };
        // Lead sem rua, ou com rua que o serviço não achou: o bairro/cidade.
        let aproximada = false;
        if (item.tipo === 'lead' && r.tipo === 'nao_encontrado') {
          const chave = [item.bairro, item.municipio, item.uf]
            .map((v) => (v ?? '').trim().toUpperCase())
            .join('|');
          let a = aproximadas.get(chave);
          if (!a) {
            a = await this.geo.consultarAproximado(cfg, item);
            if (a.tipo !== 'erro') aproximadas.set(chave, a);
          }
          // Bairro que o serviço não conhece ("VIVARE"): vale o centro da cidade.
          if (a.tipo === 'nao_encontrado' && (item.bairro ?? '').trim()) {
            const chaveCidade = `|${chave.split('|').slice(1).join('|')}`;
            let c = aproximadas.get(chaveCidade);
            if (!c) {
              c = await this.geo.consultarAproximado(cfg, {
                municipio: item.municipio,
                uf: item.uf,
              });
              if (c.tipo !== 'erro') aproximadas.set(chaveCidade, c);
            }
            a = c;
          }
          if (a.tipo !== 'nao_encontrado') {
            r = a;
            aproximada = a.tipo === 'encontrado';
          }
        }
        if (r.tipo === 'erro') {
          s.erros++;
          s.processados++;
          falhasSeguidas++;
          if (r.fatal || falhasSeguidas >= MAX_FALHAS_SEGUIDAS) {
            s.erro = r.mensagem;
            break;
          }
          await dormir(INTERVALO_MS);
          continue;
        }
        falhasSeguidas = 0;
        const final = r;
        try {
          await this.prisma.withTenant(empresaId, async (tx) => {
            // Lead não vai ao ERP nem tem fila de alterações: grava direto.
            if (item.tipo === 'lead') {
              await tx.lead.update({
                where: { id: item.id },
                data: {
                  ...(final.tipo === 'encontrado'
                    ? {
                        latitude: final.latitude,
                        longitude: final.longitude,
                        coordenadaAproximada: aproximada,
                      }
                    : {}),
                  coordenadasConsultadasEm: new Date(),
                },
              });
              return;
            }
            const r = final;
            if (r.tipo === 'encontrado') {
              await this.alteracoes.registrar(tx, {
                empresaId,
                clienteId: item.id,
                atual: item,
                input: { latitude: r.latitude, longitude: r.longitude },
                origem: 'geocodificacao',
                autorId,
                aplicarDireto: true,
                justificativa: r.enderecoFormatado
                  ? `Google: ${r.enderecoFormatado}`
                  : null,
                registrarNaAgenda: false,
              });
            }
            await tx.cliente.update({
              where: { id: item.id },
              data: { coordenadasConsultadasEm: new Date() },
            });
          });
          if (final.tipo === 'encontrado') s.encontrados++;
          else s.naoEncontrados++;
        } catch (erro) {
          s.erros++;
          this.logger.warn(
            `Coordenadas do ${item.tipo} ${item.id} não gravadas: ${(erro as Error).message}`,
          );
        }
        s.processados++;
        await dormir(INTERVALO_MS);
      }
    } catch (erro) {
      s.erro = (erro as Error).message;
      this.logger.error(`Lote de coordenadas parou: ${s.erro}`);
    } finally {
      s.rodando = false;
      s.concluidoEm = new Date().toISOString();
    }
  }
}
