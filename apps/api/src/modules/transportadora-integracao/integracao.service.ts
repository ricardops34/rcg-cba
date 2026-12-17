import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  RECURSOS_COM_ACESSO,
  RECURSOS_RECEBIDOS,
  type AvisoRecebido,
  type FreteCotacao,
  type FreteCotar,
  type FreteOrcamento,
  type NotaColeta,
  type NotaEnviarTransportadora,
  type NotaTransportadora,
  type TipoAvisoTransportadora,
  type TransportadoraIntegracao,
  type TransportadoraIntegracaoUpdate,
} from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { urlDoSistema } from '../../common/mail/email-acesso';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ServicosExternosService } from '../../common/servicos-externos/servicos-externos.service';
import { NotasSaidaService } from '../notas-saida/notas-saida.service';
import { extrairNfe, type NfeDados } from '../notas-saida/nfe-xml';
import { OrcamentosService } from '../orcamentos/orcamentos.service';
import { cifrarParametro } from '../parametros/parametros-cripto';
import { normalizar, raizCnpj } from '../rastreio/entrega';
import { abrirSenha, lerIntegracao } from '../rastreio/transportadora-acesso';
import { hashDoToken } from './avisos.service';
import {
  cotar,
  enviarNota,
  pedirColeta,
  type AcessoSswServicos,
} from './ssw-servicos';

const digitos = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '');

type ServicoDaNota = 'coleta' | 'envio';

