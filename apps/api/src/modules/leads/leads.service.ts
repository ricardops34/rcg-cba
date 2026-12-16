import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Lead, Prisma } from '@prisma/client';
import {
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import {
  avancarEtapaLead,
  registrarEventoLead,
  registrarTrocaEtapaLead,
} from './registrar-evento-lead';
import { HORARIO_TIMEZONE } from '../../common/horario/horario-trabalho';
import {
  cadenciaAposContato,
  lerPassos,
  SEM_CADENCIA,
  type ResultadoCadencia,
} from './cadencia-lead';
import { fichaDaReceita } from './ficha-da-receita';
import {
  ProspeccaoService,
  enderecoDaEmpresa,
  type EmpresaReceita,
} from './prospeccao.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import { resolverEscopoVendedores } from '../../common/escopo/escopo-vendedores';
import { registrarNotificacao } from '../notificacoes/registrar-notificacao';
import { GeocodificacaoService } from '../geocodificacao/geocodificacao.service';
import {
  LEAD_CONTATO_CANAL_LABEL,
  LEAD_CONTATO_RESULTADO_LABEL,
  LEAD_EVENTO_LABEL,
  type LeadAnotacao,
  type LeadAtualizar,
  type LeadContatoRegistrar,
  type LeadProximoPasso,
  type LeadContexto,
  type LeadDistribuir,
  type LeadFiltrosOpcoes,
  type LeadMapaQuery,
  type LeadMapaResultado,
  type LeadReceita,
  type LeadQuery,
} from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

const CAMPOS_ENDERECO_LEAD = [
  'endereco',
  'bairro',
  'municipio',
  'uf',
  'cep',
  'latitude',
  'longitude',
] as const;

/** Identificação e contato que o PATCH ajusta (07/12/2026). */
const CAMPOS_CADASTRO_LEAD = [
  'nome',
  'empresaInformada',
  'interesse',
  'telefone',
  'telefone2',
  'email',
  'temperatura',
] as const;

/** "a, b ,c" → ["a","b","c"]. */
const lista = (v?: string) =>
  (v ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * Filtros comuns à tela de Leads e ao Mapa de Leads: vendedor (ou fila), MEI,
 * assumido, UF, municípios e CNAEs do principal (pelo começo do código).
 */
export function filtrosLead(q: {
  vendedorId?: string;
  vendedorIds?: string[];
  mei?: 'sim' | 'nao';
  assumido?: 'sim' | 'nao';
  uf?: string;
  municipio?: string;
  cnae?: string;
}): Prisma.LeadWhereInput {
  const municipios = lista(q.municipio);
  const cnaes = lista(q.cnae);
  // "fila" = sem vendedor; com vendedores junto, é um ou outro.
  const pedidos = [
    ...new Set([
      ...(q.vendedorIds ?? []),
      ...(q.vendedorId ? [q.vendedorId] : []),
    ]),
  ];
  const reais = pedidos.filter((v) => v !== 'fila');
  const fila = pedidos.includes('fila');
  const porVendedor: Prisma.LeadWhereInput | null = !pedidos.length
    ? null
    : fila && reais.length
      ? { OR: [{ vendedorId: null }, { vendedorId: { in: reais } }] }
      : fila
        ? { vendedorId: null }
        : { vendedorId: { in: reais } };
  return {
    ...(porVendedor ? { AND: [porVendedor] } : {}),
    ...(q.mei ? { mei: q.mei === 'sim' } : {}),
    ...(q.assumido
      ? { assumidoEm: q.assumido === 'sim' ? { not: null } : null }
      : {}),
    ...(q.uf ? { uf: q.uf } : {}),
    ...(municipios.length
      ? {
          OR: municipios.map((m) => ({
            municipio: { equals: m, mode: 'insensitive' as const },
          })),
        }
      : {}),
    ...(cnaes.length
      ? {
          cnaes: {
            some: {
              principal: true,
              OR: cnaes.map((c) => ({ codigo: { startsWith: c } })),
            },
          },
        }
      : {}),
  };
}

const INCLUI_ETIQUETAS = {
  select: { etiqueta: { select: { id: true, nome: true, cor: true } } },
  orderBy: { etiqueta: { nome: 'asc' as const } },
};

const ABERTOS = { in: ['novo' as const, 'em_atendimento' as const] };

/** Fim do dia de hoje no fuso da operação (filtro "próximo passo hoje"). */
function fimDeHoje(agora = new Date()) {
  const dia = new Intl.DateTimeFormat('en-CA', {
    timeZone: HORARIO_TIMEZONE,
  }).format(agora);
  const offset =
    new Intl.DateTimeFormat('en-US', {
      timeZone: HORARIO_TIMEZONE,
      timeZoneName: 'longOffset',
    })
      .formatToParts(agora)
      .find((p) => p.type === 'timeZoneName')
      ?.value.replace('GMT', '') || 'Z';
  return new Date(`${dia}T23:59:59.999${offset}`);
}

/** Filtros do trabalho do lead: etapa e próximo passo (só abertos). */
function filtrosTrabalho(q: {
  situacao?: string;
  etapa?: string;
  proximoPasso?: 'atrasado' | 'hoje' | 'sem';
  etiquetaId?: string;
}): Prisma.LeadWhereInput[] {
  const f: Prisma.LeadWhereInput[] = [];
  if (q.etiquetaId)
    f.push({ etiquetas: { some: { etiquetaId: q.etiquetaId } } });
  if (q.etapa) {
    f.push({ etapa: q.etapa as Prisma.LeadWhereInput['etapa'] });
    if (!q.situacao) f.push({ situacao: ABERTOS });
  }
  if (q.proximoPasso) {
    const agora = new Date();
    f.push({ situacao: ABERTOS });
    f.push(
      q.proximoPasso === 'atrasado'
        ? { proximoPassoEm: { lt: agora } }
        : q.proximoPasso === 'hoje'
          ? { proximoPassoEm: { gte: agora, lte: fimDeHoje(agora) } }
          : { proximoPassoEm: null },
    );
  }
  return f;
}

const TIPO_PASSO_LABEL: Record<string, string> = {
  ligacao: 'Ligar',
  reuniao: 'Reunião',
  email: 'E-mail',
  visita: 'Visita',
  tarefa: 'Tarefa',
  retorno_whatsapp: 'WhatsApp',
};

const dataHoraBr = (d: Date) =>
  d.toLocaleString('pt-BR', {
    timeZone: HORARIO_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

const passoTexto = (p: { em: Date; tipo: string; descricao?: string | null }) =>
  `${TIPO_PASSO_LABEL[p.tipo] ?? p.tipo} em ${dataHoraBr(p.em)}${p.descricao ? ` — ${p.descricao}` : ''}`;

/** Pontos no Mapa de Leads; o resto fica na contagem. */
const LIMITE_MAPA = 5000;

/** "12.345.678/0001-90". */
const cnpjFormatado = (d: string) =>
  d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

/** Campos que, preenchidos ou corrigidos, contam como "dados completados" (o CNPJ tem evento próprio). */
const CAMPOS_DADOS_LEAD = [
  ...CAMPOS_CADASTRO_LEAD,
  'endereco',
  'bairro',
  'municipio',
  'uf',
  'cep',
] as const;

const ROTULO_CAMPO_LEAD: Record<(typeof CAMPOS_DADOS_LEAD)[number], string> = {
  nome: 'nome',
  empresaInformada: 'empresa',
  interesse: 'interesse',
  telefone: 'telefone',
  telefone2: 'telefone 2',
  email: 'e-mail',
  temperatura: 'temperatura',
  endereco: 'endereço',
  bairro: 'bairro',
  municipio: 'município',
  uf: 'UF',
  cep: 'CEP',
};

/**
 * Leads captados pela IA no número institucional.
 *
 * Quem capta é o bot; quem distribui é a supervisão. Este serviço é o lado da
 * distribuição — a captação está em `WhatsappTriagemService.registrarLead`.
 */
@Injectable()
export class LeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly geo: GeocodificacaoService,
    private readonly prospeccao: ProspeccaoService,
  ) {}

  /**
   * O recorte aqui é **diferente** do resto do sistema, e de propósito.
   *
   * Lead não tem carteira: ele é anterior ao cliente. Quem tem equipe vê a fila
   * inteira, porque distribuir é o trabalho dele; quem não tem vê só o que lhe
   * foi entregue. Aplicar o escopo de carteira esconderia da supervisão
   * justamente os leads sem dono, que são todos os que importam.
   */
  async listar(empresaId: string, user: AuthenticatedUser, query: LeadQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const distribui = await this.distribui(tx, empresaId, user, escopo);

      const where = {
        empresaId,
        ...(query.situacao ? { situacao: query.situacao } : {}),
        ...(query.temperatura ? { temperatura: query.temperatura } : {}),
        ...(query.origem ? { origem: query.origem } : {}),
        ...(query.search
          ? {
              OR: [
                {
                  nome: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  empresaInformada: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  interesse: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  razaoSocial: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  nomeFantasia: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                // CNPJ: busca pelos dígitos, a partir de 4 (com pontuação ou não).
                ...(query.search.replace(/\D/g, '').length >= 4
                  ? [{ cnpj: { contains: query.search.replace(/\D/g, '') } }]
                  : []),
              ],
            }
          : {}),
        ...(distribui ? {} : { vendedorId: { in: escopo ?? [] } }),
        AND: [filtrosLead(query), ...filtrosTrabalho(query)],
      };

      const [linhas, total] = await Promise.all([
        tx.lead.findMany({
          where,
          // O retorno bruto da Receita fica fora da listagem (é grande); o
          // CNAE principal vem junto para a tela.
          omit: { dadosReceita: true },
          include: {
            cnaes: {
              where: { principal: true },
              select: { codigo: true, descricao: true },
              take: 1,
            },
            etiquetas: INCLUI_ETIQUETAS,
          },
          ...paginationToSkipTake(query),
          // Quente primeiro, e dentro de cada temperatura o mais antigo antes:
          // lead esfria esperando, e o que está há mais tempo na fila é o que
          // corre mais risco.
          orderBy: [{ temperatura: 'asc' }, { createdAt: 'asc' }],
        }),
        tx.lead.count({ where }),
      ]);

      const vendedorIds = [
        ...new Set(
          linhas.map((l) => l.vendedorId).filter((v): v is string => !!v),
        ),
      ];
      const vendedores = vendedorIds.length
        ? await tx.vendedor.findMany({
            where: { empresaId, id: { in: vendedorIds } },
            select: { id: true, nome: true, nomeReduzido: true },
          })
        : [];
      const nomePorId = new Map(
        vendedores.map((v) => [v.id, v.nomeReduzido || v.nome]),
      );

      const data = linhas.map(({ cnaes, etiquetas, ...l }) => ({
        ...l,
        etiquetas: etiquetas.map((e) => e.etiqueta),
        capitalSocial:
          l.capitalSocial === null ? null : Number(l.capitalSocial),
        cnaePrincipal: cnaes[0] ?? null,
        vendedorNome: l.vendedorId
          ? (nomePorId.get(l.vendedorId) ?? null)
          : null,
      }));
      return buildPaginatedResult(data, total, query);
    });
  }

  /**
   * Quem tem gente abaixo distribui; quem não tem, recebe.
   *
   * `escopo === null` é "sem restrição de carteira" — Administrador, Diretor, ou
   * quem não tem cadastro de vendedor. Todos esses distribuem.
   */
  async distribui(
    tx: Parameters<typeof registrarNotificacao>[0],
    empresaId: string,
    user: AuthenticatedUser,
    escopo: string[] | null,
  ) {
    if (escopo === null) return true;
    const vendedor = await tx.vendedor.findFirst({
      where: { usuarioId: user.id, empresaId, deletedAt: null },
      select: { id: true },
    });
    if (!vendedor) return true;
    const abaixo = await tx.vendedor.count({
      where: { empresaId, superiorId: vendedor.id, deletedAt: null },
    });
    return abaixo > 0;
  }

  async atualizar(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    input: LeadAtualizar,
  ) {
    // Coordenadas pelo Google, antes da transação (a consulta é HTTP): mesma
    // regra do cliente — endereço mudou, ou está sem coordenada e ainda não
    // foi consultado; coordenada digitada vence.
    const antes = await this.prisma.withTenant(empresaId, (tx) =>
      tx.lead.findFirst({ where: { id, empresaId } }),
    );
    if (!antes) throw new NotFoundException('Lead não encontrado');

    // CNPJ novo: a empresa na base da Receita (HTTP, antes da transação). A
    // base fora do ar não impede gravar o CNPJ — fica anotado no histórico.
    const cnpjNovo =
      input.cnpj !== undefined && input.cnpj !== antes.cnpj
        ? input.cnpj
        : undefined;
    let receita: EmpresaReceita | null = null;
    let semReceita: string | null = null;
    if (cnpjNovo) {
      try {
        receita = await this.prospeccao.empresaDoCnpj(empresaId, cnpjNovo);
        if (!receita) semReceita = 'não encontrado na base da Receita';
      } catch (e) {
        semReceita = `base da Receita indisponível: ${(e as Error).message}`;
      }
    }
    // O endereço da Receita entra se o lead não tem um (nem veio no PATCH):
    // é ele que a coordenada procura.
    const enderecoReceita =
      receita &&
      !(input.endereco ?? antes.endereco)?.trim() &&
      !(input.municipio ?? antes.municipio)?.trim()
        ? enderecoDaEmpresa(receita)
        : null;
    const geo = await this.geo.aoSalvar(
      empresaId,
      antes,
      enderecoReceita ? { ...input, ...enderecoReceita } : input,
    );

    return this.prisma.withTenant(empresaId, async (tx) => {
      const lead = await tx.lead.findFirst({ where: { id, empresaId } });
      if (!lead) throw new NotFoundException('Lead não encontrado');

      // Acesso é código: quem não distribui só mexe nos leads que são dele, e
      // não troca o dono — distribuir é da supervisão (decisão de 21/11/2026).
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const distribui = await this.distribui(tx, empresaId, user, escopo);
      if (!distribui) {
        if (!lead.vendedorId || !(escopo ?? []).includes(lead.vendedorId))
          throw new NotFoundException('Lead não encontrado');
        if (
          input.vendedorId !== undefined &&
          input.vendedorId !== lead.vendedorId
        )
          throw new ForbiddenException(
            'Só a supervisão distribui leads. Peça ao seu supervisor para trocar o vendedor.',
          );
      }

      const trocaEtapa =
        input.etapa !== undefined && input.etapa !== lead.etapa;
      if (
        trocaEtapa &&
        (input.situacao ?? lead.situacao) !== 'novo' &&
        (input.situacao ?? lead.situacao) !== 'em_atendimento'
      )
        throw new ConflictException(
          'Lead encerrado não muda de etapa. Reabra o lead antes.',
        );

      // Endereço e coordenadas: só o que veio no PATCH.
      const endereco = Object.fromEntries(
        CAMPOS_ENDERECO_LEAD.filter((c) => input[c] !== undefined).map((c) => [
          c,
          typeof input[c] === 'string' ? input[c].trim() || null : input[c],
        ]),
      );

      const cadastro = Object.fromEntries(
        CAMPOS_CADASTRO_LEAD.filter((c) => input[c] !== undefined).map((c) => [
          c,
          input[c],
        ]),
      );

      const direcionou =
        input.vendedorId !== undefined && input.vendedorId !== lead.vendedorId;

      // Um CNPJ é um lead só, por empresa; e se já é cliente, o lead é ele.
      const cliente = cnpjNovo
        ? await this.conferirCnpj(tx, empresaId, id, cnpjNovo)
        : null;

      const atualizado = await tx.lead.update({
        where: { id },
        data: {
          ...endereco,
          ...cadastro,
          ...(input.cnpj !== undefined ? { cnpj: input.cnpj } : {}),
          ...(cliente
            ? {
                clienteId: cliente.id,
                situacao: 'convertido' as const,
                convertidoEm: new Date(),
              }
            : {}),
          ...(geo.coordenadas ?? {}),
          ...(geo.consultou ? { coordenadasConsultadasEm: new Date() } : {}),
          // Coordenada do imóvel (achada pelo endereço ou o pin posto à mão)
          // substitui a aproximada do bairro.
          ...(geo.coordenadas || input.latitude !== undefined
            ? { coordenadaAproximada: false }
            : {}),
          ...(input.situacao !== undefined ? { situacao: input.situacao } : {}),
          ...(trocaEtapa ? { etapa: input.etapa, etapaEm: new Date() } : {}),
          ...(input.observacao !== undefined
            ? { observacao: input.observacao }
            : {}),
          ...(input.vendedorId !== undefined
            ? {
                vendedorId: input.vendedorId,
                // Dono novo ainda não pegou o lead: "assumir" é dele. Trocar
                // de dono (ou devolver à fila) zera quem tinha assumido.
                ...(direcionou ? { assumidoPor: null, assumidoEm: null } : {}),
                // A situação acompanha o dono, mas só quando quem chamou não
                // disse qual quer: `situacao` explícita no mesmo PATCH sempre
                // ganha (é como se descarta um lead e se tira o dono de uma
                // vez só).
                //
                // Entregar a alguém tira o lead da fila automaticamente —
                // exigir um segundo passo faria a fila mostrar como "novo" o
                // que já tem dono. E devolver à fila desfaz isso: verificado em
                // dev (2026-09-05), sem esta segunda linha o lead ficava sem
                // dono e ainda "em atendimento", ou seja, fora da aba padrão da
                // tela e sem ninguém cuidando dele.
                ...(input.situacao === undefined &&
                input.vendedorId &&
                lead.situacao === 'novo'
                  ? { situacao: 'em_atendimento' as const }
                  : {}),
                ...(input.situacao === undefined &&
                input.vendedorId === null &&
                lead.situacao === 'em_atendimento'
                  ? { situacao: 'novo' as const }
                  : {}),
              }
            : {}),
        },
      });

      if (direcionou && input.vendedorId) {
        await this.avisarVendedor(tx, empresaId, user, atualizado);
      }
      await this.registrarMudancas(
        tx,
        empresaId,
        user,
        lead,
        atualizado,
        input.motivo,
      );

      if (cnpjNovo) {
        if (receita)
          await this.prospeccao.gravarEmpresaNoLead(
            tx,
            empresaId,
            atualizado,
            receita,
          );
        await registrarEventoLead(tx, {
          empresaId,
          leadId: id,
          tipo: 'cnpj_vinculado',
          usuarioId: user.id,
          vendedorId: atualizado.vendedorId,
          descricao: receita
            ? `${user.nome} informou o CNPJ ${cnpjFormatado(cnpjNovo)}: ${receita.razao_social ?? 'empresa'} — dados da Receita preenchidos`
            : `${user.nome} informou o CNPJ ${cnpjFormatado(cnpjNovo)} (${semReceita})`,
        });
        if (cliente)
          await registrarEventoLead(tx, {
            empresaId,
            leadId: id,
            tipo: 'convertido',
            usuarioId: user.id,
            vendedorId: atualizado.vendedorId,
            descricao: `O CNPJ já é do cliente ${cliente.razaoSocial ?? ''} — lead ligado a ele`,
            detalhe: { clienteId: cliente.id },
          });
        return tx.lead.findFirst({ where: { id, empresaId } });
      }
      return atualizado;
    });
  }

  /**
   * CNPJ que já é de outro lead da empresa: recusa (um CNPJ, um lead). Que já
   * é de um cliente: devolve o cliente, e o lead é ligado a ele.
   */
  private async conferirCnpj(
    tx: TenantTx,
    empresaId: string,
    leadId: string,
    cnpj: string,
  ) {
    const outro = await tx.lead.findFirst({
      where: { empresaId, cnpj, id: { not: leadId } },
      select: { id: true },
    });
    if (outro)
      throw new ConflictException(
        'Já existe outro lead com este CNPJ. Trabalhe aquele, ou descarte um dos dois.',
      );
    return tx.cliente.findFirst({
      where: { empresaId, cnpjCpf: cnpj, deletedAt: null },
      select: { id: true, razaoSocial: true },
    });
  }

  /**
   * O que o PATCH mudou vira histórico: distribuição (também em
   * `lead_distribuicoes`, base dos indicadores), situação e dados completados.
   */
  private async registrarMudancas(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    antes: Lead,
    depois: Lead,
    motivo?: string,
    modo: 'manual' | 'rodizio' = 'manual',
  ) {
    const base = { empresaId, leadId: depois.id, usuarioId: user.id };
    if (antes.etapa !== depois.etapa)
      await registrarTrocaEtapaLead(tx, {
        empresaId,
        leadId: depois.id,
        de: antes.etapa,
        para: depois.etapa,
        desde: antes.etapaEm,
        agora: depois.etapaEm,
        usuarioId: user.id,
        vendedorId: depois.vendedorId,
        quem: user.nome,
      });
    if (antes.vendedorId !== depois.vendedorId) {
      await tx.leadDistribuicao.create({
        data: {
          empresaId,
          leadId: depois.id,
          deVendedorId: antes.vendedorId,
          paraVendedorId: depois.vendedorId,
          distribuidoPor: user.id,
          modo,
        },
      });
      const nomes = await this.nomesVendedores(tx, empresaId, [
        antes.vendedorId,
        depois.vendedorId,
      ]);
      await registrarEventoLead(tx, {
        ...base,
        tipo: depois.vendedorId ? 'distribuido' : 'devolvido',
        vendedorId: depois.vendedorId ?? antes.vendedorId,
        descricao: depois.vendedorId
          ? `Distribuído para ${nomes.get(depois.vendedorId) ?? 'vendedor'}${antes.vendedorId ? ` (antes com ${nomes.get(antes.vendedorId) ?? 'outro vendedor'})` : ''} por ${user.nome}`
          : `Devolvido à fila por ${user.nome}`,
        detalhe: { de: antes.vendedorId, para: depois.vendedorId },
      });
    }
    if (antes.situacao !== depois.situacao) {
      const tipo =
        depois.situacao === 'descartado'
          ? 'descartado'
          : depois.situacao === 'convertido'
            ? 'convertido'
            : antes.situacao === 'descartado'
              ? 'reaberto'
              : null;
      if (tipo)
        await registrarEventoLead(tx, {
          ...base,
          tipo,
          vendedorId: depois.vendedorId,
          descricao: `${LEAD_EVENTO_LABEL[tipo]} por ${user.nome}${motivo ? `: ${motivo}` : ''}`,
          // O motivo à parte, para o relatório de motivos de perda.
          ...(motivo ? { detalhe: { motivo } } : {}),
        });
    }
    // Completar é preencher o que estava vazio; o resto é alteração.
    const mudados = CAMPOS_DADOS_LEAD.filter(
      (c) => String(antes[c] ?? '') !== String(depois[c] ?? ''),
    );
    const frase = (verbo: string, campos: typeof mudados) =>
      campos.length
        ? [`${verbo}: ${campos.map((c) => ROTULO_CAMPO_LEAD[c]).join(', ')}`]
        : [];
    if (mudados.length)
      await registrarEventoLead(tx, {
        ...base,
        tipo: 'dados_completados',
        vendedorId: depois.vendedorId,
        descricao: `${user.nome} ${[
          ...frase(
            'completou',
            mudados.filter((c) => !antes[c]),
          ),
          ...frase(
            'alterou',
            mudados.filter((c) => !!antes[c]),
          ),
        ].join('; ')}`,
        detalhe: { campos: mudados },
      });
  }

  async nomesVendedores(
    tx: TenantTx,
    empresaId: string,
    ids: (string | null)[],
  ) {
    const validos = ids.filter((v): v is string => !!v);
    const linhas = validos.length
      ? await tx.vendedor.findMany({
          where: { empresaId, id: { in: validos } },
          select: { id: true, nome: true, nomeReduzido: true },
        })
      : [];
    return new Map(linhas.map((v) => [v.id, v.nomeReduzido || v.nome]));
  }

  /**
   * "Assumir": o **vendedor dono** pega o lead que a supervisão lhe entregou.
   * Grava quando (o "distribuído → pegou" dos indicadores). Só o próprio dono:
   * a supervisão distribui, não assume por ele.
   */
  async assumir(empresaId: string, user: AuthenticatedUser, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const lead = await tx.lead.findFirst({ where: { id, empresaId } });
      if (!lead) throw new NotFoundException('Lead não encontrado');
      const vendedor = await tx.vendedor.findFirst({
        where: { usuarioId: user.id, empresaId, deletedAt: null },
        select: { id: true },
      });
      if (!vendedor || lead.vendedorId !== vendedor.id)
        throw new ForbiddenException(
          'Só o vendedor que recebeu o lead pode assumi-lo.',
        );
      if (lead.assumidoEm) return lead;
      const atualizado = await tx.lead.update({
        where: { id },
        data: {
          assumidoPor: user.id,
          assumidoEm: new Date(),
          ...(lead.situacao === 'novo'
            ? { situacao: 'em_atendimento' as const }
            : {}),
        },
      });
      await registrarEventoLead(tx, {
        empresaId,
        leadId: id,
        tipo: 'assumido',
        usuarioId: user.id,
        vendedorId: vendedor.id,
        descricao: `${user.nome} assumiu o lead`,
      });
      return atualizado;
    });
  }

  /**
   * Opções dos filtros de CNAE e município: só o que existe nos leads que o
   * usuário vê, com a quantidade — o vendedor filtra os dele sem depender da
   * lista inteira de CNAEs (que é da prospecção).
   */
  async filtros(
    empresaId: string,
    user: AuthenticatedUser,
  ): Promise<LeadFiltrosOpcoes> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const distribui = await this.distribui(tx, empresaId, user, escopo);
      const visiveis: Prisma.LeadWhereInput = {
        empresaId,
        ...(distribui ? {} : { vendedorId: { in: escopo ?? [] } }),
      };
      const [cnaes, municipios] = await Promise.all([
        tx.leadCnae.groupBy({
          by: ['codigo', 'descricao'],
          where: { empresaId, principal: true, lead: visiveis },
          _count: { _all: true },
        }),
        tx.lead.groupBy({
          by: ['municipio', 'uf'],
          where: { ...visiveis, municipio: { not: null } },
          _count: { _all: true },
        }),
      ]);
      return {
        cnaes: cnaes
          .map((c) => ({
            codigo: c.codigo,
            descricao: c.descricao,
            total: c._count._all,
          }))
          .sort((a, b) => (a.descricao ?? '').localeCompare(b.descricao ?? '')),
        municipios: municipios
          .filter((m) => m.municipio)
          .map((m) => ({
            municipio: m.municipio!,
            uf: m.uf,
            total: m._count._all,
          }))
          .sort((a, b) => a.municipio.localeCompare(b.municipio)),
      };
    });
  }

  /** Para a tela: distribui? e o vendedor do usuário (para "Assumir"). */
  async contexto(
    empresaId: string,
    user: AuthenticatedUser,
  ): Promise<LeadContexto> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const vendedor = await tx.vendedor.findFirst({
        where: { usuarioId: user.id, empresaId, deletedAt: null },
        select: { id: true },
      });
      return {
        distribui: await this.distribui(tx, empresaId, user, escopo),
        vendedorId: vendedor?.id ?? null,
      };
    });
  }

  /**
   * Mapa de Leads: os leads com coordenada, no recorte de quem vê (quem
   * distribui vê todos; o vendedor, os dele). Até LIMITE_MAPA pontos; o resto
   * fica na contagem.
   */
  async mapa(
    empresaId: string,
    user: AuthenticatedUser,
    query: LeadMapaQuery,
  ): Promise<LeadMapaResultado> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const distribui = await this.distribui(tx, empresaId, user, escopo);
      const where: Prisma.LeadWhereInput = {
        empresaId,
        situacao: query.situacao ?? ABERTOS,
        ...(query.origem ? { origem: query.origem } : {}),
        ...(query.temperatura ? { temperatura: query.temperatura } : {}),
        AND: [
          // Quem não distribui só vê os seus.
          distribui ? {} : { vendedorId: { in: escopo ?? [] } },
          filtrosLead(query),
        ],
      };
      const comCoordenada: Prisma.LeadWhereInput = {
        ...where,
        latitude: { not: null },
        longitude: { not: null },
        NOT: { latitude: 0, longitude: 0 },
      };
      const [linhas, total, comCoord] = await Promise.all([
        tx.lead.findMany({
          where: comCoordenada,
          select: {
            id: true,
            nome: true,
            empresaInformada: true,
            nomeFantasia: true,
            razaoSocial: true,
            telefone: true,
            vendedorId: true,
            assumidoEm: true,
            primeiroAtendimentoEm: true,
            situacao: true,
            etapa: true,
            proximoPassoEm: true,
            temperatura: true,
            origem: true,
            latitude: true,
            longitude: true,
            coordenadaAproximada: true,
            bairro: true,
            municipio: true,
            uf: true,
            mei: true,
            porte: true,
            cnaes: {
              where: { principal: true },
              select: { descricao: true, codigo: true },
              take: 1,
            },
          },
          orderBy: { createdAt: 'desc' },
          take: LIMITE_MAPA,
        }),
        tx.lead.count({ where }),
        tx.lead.count({ where: comCoordenada }),
      ]);
      const nomes = await this.nomesVendedores(tx, empresaId, [
        ...new Set(linhas.map((l) => l.vendedorId)),
      ]);
      return {
        leads: linhas.map((l) => ({
          id: l.id,
          titulo:
            l.empresaInformada ||
            l.nomeFantasia ||
            l.razaoSocial ||
            l.nome ||
            'Sem nome',
          telefone: l.telefone,
          vendedorId: l.vendedorId,
          vendedorNome: l.vendedorId ? (nomes.get(l.vendedorId) ?? null) : null,
          assumidoEm: l.assumidoEm?.toISOString() ?? null,
          primeiroAtendimentoEm: l.primeiroAtendimentoEm?.toISOString() ?? null,
          situacao: l.situacao,
          etapa: l.etapa,
          proximoPassoEm: l.proximoPassoEm?.toISOString() ?? null,
          temperatura: l.temperatura,
          origem: l.origem,
          latitude: l.latitude!,
          longitude: l.longitude!,
          aproximada: l.coordenadaAproximada,
          bairro: l.bairro,
          municipio: l.municipio,
          uf: l.uf,
          cnae: l.cnaes[0]?.descricao ?? l.cnaes[0]?.codigo ?? null,
          mei: l.mei,
          porte: l.porte,
        })),
        semCoordenada: total - comCoord,
        limitado: comCoord > LIMITE_MAPA,
      };
    });
  }

  /**
   * Distribuição em lote (área selecionada no Mapa de Leads). Só quem
   * distribui; cada lead que muda de dono grava distribuição e histórico, e o
   * vendedor recebe **um** aviso com a quantidade.
   */
  async distribuirEmLote(
    empresaId: string,
    user: AuthenticatedUser,
    input: LeadDistribuir,
  ) {
    return this.prisma.withTenant(
      empresaId,
      async (tx) => {
        const escopo = await resolverEscopoVendedores(tx, empresaId, user);
        if (!(await this.distribui(tx, empresaId, user, escopo)))
          throw new ForbiddenException('Só a supervisão distribui leads.');
        const destinos = input.rodizio ?? [input.vendedorId ?? null];
        for (const v of destinos)
          if (v && escopo !== null && !escopo.includes(v))
            throw new ForbiddenException('Vendedor fora da sua equipe.');
        const leads = await tx.lead.findMany({
          where: {
            empresaId,
            id: { in: input.leadIds },
            situacao: { in: ['novo', 'em_atendimento'] },
          },
          orderBy: { createdAt: 'asc' },
        });

        // Rodízio (Fase 3, 03/12/2026): cada lead vai para quem está com menos
        // leads abertos naquele momento — o rodízio equilibra a carga, não só
        // a vez. Empate: a ordem em que os vendedores foram escolhidos.
        const carga = new Map<string, number>();
        if (input.rodizio) {
          const abertos = await tx.lead.groupBy({
            by: ['vendedorId'],
            where: {
              empresaId,
              vendedorId: { in: input.rodizio },
              situacao: { in: ['novo', 'em_atendimento'] },
              id: { notIn: input.leadIds },
            },
            _count: { _all: true },
          });
          for (const v of input.rodizio) carga.set(v, 0);
          for (const a of abertos)
            if (a.vendedorId) carga.set(a.vendedorId, a._count._all);
        }
        const proximo = () => {
          let melhor = input.rodizio![0];
          for (const v of input.rodizio!)
            if (carga.get(v)! < carga.get(melhor)!) melhor = v;
          carga.set(melhor, carga.get(melhor)! + 1);
          return melhor;
        };

        let distribuidos = 0;
        const porVendedor = new Map<string, number>();
        for (const antes of leads) {
          const para = input.rodizio ? proximo() : (input.vendedorId ?? null);
          if (antes.vendedorId === para) continue;
          const depois = await tx.lead.update({
            where: { id: antes.id },
            data: {
              vendedorId: para,
              assumidoPor: null,
              assumidoEm: null,
              situacao: para ? 'em_atendimento' : 'novo',
            },
          });
          await this.registrarMudancas(
            tx,
            empresaId,
            user,
            antes,
            depois,
            undefined,
            input.rodizio ? 'rodizio' : 'manual',
          );
          distribuidos++;
          if (para) porVendedor.set(para, (porVendedor.get(para) ?? 0) + 1);
        }
        for (const [vendedorId, n] of porVendedor) {
          const vendedor = await tx.vendedor.findFirst({
            where: { id: vendedorId, empresaId },
            select: { usuarioId: true },
          });
          if (vendedor?.usuarioId)
            await registrarNotificacao(tx, {
              empresaId,
              usuarioId: vendedor.usuarioId,
              autorUsuarioId: user.id,
              tipo: 'lead_novo',
              titulo: n === 1 ? '1 lead para você' : `${n} leads para você`,
              descricao: input.rodizio
                ? `Distribuídos em rodízio por ${user.nome}`
                : `Distribuídos por ${user.nome}`,
              rota: '/comercial/leads',
              referenciaId: null,
            });
        }
        return { distribuidos, ignorados: input.leadIds.length - distribuidos };
      },
      { timeout: 60_000 },
    );
  }

  /** Um lead (sem o retorno bruto da Receita). Mesmo recorte da listagem. */
  async obter(empresaId: string, user: AuthenticatedUser, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const lead = await tx.lead.findFirst({
        where: { id, empresaId },
        omit: { dadosReceita: true },
        include: {
          cnaes: {
            where: { principal: true },
            select: { codigo: true, descricao: true },
            take: 1,
          },
          etiquetas: INCLUI_ETIQUETAS,
        },
      });
      if (!lead) throw new NotFoundException('Lead não encontrado');
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      if (
        !(await this.distribui(tx, empresaId, user, escopo)) &&
        (!lead.vendedorId || !(escopo ?? []).includes(lead.vendedorId))
      )
        throw new NotFoundException('Lead não encontrado');
      const { cnaes, etiquetas, ...resto } = lead;
      const nomes = await this.nomesVendedores(tx, empresaId, [
        lead.vendedorId,
      ]);
      return {
        ...resto,
        etiquetas: etiquetas.map((e) => e.etiqueta),
        capitalSocial:
          resto.capitalSocial === null ? null : Number(resto.capitalSocial),
        cnaePrincipal: cnaes[0] ?? null,
        vendedorNome: lead.vendedorId
          ? (nomes.get(lead.vendedorId) ?? null)
          : null,
      };
    });
  }

  /** O lead, se o usuário pode vê-lo (mesmo recorte da listagem). */
  async leadVisivel(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
  ) {
    const lead = await tx.lead.findFirst({ where: { id, empresaId } });
    if (!lead) throw new NotFoundException('Lead não encontrado');
    const escopo = await resolverEscopoVendedores(tx, empresaId, user);
    if (
      !(await this.distribui(tx, empresaId, user, escopo)) &&
      (!lead.vendedorId || !(escopo ?? []).includes(lead.vendedorId))
    )
      throw new NotFoundException('Lead não encontrado');
    return lead;
  }

  /**
   * Ficha da empresa do lead a partir do retorno da Receita guardado
   * (`dadosReceita`): sócios, capital, regime, telefones, CNAEs... `null`
   * quando o lead nunca foi ligado à Receita (sem CNPJ).
   */
  async receita(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
  ): Promise<LeadReceita | null> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const lead = await this.leadVisivel(tx, empresaId, user, id);
      if (!lead.dadosReceita || typeof lead.dadosReceita !== 'object')
        return null;
      const cnaes = await tx.leadCnae.findMany({
        where: { empresaId, leadId: id },
        select: { codigo: true, descricao: true, principal: true },
        orderBy: [{ principal: 'desc' }, { codigo: 'asc' }],
      });
      return fichaDaReceita(
        lead.dadosReceita as Record<string, unknown>,
        cnaes,
      );
    });
  }

  /**
   * Busca de novo a empresa pelo CNPJ do lead e regrava os dados da Receita
   * (contato e endereço só onde estão vazios — a mesma regra do vínculo).
   */
  async atualizarReceita(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
  ): Promise<LeadReceita | null> {
    const antes = await this.prisma.withTenant(empresaId, (tx) =>
      this.leadVisivel(tx, empresaId, user, id),
    );
    if (!antes.cnpj)
      throw new ConflictException(
        'Informe o CNPJ do lead para buscar na Receita.',
      );
    let e: EmpresaReceita | null;
    try {
      e = await this.prospeccao.empresaDoCnpj(empresaId, antes.cnpj);
    } catch (falha) {
      throw new ConflictException(
        `A base da Receita não respondeu: ${(falha as Error).message}`,
      );
    }
    if (!e)
      throw new NotFoundException('CNPJ não encontrado na base da Receita.');
    const empresa = e;
    await this.prisma.withTenant(empresaId, async (tx) => {
      const lead = await this.leadVisivel(tx, empresaId, user, id);
      await this.prospeccao.gravarEmpresaNoLead(tx, empresaId, lead, empresa);
      await registrarEventoLead(tx, {
        empresaId,
        leadId: id,
        tipo: 'cnpj_vinculado',
        usuarioId: user.id,
        vendedorId: lead.vendedorId,
        descricao: `${user.nome} atualizou os dados pela Receita`,
      });
    });
    return this.receita(empresaId, user, id);
  }

  /** O lead aberto, para registrar trabalho nele (contato, próximo passo). */
  private async leadAbertoParaTrabalho(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
  ) {
    // Acesso é código: o mesmo recorte do PATCH — quem distribui trabalha
    // qualquer lead, inclusive o da fila (decisão A de 03/12/2026); quem não
    // distribui, só os seus.
    const lead = await this.leadVisivel(tx, empresaId, user, id);
    if (lead.situacao !== 'novo' && lead.situacao !== 'em_atendimento')
      throw new ConflictException(
        'Lead encerrado. Reabra o lead para registrar trabalho nele.',
      );
    return lead;
  }

  /**
   * "Registrar contato": a tentativa vira evidência (quem, quando, canal,
   * resultado), conta nas tentativas e avança a etapa. Encerra o próximo passo
   * atual e marca o seguinte, se veio. Com dono, a primeira tentativa é o
   * primeiro atendimento (mesma regra de atividade/WhatsApp/orçamento).
   */
  async registrarContato(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    input: LeadContatoRegistrar,
  ) {
    await this.prisma.withTenant(empresaId, async (tx) => {
      const lead = await this.leadAbertoParaTrabalho(tx, empresaId, user, id);
      const agora = new Date();
      const apagarTelefone =
        !!input.apagarTelefone &&
        input.resultado === 'numero_errado' &&
        !!lead.telefone;
      const primeiro = !!lead.vendedorId && !lead.primeiroAtendimentoEm;
      const manual = input.proximoPasso ?? null;

      // Cadência em andamento: o contato avança um passo (Fase 3). O passo
      // marcado à mão vence o da cadência, mas a cadência anda igual.
      let cadencia: { nome: string; r: ResultadoCadencia } | null = null;
      if (
        lead.cadenciaId &&
        lead.cadenciaInicio &&
        lead.cadenciaPasso != null
      ) {
        const c = await tx.leadCadencia.findFirst({
          where: { id: lead.cadenciaId, empresaId },
          select: { nome: true, passos: true },
        });
        if (c)
          cadencia = {
            nome: c.nome,
            r: cadenciaAposContato(
              lerPassos(c.passos),
              lead.cadenciaPasso,
              lead.cadenciaInicio,
              input.resultado === 'falou_responsavel',
              agora,
            ),
          };
      }
      const daCadencia =
        !manual && cadencia?.r.acao === 'avancou' ? cadencia.r.passo : null;
      const novo = manual ?? daCadencia;
      await tx.lead.update({
        where: { id },
        data: {
          tentativas: { increment: 1 },
          ultimoContatoEm: agora,
          proximoPassoEm: novo?.em ?? null,
          proximoPassoTipo: novo?.tipo ?? null,
          proximoPassoDescricao: novo?.descricao ?? null,
          proximoPassoPor: novo ? user.id : null,
          ...(cadencia
            ? cadencia.r.acao === 'avancou'
              ? { cadenciaPasso: cadencia.r.indice }
              : SEM_CADENCIA
            : {}),
          ...(apagarTelefone ? { telefone: null } : {}),
          ...(primeiro ? { primeiroAtendimentoEm: agora } : {}),
          ...(lead.situacao === 'novo' && lead.vendedorId
            ? { situacao: 'em_atendimento' as const }
            : {}),
        },
      });
      const rotulo = `${LEAD_CONTATO_CANAL_LABEL[input.canal]}: ${LEAD_CONTATO_RESULTADO_LABEL[input.resultado]}`;
      await registrarEventoLead(tx, {
        empresaId,
        leadId: id,
        tipo: 'contato',
        usuarioId: user.id,
        vendedorId: lead.vendedorId,
        descricao:
          `${user.nome} — ${rotulo}` +
          (input.observacao ? `. ${input.observacao}` : '') +
          (apagarTelefone ? ` (telefone ${lead.telefone} apagado)` : ''),
        detalhe: {
          canal: input.canal,
          resultado: input.resultado,
          tentativa: lead.tentativas + 1,
          ...(input.observacao ? { observacao: input.observacao } : {}),
          ...(apagarTelefone ? { telefoneApagado: lead.telefone } : {}),
          ...(lead.proximoPassoEm
            ? {
                passoEncerrado: {
                  em: lead.proximoPassoEm.toISOString(),
                  tipo: lead.proximoPassoTipo,
                  atrasado: lead.proximoPassoEm < agora,
                },
              }
            : {}),
        },
      });
      if (primeiro)
        await registrarEventoLead(tx, {
          empresaId,
          leadId: id,
          tipo: 'primeiro_atendimento',
          usuarioId: user.id,
          vendedorId: lead.vendedorId,
          descricao: `Primeiro atendimento: ${rotulo}`,
        });
      if (manual)
        await registrarEventoLead(tx, {
          empresaId,
          leadId: id,
          tipo: 'proximo_passo',
          usuarioId: user.id,
          vendedorId: lead.vendedorId,
          descricao: `${user.nome} marcou: ${passoTexto(manual)}`,
          detalhe: { em: manual.em.toISOString(), tipo: manual.tipo },
        });
      if (cadencia) {
        const r = cadencia.r;
        await registrarEventoLead(tx, {
          empresaId,
          leadId: id,
          tipo: 'cadencia',
          usuarioId: user.id,
          vendedorId: lead.vendedorId,
          descricao:
            r.acao === 'avancou'
              ? `Cadência "${cadencia.nome}": passo ${r.indice + 1} de ${r.total}` +
                (daCadencia
                  ? ` — ${passoTexto(r.passo)}`
                  : ' (próximo passo marcado à mão)')
              : r.acao === 'concluiu'
                ? `Cadência "${cadencia.nome}" concluída: os ${r.total} passos foram feitos`
                : `Cadência "${cadencia.nome}" encerrada: falou com o responsável`,
          detalhe: { cadenciaId: lead.cadenciaId, acao: r.acao },
        });
      }
      await avancarEtapaLead(tx, {
        empresaId,
        leadId: id,
        para:
          input.resultado === 'falou_responsavel'
            ? 'em_conversa'
            : 'tentando_contato',
        usuarioId: user.id,
        motivo: rotulo,
      });
    });
    return this.obter(empresaId, user, id);
  }

  /** Marca, troca ou limpa (`null`) o próximo passo. Opcional (decisão B). */
  async definirProximoPasso(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    passo: LeadProximoPasso | null,
  ) {
    await this.prisma.withTenant(empresaId, async (tx) => {
      const lead = await this.leadAbertoParaTrabalho(tx, empresaId, user, id);
      if (!passo && !lead.proximoPassoEm) return;
      await tx.lead.update({
        where: { id },
        data: {
          proximoPassoEm: passo?.em ?? null,
          proximoPassoTipo: passo?.tipo ?? null,
          proximoPassoDescricao: passo?.descricao ?? null,
          proximoPassoPor: passo ? user.id : null,
        },
      });
      await registrarEventoLead(tx, {
        empresaId,
        leadId: id,
        tipo: 'proximo_passo',
        usuarioId: user.id,
        vendedorId: lead.vendedorId,
        descricao: passo
          ? `${user.nome} marcou: ${passoTexto(passo)}`
          : `${user.nome} tirou o próximo passo`,
        detalhe: passo
          ? { em: passo.em.toISOString(), tipo: passo.tipo }
          : { limpo: true },
      });
    });
    return this.obter(empresaId, user, id);
  }

  /**
   * Anotação livre na linha do tempo. Vale também no lead encerrado — é
   * registro, não trabalho.
   */
  async anotar(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    input: LeadAnotacao,
  ) {
    await this.prisma.withTenant(empresaId, async (tx) => {
      const lead = await this.leadVisivel(tx, empresaId, user, id);
      await registrarEventoLead(tx, {
        empresaId,
        leadId: id,
        tipo: 'anotacao',
        usuarioId: user.id,
        vendedorId: lead.vendedorId,
        descricao: input.texto,
      });
    });
    return { ok: true };
  }

  /** Linha do tempo do lead. Mesmo recorte da listagem. */
  async eventos(empresaId: string, user: AuthenticatedUser, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const lead = await tx.lead.findFirst({
        where: { id, empresaId },
        select: { id: true, vendedorId: true },
      });
      if (!lead) throw new NotFoundException('Lead não encontrado');
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      if (
        !(await this.distribui(tx, empresaId, user, escopo)) &&
        (!lead.vendedorId || !(escopo ?? []).includes(lead.vendedorId))
      )
        throw new NotFoundException('Lead não encontrado');
      const linhas = await tx.leadEvento.findMany({
        where: { empresaId, leadId: id },
        orderBy: { createdAt: 'desc' },
        take: 200,
      });
      const usuarios = await tx.usuario.findMany({
        where: {
          id: {
            in: [
              ...new Set(
                linhas.map((l) => l.usuarioId).filter((u): u is string => !!u),
              ),
            ],
          },
        },
        select: { id: true, nome: true },
      });
      const nome = new Map(usuarios.map((u) => [u.id, u.nome]));
      return linhas.map((l) => ({
        id: l.id,
        tipo: l.tipo,
        descricao: l.descricao,
        usuarioNome: l.usuarioId ? (nome.get(l.usuarioId) ?? null) : null,
        createdAt: l.createdAt.toISOString(),
      }));
    });
  }

  /** O vendedor precisa saber que recebeu — senão o lead espera na tela dele. */
  private async avisarVendedor(
    tx: Parameters<typeof registrarNotificacao>[0],
    empresaId: string,
    user: AuthenticatedUser,
    lead: {
      id: string;
      vendedorId: string | null;
      nome: string | null;
      empresaInformada: string | null;
      nomeFantasia: string | null;
      razaoSocial: string | null;
      telefone: string | null;
      interesse: string | null;
    },
  ) {
    if (!lead.vendedorId) return;
    const vendedor = await tx.vendedor.findFirst({
      where: { id: lead.vendedorId, empresaId },
      select: { usuarioId: true },
    });
    if (!vendedor?.usuarioId) return;

    await registrarNotificacao(tx, {
      empresaId,
      usuarioId: vendedor.usuarioId,
      autorUsuarioId: user.id,
      tipo: 'lead_novo',
      titulo: `Lead para você: ${lead.empresaInformada ?? lead.nomeFantasia ?? lead.razaoSocial ?? lead.nome ?? lead.telefone ?? 'sem nome'}`,
      descricao: lead.interesse ?? 'Prospecção na base da Receita',
      rota: `/comercial/leads?lead=${lead.id}`,
      referenciaId: lead.id,
    });
  }
}