@Injectable()
export class TransportadoraIntegracaoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly enderecos: ServicosExternosService,
    private readonly orcamentos: OrcamentosService,
    private readonly notas: NotasSaidaService,
  ) {}

  // ----------------------------------------------------------- configuração

  async obter(
    empresaId: string,
    id: string,
  ): Promise<TransportadoraIntegracao> {
    const t = await this.prisma.withTenant(empresaId, (tx) =>
      tx.transportadora.findFirst({
        where: { id, empresaId, deletedAt: null },
      }),
    );
    if (!t) throw new NotFoundException('Transportadora não encontrada');
    const recebidos = (t.avisosRecebidos ?? {}) as Partial<
      Record<TipoAvisoTransportadora, AvisoRecebido>
    >;
    const token = abrirSenha(t.avisoTokenCifrado);
    const base = `${urlDoSistema() ?? ''}/api/v1/transportadora-avisos/${token}`;
    return {
      config: lerIntegracao(t.integracao),
      temAcessoSenha: !!t.acessoSenhaCifrada,
      temRastreioSenha: !!t.rastreioSenhaCifrada,
      enderecos: token
        ? {
            ocorrencias: `${base}/ocorrencias`,
            cte: `${base}/cte`,
            faturas: `${base}/faturas`,
          }
        : null,
      recebidos: {
        ocorrencias: recebidos.ocorrencias ?? null,
        cte: recebidos.cte ?? null,
        faturas: recebidos.faturas ?? null,
      },
    };
  }

  async salvar(
    empresaId: string,
    usuarioId: string,
    id: string,
    dto: TransportadoraIntegracaoUpdate,
  ) {
    const { acessoSenha, rastreioSenha, ...config } = dto;
    const atual = await this.obter(empresaId, id);
    const temSenha =
      acessoSenha === undefined ? atual.temAcessoSenha : !!acessoSenha;
    if (
      RECURSOS_COM_ACESSO.some((r) => config[r]) &&
      !(config.dominio && config.usuario && temSenha)
    ) {
      throw new BadRequestException(
        'Cotação, coleta e envio de notas precisam do domínio, do usuário e da senha que a transportadora fornece',
      );
    }
    // O endereço nasce com o primeiro recebimento ligado.
    const gerar = !atual.enderecos && RECURSOS_RECEBIDOS.some((r) => config[r]);
    await this.prisma.withTenant(empresaId, (tx) =>
      tx.transportadora.updateMany({
        where: { id, empresaId, deletedAt: null },
        data: {
          integracao: config,
          updatedBy: usuarioId,
          ...(acessoSenha !== undefined
            ? {
                acessoSenhaCifrada: acessoSenha
                  ? cifrarParametro(acessoSenha)
                  : null,
              }
            : {}),
          ...(rastreioSenha !== undefined
            ? {
                rastreioSenhaCifrada: rastreioSenha
                  ? cifrarParametro(rastreioSenha)
                  : null,
              }
            : {}),
          ...(gerar ? novoToken(empresaId) : {}),
        },
      }),
    );
    return this.obter(empresaId, id);
  }

  /** Troca o endereço: o anterior para de funcionar na hora. */
  async trocarEndereco(empresaId: string, usuarioId: string, id: string) {
    const { count } = await this.prisma.withTenant(empresaId, (tx) =>
      tx.transportadora.updateMany({
        where: { id, empresaId, deletedAt: null },
        data: { ...novoToken(empresaId), updatedBy: usuarioId },
      }),
    );
    if (!count) throw new NotFoundException('Transportadora não encontrada');
    return this.obter(empresaId, id);
  }

  // ---------------------------------------------------------------- cotação

  private async comCotacao(empresaId: string) {
    const linhas = await this.prisma.withTenant(empresaId, (tx) =>
      tx.transportadora.findMany({
        where: {
          empresaId,
          deletedAt: null,
          ativo: true,
          integracao: { path: ['cotarFrete'], equals: true },
        },
        select: {
          id: true,
          nome: true,
          integracao: true,
          acessoSenhaCifrada: true,
        },
        orderBy: { nome: 'asc' },
      }),
    );
    return linhas;
  }

  /** De onde a cotação parte; quem não abre o orçamento não chega aqui. */
  async frete(
    empresaId: string,
    user: AuthenticatedUser,
    orcamentoId: string,
  ): Promise<FreteOrcamento> {
    const orc = await this.orcamentos.findOne(empresaId, user, orcamentoId);
    const transportadoras = await this.comCotacao(empresaId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const itens = await tx.orcamentoItem.findMany({
        where: { empresaId, orcamentoId },
        select: {
          quantidade: true,
          produto: { select: { peso: true, pesoBruto: true } },
        },
      });
      const cliente = orc.clienteId
        ? await tx.cliente.findFirst({
            where: { id: orc.clienteId, empresaId },
            select: { cep: true },
          })
        : null;
      const cep = digitos(cliente?.cep);
      const pesos = itens.map((i) => ({
        unitario: i.produto.pesoBruto || i.produto.peso || 0,
        quantidade: i.quantidade,
      }));
      const total = pesos.reduce((s, p) => s + p.unitario * p.quantidade, 0);
      return {
        transportadoras: transportadoras.map(({ id, nome }) => ({ id, nome })),
        cepDestino: cep.length === 8 ? cep : null,
        valor: orc.vlrTotal,
        pesoKg: Math.round(total * 1000) / 1000,
        produtosSemPeso: pesos.filter((p) => !p.unitario).length,
      };
    });
  }

  async cotar(
    empresaId: string,
    user: AuthenticatedUser,
    orcamentoId: string,
    carga: FreteCotar,
  ): Promise<FreteCotacao[]> {
    const orc = await this.orcamentos.findOne(empresaId, user, orcamentoId);
    const transportadoras = await this.comCotacao(empresaId);
    if (!transportadoras.length) {
      throw new ConflictException(
        'Nenhuma transportadora está com a cotação de frete ligada',
      );
    }
    const empresa = await this.prisma.empresa.findUniqueOrThrow({
      where: { id: empresaId },
      select: { cnpj: true, cep: true },
    });
    const cepOrigem = digitos(empresa.cep);
    if (cepOrigem.length !== 8) {
      throw new ConflictException(
        'Cadastre o CEP da empresa para cotar o frete',
      );
    }
    const cnpjDestinatario = orc.clienteId
      ? await this.prisma
          .withTenant(empresaId, (tx) =>
            tx.cliente.findFirst({
              where: { id: orc.clienteId!, empresaId },
              select: { cnpjCpf: true },
            }),
          )
          .then((c) => c?.cnpjCpf ?? null)
      : null;
    const url = await this.enderecos.url('SSW_COTACAO');
    return Promise.all(
      transportadoras.map(async (t) => ({
        transportadoraId: t.id,
        nome: t.nome,
        ...(await cotar(url, acessoDe(t), {
          ...carga,
          cnpjPagador: empresa.cnpj,
          cepOrigem,
          cnpjDestinatario,
        })),
      })),
    );
  }

  // ------------------------------------------------- coleta e envio da nota

  /** A nota (no escopo de quem pede), a transportadora dela e o XML. */
  private async daNota(
    empresaId: string,
    user: AuthenticatedUser,
    notaId: string,
  ) {
    const nota = await this.notas.findOne(empresaId, user, notaId);
    const raiz = raizCnpj(nota.transportadoraDocumento);
    const nome = normalizar(nota.transportadoraNome);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const candidatas =
        raiz || nome
          ? await tx.transportadora.findMany({
              where: {
                empresaId,
                deletedAt: null,
                ativo: true,
                NOT: { acessoSenhaCifrada: null },
              },
              select: {
                id: true,
                nome: true,
                cnpjCpf: true,
                integracao: true,
                acessoSenhaCifrada: true,
              },
            })
          : [];
      const transportadora =
        candidatas.find((t) =>
          raiz ? raizCnpj(t.cnpjCpf) === raiz : normalizar(t.nome) === nome,
        ) ?? null;
      const config = lerIntegracao(transportadora?.integracao);
      const xml =
        config.pedirColeta || config.enviarNotas
          ? await tx.notaSaidaXml.findUnique({
              where: { notaSaidaId: nota.id },
              select: { conteudo: true },
            })
          : null;
      let nfe: NfeDados | null = null;
      try {
        nfe = xml && extrairNfe(xml.conteudo);
      } catch {
        // XML ilegível: os dois serviços ficam indisponíveis para a nota.
      }
      const valida =
        !!nfe &&
        nota.ativo &&
        (!nota.situacaoNfe || nota.situacaoNfe === 'autorizada') &&
        nota.entregaSituacao !== 'entregue';
      return { nota, transportadora, config, nfe, valida };
    });
  }

  async transportadoraDaNota(
    empresaId: string,
    user: AuthenticatedUser,
    notaId: string,
  ): Promise<NotaTransportadora> {
    const d = await this.daNota(empresaId, user, notaId);
    const { nota, config, nfe, valida } = d;
    return {
      transportadora:
        config.pedirColeta || config.enviarNotas
          ? (d.transportadora?.nome ?? null)
          : null,
      podePedirColeta: valida && config.pedirColeta,
      podeEnviarNota: valida && config.enviarNotas,
      volumes: nfe?.transporte.quantidade ?? null,
      pesoKg: nfe?.transporte.pesoBruto ?? null,
      coletaPedidaEm: nota.coletaPedidaEm?.toISOString() ?? null,
      coletaNumero: nota.coletaNumero,
      envioEm: nota.envioTransportadoraEm?.toISOString() ?? null,
      envioProtocolo: nota.envioTransportadoraProtocolo,
    };
  }

  async coleta(
    empresaId: string,
    user: AuthenticatedUser,
    notaId: string,
    pedido: NotaColeta,
  ) {
    const url = await this.enderecos.url('SSW_COLETA');
    await this.executar(empresaId, user, notaId, 'coleta', pedido, (a, nfe) =>
      pedirColeta(url, a, nfe, pedido).then((r) =>
        r.ok ? { ok: true as const, numero: r.numero } : r,
      ),
    );
    return this.transportadoraDaNota(empresaId, user, notaId);
  }

  async enviar(
    empresaId: string,
    user: AuthenticatedUser,
    notaId: string,
    carga: NotaEnviarTransportadora,
  ) {
    const urls = {
      token: await this.enderecos.url('SSW_TOKEN'),
      notas: await this.enderecos.url('SSW_NOTAS'),
    };
    await this.executar(empresaId, user, notaId, 'envio', carga, (a, nfe) =>
      enviarNota(urls, a, nfe, carga).then((r) =>
        r.ok ? { ok: true as const, numero: r.protocolo } : r,
      ),
    );
    return this.transportadoraDaNota(empresaId, user, notaId);
  }

  /**
   * Marca antes de chamar: dois cliques, ou duas pessoas, não pedem duas
   * coletas. Recusada, desmarca. Se a resposta se perdeu, a marca fica, porque
   * a transportadora pode ter recebido; repetir passa a ser decisão da pessoa.
   */
  private async executar(
    empresaId: string,
    user: AuthenticatedUser,
    notaId: string,
    servico: ServicoDaNota,
    { repetir }: { repetir?: boolean },
    chamar: (
      acesso: AcessoSswServicos,
      nfe: NfeDados,
    ) => Promise<
      | { ok: true; numero: string | null }
      | { ok: false; motivo: string; duvida?: boolean }
    >,
  ) {
    const d = await this.daNota(empresaId, user, notaId);
    const ligado =
      servico === 'coleta' ? d.config.pedirColeta : d.config.enviarNotas;
    if (!d.transportadora || !ligado) {
      throw new ConflictException(
        'A transportadora desta nota não está com este serviço ligado',
      );
    }
    if (!d.valida || !d.nfe) {
      throw new ConflictException(
        'A nota precisa do XML autorizado, estar ativa e ainda não entregue',
      );
    }
    const dados = (em: Date | null, numero: string | null) =>
      servico === 'coleta'
        ? { coletaPedidaEm: em, coletaNumero: numero }
        : { envioTransportadoraEm: em, envioTransportadoraProtocolo: numero };
    const antes =
      servico === 'coleta'
        ? { em: d.nota.coletaPedidaEm, numero: d.nota.coletaNumero }
        : {
            em: d.nota.envioTransportadoraEm,
            numero: d.nota.envioTransportadoraProtocolo,
          };
    const agora = new Date();
    const gravar = (
      data: ReturnType<typeof dados>,
      seEstiver: Date | null = agora,
    ) =>
      this.prisma.withTenant(empresaId, (tx) =>
        tx.notaSaida.updateMany({
          where: {
            id: notaId,
            empresaId,
            ...(servico === 'coleta'
              ? { coletaPedidaEm: seEstiver }
              : { envioTransportadoraEm: seEstiver }),
          },
          data,
        }),
      );
    const marcada =
      antes.em && !repetir
        ? 0
        : (await gravar(dados(agora, null), antes.em)).count;
    if (!marcada) {
      throw new ConflictException(
        servico === 'coleta'
          ? 'A coleta desta nota já foi pedida'
          : 'Esta nota já foi enviada à transportadora',
      );
    }
    const r = await chamar(acessoDe(d.transportadora), d.nfe);
    if (r.ok) {
      await gravar(dados(agora, r.numero));
      return;
    }
    if (r.duvida) {
      throw new ConflictException(
        `${r.motivo}. Não dá para saber se a transportadora recebeu: confirme com ela antes de repetir.`,
      );
    }
    await gravar(dados(antes.em, antes.numero));
    throw new ConflictException(r.motivo);
  }
}

function novoToken(empresaId: string) {
  const token = `${empresaId}.${randomBytes(32).toString('base64url')}`;
  return {
    avisoTokenHash: hashDoToken(token),
    avisoTokenCifrado: cifrarParametro(token),
  };
}

function acessoDe(t: {
  integracao: unknown;
  acessoSenhaCifrada: string | null;
}): AcessoSswServicos {
  const { dominio, usuario, mercadoria } = lerIntegracao(t.integracao);
  return {
    dominio,
    usuario,
    mercadoria,
    senha: abrirSenha(t.acessoSenhaCifrada) ?? '',
  };
}
