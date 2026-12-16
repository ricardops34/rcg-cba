import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PrismaService, type TenantTx } from '../../common/prisma/prisma.service';
import {
  combinarFiltroVendedor,
  resolverEscopoVendedores,
  vendedoresDoFiltro,
} from '../../common/escopo/escopo-vendedores';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import { corteDeVenda } from '../../common/vendas/venda-analitica';
import type {
  DashboardGerencial,
  DashboardGerencialClientesSemVendedor,
  DashboardGerencialQuery,
  DashboardGerencialVendedor,
  DashboardGerencialVendedorQuery,
  ObjetivoGerar,
  ObjetivoGerarResultado,
  ObjetivoCopiarPeriodo,
  ObjetivoExcluirLoteResultado,
  ObjetivoOrigemParametros,
  ObjetivoDashboardMunicipiosQuery,
  ObjetivoDashboardCategoriaDetalhe,
  ObjetivoDashboardQuery,
  ObjetivoVendedorMesCreate,
  ObjetivoVendedorMesQuery,
  ObjetivoVendedorMesUpdate,
} from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { ParametrosService } from '../parametros/parametros.service';
import { nomesDeUsuarios } from '../clientes/comodato-sql';

/** Autor gravado nos objetivos criados pela cópia automática do dia 1. */
export const AUTOR_COPIA_AUTOMATICA = 'sistema:copia-automatica';

/**
 * A criação também grava `updatedAt`, milissegundos depois de `createdAt`:
 * só acima desta folga houve alteração de verdade.
 */
const FOLGA_CRIACAO_MS = 2_000;

type ObjetivoAuditado = {
  createdAt: Date;
  updatedAt: Date;
  createdBy: string | null;
  updatedBy: string | null;
};

/** Acrescenta os nomes de quem criou e de quem alterou depois. */
async function comAutores<T extends ObjetivoAuditado>(tx: TenantTx, linhas: T[]) {
  const nomes = await nomesDeUsuarios(
    tx,
    linhas.flatMap((l) => [l.createdBy, l.updatedBy]),
  );
  return linhas.map((l) => {
    const alterado = l.updatedAt.getTime() - l.createdAt.getTime() > FOLGA_CRIACAO_MS;
    return {
      ...l,
      criadoPorNome: (l.createdBy && nomes.get(l.createdBy)) || null,
      alteradoPorNome: (alterado && l.updatedBy && nomes.get(l.updatedBy)) || null,
      alteradoEm: alterado ? l.updatedAt : null,
    };
  });
}

const SORT_FIELDS = new Set(['ano', 'mes', 'valor', 'ativo', 'createdAt']);

/**
 * Cliente que ninguém está atendendo: sem vendedor no cadastro ou apontando
 * para vendedor inativo/excluído. Mora aqui numa constante só porque o card
 * do Dashboard Gerencial conta e a listagem do card lista — se as duas
 * escrevessem o critério na mão, um dia o número deixaria de bater com a
 * lista que ele abre.
 */
const CLIENTE_SEM_VENDEDOR_ATIVO = {
  OR: [
    { vendedorId: null },
    { vendedor: { is: { ativo: false } } },
    { vendedor: { is: { deletedAt: { not: null } } } },
  ],
};

/** Teto da listagem de clientes sem vendedor — a resposta diz o total real. */
const LIMITE_CLIENTES_SEM_VENDEDOR = 1000;

const VENDEDOR_SELECT = { select: { id: true, nome: true, nomeReduzido: true } };
const CATEGORIA_LINHA_INCLUDE = {
  categorias: {
    where: { deletedAt: null },
    include: { categoria: { select: { codigoErp: true, descricao: true } } },
  },
};

@Injectable()
export class ObjetivosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  findAll(empresaId: string, user: AuthenticatedUser, query: ObjetivoVendedorMesQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const where = {
        empresaId,
        deletedAt: null,
        ...combinarFiltroVendedor(escopo, vendedoresDoFiltro(query)),
        ...(query.ano !== undefined ? { ano: query.ano } : {}),
        ...(query.mes !== undefined ? { mes: query.mes } : {}),
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.origem ? { origem: query.origem } : {}),
      };
      const sortField = query.sortBy && SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'ano';
      const [data, total] = await Promise.all([
        tx.objetivoVendedorMes.findMany({
          where,
          include: { vendedor: VENDEDOR_SELECT, ...CATEGORIA_LINHA_INCLUDE },
          ...paginationToSkipTake(query),
          orderBy: [{ [sortField]: query.sortOrder }, { mes: 'desc' }],
        }),
        tx.objetivoVendedorMes.count({ where }),
      ]);
      return buildPaginatedResult(await comAutores(tx, data), total, query);
    });
  }

  async findOne(empresaId: string, user: AuthenticatedUser, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const objetivo = await tx.objetivoVendedorMes.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(escopo ? { vendedorId: { in: escopo } } : {}),
        },
        include: { vendedor: VENDEDOR_SELECT, ...CATEGORIA_LINHA_INCLUDE },
      });
      if (!objetivo) throw new NotFoundException('Objetivo não encontrado');
      return (await comAutores(tx, [objetivo]))[0];
    });
  }

  private garantirVendedorNoEscopo(escopo: string[] | null, vendedorId: string) {
    if (escopo !== null && !escopo.includes(vendedorId)) {
      throw new NotFoundException('Vendedor fora do seu escopo');
    }
  }

  private async garantirSemDuplicidade(
    tx: TenantTx,
    empresaId: string,
    vendedorId: string,
    mes: number,
    ano: number,
    ignorarId?: string,
  ) {
    const existente = await tx.objetivoVendedorMes.findFirst({
      where: {
        empresaId,
        vendedorId,
        mes,
        ano,
        deletedAt: null,
        ...(ignorarId ? { id: { not: ignorarId } } : {}),
      },
    });
    if (existente) {
      throw new ConflictException('Já existe objetivo para este vendedor neste mês/ano');
    }
  }

  create(empresaId: string, user: AuthenticatedUser, input: ObjetivoVendedorMesCreate) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      this.garantirVendedorNoEscopo(escopo, input.vendedorId);
      await this.garantirSemDuplicidade(tx, empresaId, input.vendedorId, input.mes, input.ano);

      const { categorias, tipo, ...header } = input;
      const objetivo = await tx.objetivoVendedorMes.create({
        data: {
          ...header,
          tipo: tipo || null,
          empresaId,
          origem: 'manual',
          createdBy: user.id,
          updatedBy: user.id,
          categorias: {
            create: categorias.map((c) => ({ ...c, empresaId })),
          },
        },
        include: { vendedor: VENDEDOR_SELECT, ...CATEGORIA_LINHA_INCLUDE },
      });
      return objetivo;
    });
  }

  async update(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    input: ObjetivoVendedorMesUpdate,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const objetivo = await tx.objetivoVendedorMes.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(escopo ? { vendedorId: { in: escopo } } : {}),
        },
      });
      if (!objetivo) throw new NotFoundException('Objetivo não encontrado');

      const vendedorId = input.vendedorId ?? objetivo.vendedorId;
      const mes = input.mes ?? objetivo.mes;
      const ano = input.ano ?? objetivo.ano;
      if (input.vendedorId) this.garantirVendedorNoEscopo(escopo, input.vendedorId);
      await this.garantirSemDuplicidade(tx, empresaId, vendedorId, mes, ano, id);

      const { categorias, tipo, ...header } = input;
      if (categorias) {
        await tx.objetivoVendedorCategoria.deleteMany({ where: { objetivoVendedorMesId: id } });
      }
      return tx.objetivoVendedorMes.update({
        where: { id },
        data: {
          ...header,
          ...(tipo !== undefined ? { tipo: tipo || null } : {}),
          updatedBy: user.id,
          ...(categorias
            ? { categorias: { create: categorias.map((c) => ({ ...c, empresaId })) } }
            : {}),
        },
        include: { vendedor: VENDEDOR_SELECT, ...CATEGORIA_LINHA_INCLUDE },
      });
    });
  }

  async remove(empresaId: string, user: AuthenticatedUser, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const objetivo = await tx.objetivoVendedorMes.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(escopo ? { vendedorId: { in: escopo } } : {}),
        },
      });
      if (!objetivo) throw new NotFoundException('Objetivo não encontrado');
      return tx.objetivoVendedorMes.update({
        where: { id },
        data: { deletedAt: new Date(), deletedBy: user.id, ativo: false },
      });
    });
  }

  /**
   * Exclui vários de uma vez. Quem está fora do escopo do usuário (ou já foi
   * excluído) é ignorado em vez de derrubar o lote: a tela mostra só o que ele
   * alcança, então isso só acontece por concorrência ou chamada direta.
   */
  excluirLote(
    empresaId: string,
    user: AuthenticatedUser,
    ids: string[],
  ): Promise<ObjetivoExcluirLoteResultado> {
    const unicos = [...new Set(ids)];
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const { count } = await tx.objetivoVendedorMes.updateMany({
        where: {
          id: { in: unicos },
          empresaId,
          deletedAt: null,
          ...(escopo ? { vendedorId: { in: escopo } } : {}),
        },
        data: { deletedAt: new Date(), deletedBy: user.id, ativo: false },
      });
      return { excluidos: count, ignorados: unicos.length - count };
    });
  }

  /**
   * Cópia automática da virada do mês: repete, sem reajuste, a meta do mês
   * anterior de quem ainda não tem objetivo no mês. Chamada pela varredura do
   * dia 1, sem usuário logado — por isso vale para a empresa inteira.
   *
   * Conta como "já tem" até o objetivo **excluído** no mês: a varredura repete
   * durante o dia 1, e recriar o que alguém acabou de apagar desfaria a
   * correção da pessoa. Vendedor ou objetivo inativo não é copiado.
   */
  copiarAutomatico(
    empresaId: string,
    destino: { mes: number; ano: number },
  ): Promise<number> {
    const origem =
      destino.mes === 1
        ? { mes: 12, ano: destino.ano - 1 }
        : { mes: destino.mes - 1, ano: destino.ano };
    return this.prisma.withTenant(empresaId, async (tx) => {
      const anteriores = await tx.objetivoVendedorMes.findMany({
        where: {
          empresaId,
          ...origem,
          deletedAt: null,
          ativo: true,
          vendedor: { is: { deletedAt: null, ativo: true } },
        },
        include: { categorias: { where: { deletedAt: null } } },
      });
      if (anteriores.length === 0) return 0;
      const doMes = await tx.objetivoVendedorMes.findMany({
        where: {
          empresaId,
          ...destino,
          vendedorId: { in: anteriores.map((o) => o.vendedorId) },
        },
        select: { vendedorId: true },
      });
      const ocupados = new Set(doMes.map((o) => o.vendedorId));
      const aCopiar = anteriores.filter((o) => !ocupados.has(o.vendedorId));
      for (const objetivo of aCopiar) {
        await this.criarCopia(tx, objetivo, {
          destino,
          percReajuste: 0,
          origem: 'automatico',
          autor: AUTOR_COPIA_AUTOMATICA,
        });
      }
      return aCopiar.length;
    });
  }

  /** Grava a cópia de um objetivo em outro mês — à mão ou automática. */
  private async criarCopia(
    tx: TenantTx,
    objetivo: Prisma.ObjetivoVendedorMesGetPayload<{ include: { categorias: true } }>,
    opcoes: {
      destino: { mes: number; ano: number };
      percReajuste: number;
      origem: 'copia' | 'automatico';
      autor: string;
    },
  ) {
    const fator = 1 + opcoes.percReajuste / 100;
    const ajustar = (valor: number) => Math.round(valor * fator * 100) / 100;
    const valor = ajustar(objetivo.valor);
    const autoria = { createdBy: opcoes.autor, updatedBy: opcoes.autor };
    await tx.objetivoVendedorMes.create({
      data: {
        empresaId: objetivo.empresaId,
        vendedorId: objetivo.vendedorId,
        ...opcoes.destino,
        valor,
        numeroCliente: objetivo.numeroCliente,
        novoCliente: objetivo.novoCliente,
        tipo: objetivo.tipo,
        ativo: objetivo.ativo,
        // codigoErp fica nulo: a cópia nasce aqui, não veio do ERP.
        origem: opcoes.origem,
        origemParametros: {
          mesOrigem: objetivo.mes,
          anoOrigem: objetivo.ano,
          percentual: opcoes.percReajuste,
          valorOrigem: objetivo.valor,
          valorCalculado: valor,
        } satisfies ObjetivoOrigemParametros,
        ...autoria,
        categorias: {
          create: objetivo.categorias.map((c) => ({
            empresaId: objetivo.empresaId,
            categoriaId: c.categoriaId,
            valor: ajustar(c.valor),
            ...autoria,
          })),
        },
      },
    });
  }

  /**
   * Copia os objetivos de um mês/ano para outro, aplicando um percentual de
   * reajuste (negativo reduz) sobre os valores em R$ — meta do mês e linhas
   * por categoria, na mesma proporção. Quantidades (nº de clientes, novos
   * clientes) vêm como estão: reajustá-las geraria fração de cliente.
   *
   * Vendedor que já tem objetivo no destino é **pulado**, nunca sobrescrito —
   * o destino costuma ser um mês já em uso, e perder meta digitada seria pior
   * que copiar de menos. O retorno diz quantos e quais ficaram de fora.
   *
   * Respeita o escopo hierárquico: um supervisor copia o período do seu time,
   * não o da empresa inteira.
   */
  copiarPeriodo(
    empresaId: string,
    user: AuthenticatedUser,
    input: ObjetivoCopiarPeriodo,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);

      const origem = await tx.objetivoVendedorMes.findMany({
        where: {
          empresaId,
          mes: input.mesOrigem,
          ano: input.anoOrigem,
          deletedAt: null,
          ...combinarFiltroVendedor(escopo, undefined),
        },
        include: {
          vendedor: { select: { nome: true, nomeReduzido: true } },
          categorias: { where: { deletedAt: null } },
        },
      });
      if (origem.length === 0) {
        throw new NotFoundException(
          `Nenhum objetivo encontrado em ${String(input.mesOrigem).padStart(2, '0')}/${input.anoOrigem}`,
        );
      }

      const jaExistem = await tx.objetivoVendedorMes.findMany({
        where: {
          empresaId,
          mes: input.mesDestino,
          ano: input.anoDestino,
          deletedAt: null,
          vendedorId: { in: origem.map((o) => o.vendedorId) },
        },
        select: { vendedorId: true },
      });
      const ocupados = new Set(jaExistem.map((o) => o.vendedorId));

      const aCopiar = origem.filter((o) => !ocupados.has(o.vendedorId));
      for (const objetivo of aCopiar) {
        await this.criarCopia(tx, objetivo, {
          destino: { mes: input.mesDestino, ano: input.anoDestino },
          percReajuste: input.percReajuste,
          origem: 'copia',
          autor: user.id,
        });
      }

      const pulados = origem.filter((o) => ocupados.has(o.vendedorId));
      return {
        copiados: aCopiar.length,
        pulados: pulados.length,
        vendedoresPulados: pulados.map(
          (o) => o.vendedor.nomeReduzido || o.vendedor.nome,
        ),
      };
    });
  }

  /**
   * Gera os objetivos de um mês a partir do **realizado** de outro: cada
   * vendedor recebe o que vendeu no período base (líquido de devolução, na
   * mesma base das Consultas) mais o percentual. No modo "categoria" cada
   * categoria acompanhada também ganha a sua linha, pelo realizado dela.
   *
   * O valor do mês é sempre o realizado total + percentual; as linhas por
   * categoria não precisam fechar com ele, porque venda de produto sem
   * categoria entra no total e não tem linha própria (mesmo critério do
   * Dashboard Gerencial).
   *
   * Como a cópia de período: vendedor que já tem objetivo no destino é pulado,
   * e o escopo hierárquico limita quem pode receber meta. Só vendedor ativo
   * (tipo "vendedor") entra — supervisor/gerente não têm venda própria.
   * `numeroCliente` fica nulo: não há como derivar meta de positivação do
   * realizado sem inventar o número.
   */
  gerar(
    empresaId: string,
    user: AuthenticatedUser,
    input: ObjetivoGerar,
  ): Promise<ObjetivoGerarResultado> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const venda = await corteDeVenda(tx, empresaId);
      const fator = 1 + input.percIncremento / 100;
      const arredondar = (v: number) => Math.round(v * 100) / 100;
      const ajustar = (v: number) => arredondar(v * fator);

      const grupos = await tx.notaSaidaItem.groupBy({
        by: ['vendedorId', 'produtoId'],
        where: {
          empresaId,
          ...venda.item,
          ano: input.anoBase,
          mes: input.mesBase,
          vendedorId: { not: null },
          ...combinarFiltroVendedor(escopo, undefined),
        },
        _sum: { vlrTotal: true, vlrDev: true },
      });
      if (grupos.length === 0) {
        throw new NotFoundException(
          `Nenhuma venda encontrada em ${String(input.mesBase).padStart(2, '0')}/${input.anoBase}`,
        );
      }

      const produtoIds = [
        ...new Set(grupos.map((g) => g.produtoId).filter((id): id is string => !!id)),
      ];
      const produtos = produtoIds.length
        ? await tx.produto.findMany({
            where: { id: { in: produtoIds } },
            select: { id: true, categoriaId: true },
          })
        : [];
      const categoriaPorProduto = new Map(produtos.map((p) => [p.id, p.categoriaId]));

      const totalPorVendedor = new Map<string, number>();
      const categoriaPorVendedor = new Map<string, Map<string, number>>();
      for (const g of grupos) {
        if (!g.vendedorId) continue;
        const liquido = (g._sum.vlrTotal ?? 0) - (g._sum.vlrDev ?? 0);
        totalPorVendedor.set(g.vendedorId, (totalPorVendedor.get(g.vendedorId) ?? 0) + liquido);
        const categoriaId = g.produtoId ? categoriaPorProduto.get(g.produtoId) : null;
        if (!categoriaId) continue;
        const porCategoria = categoriaPorVendedor.get(g.vendedorId) ?? new Map<string, number>();
        porCategoria.set(categoriaId, (porCategoria.get(categoriaId) ?? 0) + liquido);
        categoriaPorVendedor.set(g.vendedorId, porCategoria);
      }

      const vendedores = await tx.vendedor.findMany({
        where: {
          id: { in: [...totalPorVendedor.keys()] },
          empresaId,
          deletedAt: null,
          ativo: true,
          tipo: 'vendedor',
        },
        select: { id: true, nome: true, nomeReduzido: true },
      });

      const categoriaIds = new Set<string>();
      for (const m of categoriaPorVendedor.values()) {
        for (const id of m.keys()) categoriaIds.add(id);
      }
      // Só categoria marcada como usada tem linha — a mesma regra do dashboard.
      const categoriasInfo =
        input.modo === 'categoria' && categoriaIds.size
          ? await tx.categoria.findMany({
              where: { id: { in: [...categoriaIds] }, usado: true },
              select: { id: true, codigoErp: true, descricao: true },
            })
          : [];
      const infoCategoria = new Map(categoriasInfo.map((c) => [c.id, c]));

      const jaExistem = await tx.objetivoVendedorMes.findMany({
        where: {
          empresaId,
          mes: input.mesDestino,
          ano: input.anoDestino,
          deletedAt: null,
          vendedorId: { in: vendedores.map((v) => v.id) },
        },
        select: { vendedorId: true },
      });
      const ocupados = new Set(jaExistem.map((o) => o.vendedorId));

      const linhas = vendedores
        .map((v) => {
          const realizadoBase = arredondar(totalPorVendedor.get(v.id) ?? 0);
          const categorias =
            input.modo === 'categoria'
              ? [...(categoriaPorVendedor.get(v.id) ?? new Map<string, number>())]
                  .flatMap(([id, valor]) => {
                    const info = infoCategoria.get(id);
                    return info && valor > 0
                      ? [
                          {
                            categoriaId: id,
                            codigoErp: info.codigoErp,
                            descricao: info.descricao,
                            valor: ajustar(valor),
                          },
                        ]
                      : [];
                  })
                  .sort((a, b) => a.codigoErp.localeCompare(b.codigoErp))
              : [];
          return {
            vendedorId: v.id,
            nome: v.nomeReduzido || v.nome,
            realizadoBase,
            valor: ajustar(realizadoBase),
            jaExiste: ocupados.has(v.id),
            categorias,
          };
        })
        // Vendedor sem venda líquida no período não ganha meta de R$ 0.
        .filter((l) => l.realizadoBase > 0)
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

      const novos = linhas.filter((l) => !l.jaExiste);
      if (!input.simular) {
        for (const l of novos) {
          await tx.objetivoVendedorMes.create({
            data: {
              empresaId,
              vendedorId: l.vendedorId,
              mes: input.mesDestino,
              ano: input.anoDestino,
              valor: l.valor,
              origem: 'realizado',
              origemParametros: {
                mesOrigem: input.mesBase,
                anoOrigem: input.anoBase,
                percentual: input.percIncremento,
                modo: input.modo,
                valorOrigem: l.realizadoBase,
                valorCalculado: l.valor,
              } satisfies ObjetivoOrigemParametros,
              createdBy: user.id,
              updatedBy: user.id,
              categorias: {
                create: l.categorias.map((c) => ({
                  empresaId,
                  categoriaId: c.categoriaId,
                  valor: c.valor,
                  createdBy: user.id,
                  updatedBy: user.id,
                })),
              },
            },
          });
        }
      }

      return {
        simulado: input.simular,
        gerados: input.simular ? 0 : novos.length,
        pulados: linhas.length - novos.length,
        totalBase: arredondar(linhas.reduce((a, l) => a + l.realizadoBase, 0)),
        totalProposto: arredondar(novos.reduce((a, l) => a + l.valor, 0)),
        linhas,
      };
    });
  }

  /**
   * Dashboard Comercial: objetivo (ObjetivoVendedorMes/Categoria) vs realizado
   * (agregado ao vivo de notas_saida_itens), no escopo hierárquico do usuário
   * combinado com o vendedorId da query (omitido = agrega o escopo inteiro).
   * Realizado por item = vlrTotal − vlrDev (aproximação do vlr_liquido do
   * legado: o campo item-level vlr_bruto do legado não foi importado, só
   * vlr_total, que já é o valor líquido de desconto).
   *
   * O que entra vem de `corteDeVenda`: até então o realizado somava
   * item de qualquer nota — comodato, devolução e nota sem financeiro
   * inclusive —, o que dava um realizado maior do que o das Consultas para o
   * mesmo mês.
   */
  async dashboard(empresaId: string, user: AuthenticatedUser, query: ObjetivoDashboardQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const venda = await corteDeVenda(tx, empresaId);
      const filtroVendedor = combinarFiltroVendedor(escopo, vendedoresDoFiltro(query));

      const objetivos = await tx.objetivoVendedorMes.findMany({
        where: {
          empresaId,
          deletedAt: null,
          ativo: true,
          mes: query.mes,
          ano: query.ano,
          ...filtroVendedor,
        },
        include: { categorias: { where: { deletedAt: null } } },
      });
      const objetivoValor = objetivos.reduce((acc, o) => acc + o.valor, 0);
      const objetivoClientes = objetivos.reduce((acc, o) => acc + (o.numeroCliente ?? 0), 0);
      const objetivoPorCategoria = new Map<string, number>();
      for (const o of objetivos) {
        for (const c of o.categorias) {
          objetivoPorCategoria.set(
            c.categoriaId,
            (objetivoPorCategoria.get(c.categoriaId) ?? 0) + c.valor,
          );
        }
      }

      // O município vem do cadastro do cliente e recorta o que foi vendido e a
      // base de clientes. O objetivo fica de fora: a meta é por vendedor/mês,
      // não existe meta por município — a tela diz isso ao lado do card.
      const filtroMunicipio = query.municipio
        ? { cliente: { municipio: query.municipio } }
        : {};
      const itensWhere = {
        empresaId,
        ...venda.item,
        ano: query.ano,
        mes: query.mes,
        ...filtroVendedor,
        ...filtroMunicipio,
      };
      const [gruposPorProduto, clientesPositivadosGrupos, baseTotal] =
        await Promise.all([
          tx.notaSaidaItem.groupBy({
            by: ['produtoId'],
            where: itensWhere,
            _sum: { vlrTotal: true, vlrDev: true },
          }),
          tx.notaSaidaItem.groupBy({
            by: ['clienteId'],
            where: { ...itensWhere, clienteId: { not: null } },
          }),
          tx.cliente.count({
            where: {
              empresaId,
              deletedAt: null,
              ativo: true,
              ...filtroVendedor,
              ...(query.municipio ? { municipio: query.municipio } : {}),
            },
          }),
        ]);

      const produtoIds = gruposPorProduto
        .map((g) => g.produtoId)
        .filter((id): id is string => id !== null);
      const produtos = produtoIds.length
        ? await tx.produto.findMany({
            where: { id: { in: produtoIds } },
            select: { id: true, categoriaId: true },
          })
        : [];
      const categoriaPorProduto = new Map(produtos.map((p) => [p.id, p.categoriaId]));

      let realizadoValor = 0;
      let devolucaoTotal = 0;
      const realizadoPorCategoria = new Map<string, number>();
      for (const g of gruposPorProduto) {
        const total = g._sum.vlrTotal ?? 0;
        const dev = g._sum.vlrDev ?? 0;
        const liquido = total - dev;
        realizadoValor += liquido;
        devolucaoTotal += dev;
        const categoriaId = g.produtoId ? categoriaPorProduto.get(g.produtoId) : null;
        if (categoriaId) {
          realizadoPorCategoria.set(categoriaId, (realizadoPorCategoria.get(categoriaId) ?? 0) + liquido);
        }
      }

      const categoriaIds = new Set([...objetivoPorCategoria.keys(), ...realizadoPorCategoria.keys()]);
      // Só as categorias marcadas como **usadas** entram na tabela (a marcação
      // é de Cadastros > Categorias). São 21 das 29 raízes: o resto é
      // categoria que o ERP carrega mas a empresa não acompanha, e listá-las
      // afundava as que importam.
      //
      // O KPI "Realizado" agora exclui as mesmas categorias recusadas, então
      // os dois números partem da mesma venda. O que ainda pode separá-los é
      // a categoria em branco (nem sim, nem não): ela entra no KPI, porque
      // ninguém disse que não serve, mas não tem linha própria aqui.
      const categoriasInfo = categoriaIds.size
        ? await tx.categoria.findMany({
            where: { id: { in: [...categoriaIds] }, usado: true },
            select: { id: true, codigoErp: true, descricao: true },
          })
        : [];
      const categorias = categoriasInfo
        .map((c) => ({
          categoriaId: c.id,
          codigoErp: c.codigoErp,
          descricao: c.descricao,
          realizado: realizadoPorCategoria.get(c.id) ?? 0,
          objetivo: objetivoPorCategoria.get(c.id) ?? 0,
        }))
        .sort((a, b) => a.codigoErp.localeCompare(b.codigoErp));

      const clientesPositivados = clientesPositivadosGrupos.length;
      const perc = (num: number, den: number) => (den > 0 ? Math.round((num * 10000) / den) / 100 : 0);

      return {
        objetivoValor,
        realizadoValor,
        percRealizado: perc(realizadoValor, objetivoValor),
        objetivoClientes,
        clientesPositivados,
        percClientes: perc(clientesPositivados, objetivoClientes),
        baseTotal,
        percBase: perc(clientesPositivados, baseTotal),
        devolucaoTotal,
        municipio: query.municipio ?? null,
        categorias,
      };
    });
  }

  /**
   * O que compõe um realizado do Dashboard: produtos e clientes, e o
   * cruzamento dos dois. Com `categoriaId`, é uma linha de "Vendas
   * Categoria" do Comercial (ou uma categoria do detalhe de vendedor do
   * Gerencial); sem ela, é o total inteiro — o detalhe de vendedor do
   * Gerencial abre por cliente.
   *
   * Os filtros, o escopo e o corte de venda são os de `dashboard` e de
   * `dashboardGerencialVendedor` — o número do detalhe tem de fechar com o
   * da linha clicada, senão a tela se desmente. A categoria entra em `AND`
   * com o corte: `venda.item` já tem um `OR` sobre o produto, e espalhar
   * outra condição de produto por cima apagaria a dele.
   *
   * Sem categoria, item sem produto vinculado também conta no total (como
   * no realizado do vendedor) e aparece como produto nulo.
   */
  async dashboardComposicao(
    empresaId: string,
    user: AuthenticatedUser,
    categoriaId: string | null,
    query: ObjetivoDashboardQuery,
  ): Promise<ObjetivoDashboardCategoriaDetalhe> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const categoria = categoriaId
        ? await tx.categoria.findFirst({
            where: { id: categoriaId, empresaId },
            select: { id: true, codigoErp: true, descricao: true },
          })
        : null;
      if (categoriaId && !categoria) {
        throw new NotFoundException('Categoria não encontrada');
      }

      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const venda = await corteDeVenda(tx, empresaId);
      const filtroVendedor = combinarFiltroVendedor(escopo, vendedoresDoFiltro(query));

      const grupos = await tx.notaSaidaItem.groupBy({
        by: ['produtoId', 'clienteId'],
        where: {
          empresaId,
          ano: query.ano,
          mes: query.mes,
          ...filtroVendedor,
          ...(query.municipio
            ? { cliente: { municipio: query.municipio } }
            : {}),
          AND: [
            venda.item,
            ...(categoriaId ? [{ produto: { is: { categoriaId } } }] : []),
          ],
        },
        _sum: {
          vlrTotal: true,
          vlrDev: true,
          quantidade: true,
          quantidadeDev: true,
          vlrDesconto: true,
        },
      });

      const arredondar = (v: number) => Math.round(v * 100) / 100;
      // Desconto médio ponderado pelo valor (20/11/2026): desconto ÷ (vendido
      // + desconto), sobre o que foi faturado — a devolução não entra.
      const desconto = (d: { desconto: number; vendido: number }) =>
        d.vendido + d.desconto > 0
          ? Math.round((d.desconto / (d.vendido + d.desconto)) * 1000) / 10
          : null;
      const brutos = grupos.map((g) => ({
        desconto: g._sum.vlrDesconto ?? 0,
        vendido: g._sum.vlrTotal ?? 0,
      }));
      const itens = grupos.map((g, k) => ({
        produtoId: g.produtoId,
        clienteId: g.clienteId,
        quantidade: (g._sum.quantidade ?? 0) - (g._sum.quantidadeDev ?? 0),
        realizado: arredondar((g._sum.vlrTotal ?? 0) - (g._sum.vlrDev ?? 0)),
        descontoMedio: desconto(brutos[k]),
      }));
      const somar = (
        mapa: Map<string | null, { desconto: number; vendido: number }>,
        chave: string | null,
        k: number,
      ) => {
        const atual = mapa.get(chave) ?? { desconto: 0, vendido: 0 };
        atual.desconto += brutos[k].desconto;
        atual.vendido += brutos[k].vendido;
        mapa.set(chave, atual);
      };
      const descPorProduto = new Map<string | null, { desconto: number; vendido: number }>();
      const descPorCliente = new Map<string | null, { desconto: number; vendido: number }>();
      const qtdPorCliente = new Map<string | null, number>();
      grupos.forEach((g, k) => {
        somar(descPorProduto, g.produtoId, k);
        somar(descPorCliente, g.clienteId, k);
        qtdPorCliente.set(
          g.clienteId,
          (qtdPorCliente.get(g.clienteId) ?? 0) + itens[k].quantidade,
        );
      });
      const descontoTotal = desconto(
        brutos.reduce(
          (acc, b) => ({
            desconto: acc.desconto + b.desconto,
            vendido: acc.vendido + b.vendido,
          }),
          { desconto: 0, vendido: 0 },
        ),
      );
      const descontoDe = (
        mapa: Map<string | null, { desconto: number; vendido: number }>,
        chave: string | null,
      ) => {
        const d = mapa.get(chave);
        return d ? desconto(d) : null;
      };

      const semNulos = (ids: (string | null)[]) => [
        ...new Set(ids.filter((id): id is string => id !== null)),
      ];
      const [produtosInfo, clientesInfo] = await Promise.all([
        tx.produto.findMany({
          where: { id: { in: semNulos(itens.map((i) => i.produtoId)) } },
          select: { id: true, codigoErp: true, descricao: true, unidade: true },
        }),
        tx.cliente.findMany({
          where: { id: { in: semNulos(itens.map((i) => i.clienteId)) } },
          select: {
            id: true,
            codigoErp: true,
            razaoSocial: true,
            nomeFantasia: true,
            municipio: true,
          },
        }),
      ]);

      const porProduto = new Map<
        string | null,
        { quantidade: number; realizado: number }
      >();
      const porCliente = new Map<string | null, number>();
      for (const i of itens) {
        const p = porProduto.get(i.produtoId) ?? {
          quantidade: 0,
          realizado: 0,
        };
        p.quantidade += i.quantidade;
        p.realizado += i.realizado;
        porProduto.set(i.produtoId, p);
        porCliente.set(
          i.clienteId,
          (porCliente.get(i.clienteId) ?? 0) + i.realizado,
        );
      }

      const semProduto = porProduto.get(null);
      const produtos = [
        ...produtosInfo.map((p) => ({
          id: p.id,
          codigo: p.codigoErp,
          descricao: p.descricao,
          unidade: p.unidade,
          quantidade: porProduto.get(p.id)?.quantidade ?? 0,
          realizado: arredondar(porProduto.get(p.id)?.realizado ?? 0),
          descontoMedio: descontoDe(descPorProduto, p.id),
        })),
        ...(semProduto
          ? [
              {
                id: null,
                codigo: null,
                descricao: '(Item sem produto vinculado)',
                unidade: null,
                quantidade: semProduto.quantidade,
                realizado: arredondar(semProduto.realizado),
                descontoMedio: descontoDe(descPorProduto, null),
              },
            ]
          : []),
      ].sort((a, b) => b.realizado - a.realizado);

      const clientes = [
        ...clientesInfo.map((c) => ({
          id: c.id,
          codigo: c.codigoErp,
          nome: c.nomeFantasia || c.razaoSocial,
          municipio: c.municipio,
          quantidade: qtdPorCliente.get(c.id) ?? 0,
          realizado: arredondar(porCliente.get(c.id) ?? 0),
          descontoMedio: descontoDe(descPorCliente, c.id),
        })),
        ...(porCliente.has(null)
          ? [
              {
                id: null,
                codigo: null,
                nome: '(Sem cliente vinculado)',
                municipio: null,
                quantidade: qtdPorCliente.get(null) ?? 0,
                realizado: arredondar(porCliente.get(null) ?? 0),
                descontoMedio: descontoDe(descPorCliente, null),
              },
            ]
          : []),
      ].sort((a, b) => b.realizado - a.realizado);

      return {
        categoria,
        realizado: arredondar(itens.reduce((acc, i) => acc + i.realizado, 0)),
        produtos,
        clientes,
        itens,
        descontoMedio: descontoTotal,
      };
    });
  }

  /**
   * Municípios com venda no período — as opções do filtro de município do
   * Dashboard Comercial. Listar a carteira inteira encheria o select de
   * cidades que deixariam a tela zerada; aqui só entra quem tem movimento no
   * mês/ano (e no vendedor, quando escolhido).
   */
  async municipiosDashboard(
    empresaId: string,
    user: AuthenticatedUser,
    query: ObjetivoDashboardMunicipiosQuery,
  ): Promise<string[]> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const venda = await corteDeVenda(tx, empresaId);
      const filtroVendedor = combinarFiltroVendedor(escopo, vendedoresDoFiltro(query));

      const grupos = await tx.notaSaidaItem.groupBy({
        by: ['clienteId'],
        where: {
          empresaId,
          ...venda.item,
          ano: query.ano,
          mes: query.mes,
          clienteId: { not: null },
          ...filtroVendedor,
        },
      });
      const clienteIds = grupos
        .map((g) => g.clienteId)
        .filter((id): id is string => id !== null);
      if (clienteIds.length === 0) return [];

      const clientes = await tx.cliente.findMany({
        where: { id: { in: clienteIds }, empresaId, municipio: { not: null } },
        select: { municipio: true },
        distinct: ['municipio'],
        orderBy: { municipio: 'asc' },
      });
      return clientes
        .map((c) => c.municipio)
        .filter((m): m is string => !!m && m.trim() !== '');
    });
  }

  /**
   * Dashboard Gerencial: o mesmo mês visto por vendedor — objetivo e
   * realizado, tanto em valor quanto em positivação de clientes.
   *
   * `clientesSemVendedor` conta cliente ativo que ninguém está atendendo: sem
   * vendedor no cadastro **ou** apontando para vendedor inativo/excluído — o
   * segundo caso é o que aparece quando alguém sai da equipe e a carteira não
   * é redistribuída, e some da conta se olharmos só o campo nulo. Só faz
   * sentido para quem enxerga a base inteira: num escopo restrito esses
   * clientes não estão na carteira de ninguém do time, e o número sai zerado
   * em vez de contar gente de fora.
   */
  /**
   * A venda líquida do mês por vendedor e dia, com o mesmo corte e o mesmo
   * recorte de `dashboardGerencial`: a soma dos dias fecha com o realizado
   * dele. É o que o e-mail de metas divide em semanas.
   */
  async vendasPorDia(
    empresaId: string,
    user: AuthenticatedUser,
    query: DashboardGerencialQuery,
  ): Promise<{ vendedorId: string; dia: string; valor: number }[]> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const venda = await corteDeVenda(tx, empresaId);
      const grupos = await tx.notaSaidaItem.groupBy({
        by: ['vendedorId', 'dtEmissao'],
        where: {
          empresaId,
          ...venda.item,
          ano: query.ano,
          mes: query.mes,
          ...combinarFiltroVendedor(escopo, vendedoresDoFiltro(query)),
        },
        _sum: { vlrTotal: true, vlrDev: true },
      });
      return grupos.flatMap((g) =>
        g.vendedorId && g.dtEmissao
          ? [
              {
                vendedorId: g.vendedorId,
                dia: g.dtEmissao.toISOString().slice(0, 10),
                valor: (g._sum.vlrTotal ?? 0) - (g._sum.vlrDev ?? 0),
              },
            ]
          : [],
      );
    });
  }

  async dashboardGerencial(
    empresaId: string,
    user: AuthenticatedUser,
    query: DashboardGerencialQuery,
  ): Promise<DashboardGerencial> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const venda = await corteDeVenda(tx, empresaId);
      const filtroVendedor = combinarFiltroVendedor(escopo, vendedoresDoFiltro(query));

      const itensWhere = {
        empresaId,
        ...venda.item,
        ano: query.ano,
        mes: query.mes,
        ...filtroVendedor,
      };

      const [
        objetivos,
        porVendedor,
        positivacaoGrupos,
        baseTotal,
        clientesSemVendedor,
        notasGrupos,
      ] = await Promise.all([
        tx.objetivoVendedorMes.findMany({
          where: {
            empresaId,
            deletedAt: null,
            ativo: true,
            mes: query.mes,
            ano: query.ano,
            ...filtroVendedor,
          },
          select: { vendedorId: true, valor: true, numeroCliente: true },
        }),
        tx.notaSaidaItem.groupBy({
          by: ['vendedorId'],
          where: itensWhere,
          _sum: { vlrTotal: true, vlrDev: true },
        }),
        // Um par (vendedor, cliente) por linha: a contagem de clientes
        // distintos de cada vendedor sai do tamanho de cada grupo.
        tx.notaSaidaItem.groupBy({
          by: ['vendedorId', 'clienteId'],
          where: { ...itensWhere, clienteId: { not: null } },
        }),
        tx.cliente.count({
          where: { empresaId, deletedAt: null, ativo: true, ...filtroVendedor },
        }),
        escopo === null
          ? tx.cliente.count({
              where: {
                empresaId,
                deletedAt: null,
                ativo: true,
                ...CLIENTE_SEM_VENDEDOR_ATIVO,
              },
            })
          : Promise.resolve(0),
        // O divisor do ticket (total de vendas ÷ número de vendas) conta a
        // nota pelos **itens** que o realizado soma, e não pelo cabeçalho: uma
        // nota só de comodato, bonificação ou categoria não acompanhada entra
        // com zero no realizado e, contada aqui, puxava o ticket para baixo
        // (09/2026: 147 de 621 notas nessa situação). O par com o vendedor é
        // para seguir o realizado, que descarta item sem vendedor.
        tx.notaSaidaItem.groupBy({
          by: ['notaSaidaId', 'vendedorId'],
          where: itensWhere,
        }),
      ]);
      const totalNotas = new Set(
        notasGrupos.filter((g) => g.vendedorId).map((g) => g.notaSaidaId),
      ).size;

      const objetivoPorVendedor = new Map<
        string,
        { valor: number; clientes: number }
      >();
      for (const o of objetivos) {
        const atual = objetivoPorVendedor.get(o.vendedorId) ?? {
          valor: 0,
          clientes: 0,
        };
        atual.valor += o.valor;
        atual.clientes += o.numeroCliente ?? 0;
        objetivoPorVendedor.set(o.vendedorId, atual);
      }

      const realizadoPorVendedor = new Map<string, number>();
      let devolucao = 0;
      for (const g of porVendedor) {
        if (!g.vendedorId) continue;
        const liquido = (g._sum.vlrTotal ?? 0) - (g._sum.vlrDev ?? 0);
        realizadoPorVendedor.set(
          g.vendedorId,
          (realizadoPorVendedor.get(g.vendedorId) ?? 0) + liquido,
        );
        devolucao += g._sum.vlrDev ?? 0;
      }

      const positivacaoPorVendedor = new Map<string, number>();
      for (const g of positivacaoGrupos) {
        if (!g.vendedorId) continue;
        positivacaoPorVendedor.set(
          g.vendedorId,
          (positivacaoPorVendedor.get(g.vendedorId) ?? 0) + 1,
        );
      }

      // Entra na tabela quem tem meta ou movimento no período — vendedor sem
      // nenhum dos dois não tem o que acompanhar.
      const vendedorIds = [
        ...new Set([
          ...objetivoPorVendedor.keys(),
          ...realizadoPorVendedor.keys(),
          ...positivacaoPorVendedor.keys(),
        ]),
      ];
      const vendedores = vendedorIds.length
        ? await tx.vendedor.findMany({
            where: {
              id: { in: vendedorIds },
              empresaId,
              deletedAt: null,
              // Linha é vendedor — **ou qualquer cadastro com venda no
              // período**. Supervisor e gerente aparecem como agrupador do
              // time, mas há supervisor com carteira própria (CBA: ESCRITORIO,
              // CLERIA...): cortar por `tipo` tirava a venda dele da tabela e
              // o rodapé deixava de fechar com o cartão Realizado.
              OR: [
                { tipo: 'vendedor' },
                {
                  id: {
                    in: [
                      ...realizadoPorVendedor.keys(),
                      ...positivacaoPorVendedor.keys(),
                    ],
                  },
                },
              ],
              // `usaDashboard` é a resposta do cadastro para "este vendedor
              // participa do acompanhamento gerencial?". O campo existe desde
              // sempre e está documentado no schema como "aparece nas telas
              // gerenciais (dashboard/objetivos)" — mas **nenhuma tela o
              // respeitava**: era só um filtro opcional da lista de
              // vendedores. Por isso os cadastros de sistema (ESCRITÓRIO,
              // E-COMMERCE) e quem não tem carteira apareciam aqui como se
              // fossem time de venda.
              //
              // Isto tira a **linha** deles da tabela, que é o que o campo
              // promete. Os cartões do topo continuam somando a operação
              // inteira: são o resultado da empresa, e escondê-lo aqui faria
              // o Dashboard Gerencial divergir do Comercial e das Consultas
              // para a mesma pergunta.
              usaDashboard: true,
            },
            select: {
              id: true,
              nome: true,
              nomeReduzido: true,
              // O lugar na hierarquia acompanha cada linha: é o que permite a
              // tela agrupar por supervisor e gerente sem uma segunda
              // consulta, e sai de graça nesta mesma leitura.
              tipo: true,
              superiorId: true,
            },
          })
        : [];

      // Quem chefia os vendedores desta tela — é o que dá nome aos grupos. Não
      // vira linha: supervisor e gerente não têm venda própria (a venda é
      // sempre do supervisionado que atende o cliente).
      const responsavelIds = [
        ...new Set(
          vendedores
            .map((v) => v.superiorId)
            .filter((id): id is string => !!id),
        ),
      ];
      const responsaveis = responsavelIds.length
        ? (
            await tx.vendedor.findMany({
              where: { id: { in: responsavelIds }, empresaId, deletedAt: null },
              select: { id: true, nome: true, nomeReduzido: true, tipo: true },
            })
          )
            .map((r) => ({
              id: r.id,
              nome: r.nomeReduzido || r.nome,
              tipo: 'superior' as const,
            }))
        : [];

      const perc = (num: number, den: number) =>
        den > 0 ? Math.round((num * 10000) / den) / 100 : 0;
      const linhas = vendedores
        .map((v) => {
          const metaVendedor = objetivoPorVendedor.get(v.id);
          const objetivo = metaVendedor?.valor ?? 0;
          const realizado =
            Math.round((realizadoPorVendedor.get(v.id) ?? 0) * 100) / 100;
          const positivacaoObjetivo = metaVendedor?.clientes ?? 0;
          const positivacaoRealizado = positivacaoPorVendedor.get(v.id) ?? 0;
          return {
            vendedorId: v.id,
            nome: v.nomeReduzido || v.nome,
            tipo: v.tipo,
            superiorId: v.superiorId,
            positivacaoObjetivo,
            positivacaoRealizado,
            percPositivacao: perc(positivacaoRealizado, positivacaoObjetivo),
            objetivo,
            realizado,
            percRealizado: perc(realizado, objetivo),
          };
        })
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

      const realizado =
        Math.round(
          [...realizadoPorVendedor.values()].reduce((a, b) => a + b, 0) * 100,
        ) / 100;
      const objetivo = [...objetivoPorVendedor.values()].reduce(
        (acc, o) => acc + o.valor,
        0,
      );
      const objetivoClientes = [...objetivoPorVendedor.values()].reduce(
        (acc, o) => acc + o.clientes,
        0,
      );
      // O cartão é a **soma das linhas**, não o total de clientes distintos:
      // quem comprou de dois vendedores no mês conta uma vez em cada carteira
      // — é como o sistema anterior contava e bate com o rodapé da tabela
      // (decisão do usuário em 2026-09-30).
      const clientesPositivados = [...positivacaoPorVendedor.values()].reduce(
        (a, b) => a + b,
        0,
      );

      return {
        periodo: {
          mes: query.mes,
          ano: query.ano,
          label: `${String(query.mes).padStart(2, '0')}/${query.ano}`,
        },
        resumo: {
          realizado,
          objetivo,
          percRealizado: perc(realizado, objetivo),
          clientesPositivados,
          objetivoClientes,
          percClientes: perc(clientesPositivados, objetivoClientes),
          devolucao: Math.round(devolucao * 100) / 100,
          baseTotal,
          percBase: perc(clientesPositivados, baseTotal),
          clientesSemVendedor,
          totalNotas,
          ticketMedio:
            totalNotas > 0
              ? Math.round((realizado / totalNotas) * 100) / 100
              : 0,
        },
        linhas,
        responsaveis,
        agruparPorHierarquia: await this.parametros.obterBoolean(
          empresaId,
          'DASHBOARD_GERENCIAL_HIERARQUIA',
          true,
        ),
      };
    });
  }

  /**
   * Detalhe de uma linha do Dashboard Gerencial: o mês daquele vendedor
   * repartido por categoria de produto.
   *
   * O vendedor passa pelo mesmo `combinarFiltroVendedor` da listagem — pedir
   * o id de alguém fora do escopo devolve tudo zerado, não a carteira do
   * outro. Categoria só com meta e categoria só com venda entram as duas.
   */
  async dashboardGerencialVendedor(
    empresaId: string,
    user: AuthenticatedUser,
    vendedorId: string,
    query: DashboardGerencialVendedorQuery,
  ): Promise<DashboardGerencialVendedor> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const venda = await corteDeVenda(tx, empresaId);
      const filtroVendedor = combinarFiltroVendedor(escopo, vendedorId);
      const noEscopo = escopo === null || escopo.includes(vendedorId);

      const vendedor = noEscopo
        ? await tx.vendedor.findFirst({
            where: { id: vendedorId, empresaId, deletedAt: null },
            select: { id: true, nome: true, nomeReduzido: true },
          })
        : null;
      if (!vendedor) throw new NotFoundException('Vendedor não encontrado');

      const [objetivos, gruposPorProduto] = await Promise.all([
        tx.objetivoVendedorMes.findMany({
          where: {
            empresaId,
            deletedAt: null,
            ativo: true,
            mes: query.mes,
            ano: query.ano,
            ...filtroVendedor,
          },
          include: { categorias: { where: { deletedAt: null } } },
        }),
        tx.notaSaidaItem.groupBy({
          by: ['produtoId'],
          where: {
            empresaId,
            ...venda.item,
            ano: query.ano,
            mes: query.mes,
            ...filtroVendedor,
          },
          _sum: { vlrTotal: true, vlrDev: true },
        }),
      ]);

      const objetivo = objetivos.reduce((acc, o) => acc + o.valor, 0);
      const objetivoPorCategoria = new Map<string, number>();
      for (const o of objetivos) {
        for (const c of o.categorias) {
          objetivoPorCategoria.set(
            c.categoriaId,
            (objetivoPorCategoria.get(c.categoriaId) ?? 0) + c.valor,
          );
        }
      }

      const produtoIds = gruposPorProduto
        .map((g) => g.produtoId)
        .filter((id): id is string => id !== null);
      const produtos = produtoIds.length
        ? await tx.produto.findMany({
            where: { id: { in: produtoIds } },
            select: { id: true, categoriaId: true },
          })
        : [];
      const categoriaPorProduto = new Map(
        produtos.map((p) => [p.id, p.categoriaId]),
      );

      let realizado = 0;
      let realizadoSemCategoria = 0;
      const realizadoPorCategoria = new Map<string, number>();
      for (const g of gruposPorProduto) {
        const liquido = (g._sum.vlrTotal ?? 0) - (g._sum.vlrDev ?? 0);
        realizado += liquido;
        const categoriaId = g.produtoId
          ? categoriaPorProduto.get(g.produtoId)
          : null;
        if (categoriaId) {
          realizadoPorCategoria.set(
            categoriaId,
            (realizadoPorCategoria.get(categoriaId) ?? 0) + liquido,
          );
        } else {
          realizadoSemCategoria += liquido;
        }
      }

      const categoriaIds = new Set([
        ...objetivoPorCategoria.keys(),
        ...realizadoPorCategoria.keys(),
      ]);
      const categoriasInfo = categoriaIds.size
        ? await tx.categoria.findMany({
            where: { id: { in: [...categoriaIds] } },
            select: { id: true, codigoErp: true, descricao: true },
          })
        : [];

      const arredondar = (v: number) => Math.round(v * 100) / 100;
      const perc = (num: number, den: number) =>
        den > 0 ? Math.round((num * 10000) / den) / 100 : 0;

      const categorias = categoriasInfo
        .map((c) => {
          const objetivoCategoria = objetivoPorCategoria.get(c.id) ?? 0;
          const realizadoCategoria = arredondar(
            realizadoPorCategoria.get(c.id) ?? 0,
          );
          return {
            categoriaId: c.id,
            codigoErp: c.codigoErp,
            descricao: c.descricao,
            objetivo: objetivoCategoria,
            realizado: realizadoCategoria,
            percRealizado: perc(realizadoCategoria, objetivoCategoria),
          };
        })
        .sort((a, b) => a.codigoErp.localeCompare(b.codigoErp));

      return {
        vendedorId: vendedor.id,
        nome: vendedor.nomeReduzido || vendedor.nome,
        periodo: {
          mes: query.mes,
          ano: query.ano,
          label: `${String(query.mes).padStart(2, '0')}/${query.ano}`,
        },
        objetivo,
        realizado: arredondar(realizado),
        percRealizado: perc(arredondar(realizado), objetivo),
        categorias,
        realizadoSemCategoria: arredondar(realizadoSemCategoria),
      };
    });
  }

  /**
   * Quem são os clientes contados no card "Clientes sem vendedor ativo".
   *
   * Segue a mesma regra de visibilidade do card: num escopo restrito esses
   * clientes não estão na carteira de ninguém do time, o card mostra zero e
   * aqui a lista sai vazia — não é a lista de outra pessoa para conferir.
   *
   * A data exibida é a mais recente entre `cliente.ultimaCompra` (histórico
   * vindo do import) e a última nota na base: nos dados de hoje há cliente
   * com uma e não a outra, e o que o gestor quer saber é há quanto tempo
   * aquele cliente não compra, venha o dado de onde vier.
   */
  async clientesSemVendedor(
    empresaId: string,
    user: AuthenticatedUser,
  ): Promise<DashboardGerencialClientesSemVendedor> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const venda = await corteDeVenda(tx, empresaId);
      if (escopo !== null) {
        return { total: 0, limite: LIMITE_CLIENTES_SEM_VENDEDOR, linhas: [] };
      }

      const where = {
        empresaId,
        deletedAt: null,
        ativo: true,
        ...CLIENTE_SEM_VENDEDOR_ATIVO,
      };
      const [total, clientes] = await Promise.all([
        tx.cliente.count({ where }),
        tx.cliente.findMany({
          where,
          select: {
            id: true,
            codigoErp: true,
            razaoSocial: true,
            cnpjCpf: true,
            ultimaCompra: true,
          },
          orderBy: { razaoSocial: 'asc' },
          take: LIMITE_CLIENTES_SEM_VENDEDOR,
        }),
      ]);

      const notas = clientes.length
        ? await tx.notaSaida.groupBy({
            by: ['clienteId'],
            where: {
              empresaId,
              ...venda.nota,
              clienteId: { in: clientes.map((c) => c.id) },
            },
            _max: { dtEmissao: true },
          })
        : [];
      const ultimaNotaPorCliente = new Map<string, Date>();
      for (const n of notas) {
        if (n.clienteId && n._max.dtEmissao) {
          ultimaNotaPorCliente.set(n.clienteId, n._max.dtEmissao);
        }
      }

      const linhas = clientes
        .map((c) => {
          const ultimaNota = ultimaNotaPorCliente.get(c.id) ?? null;
          const maisRecente =
            c.ultimaCompra && ultimaNota
              ? c.ultimaCompra > ultimaNota
                ? c.ultimaCompra
                : ultimaNota
              : (c.ultimaCompra ?? ultimaNota);
          return {
            clienteId: c.id,
            codigo: c.codigoErp,
            nome: c.razaoSocial,
            cnpjCpf: c.cnpjCpf,
            ultimaCompra: maisRecente ? maisRecente.toISOString() : null,
          };
        })
        // Quem comprou mais recentemente primeiro: é o cliente ativo que está
        // sem dono agora. Sem compra nenhuma vai para o fim da lista.
        .sort((a, b) => (b.ultimaCompra ?? '').localeCompare(a.ultimaCompra ?? ''));

      return { total, limite: LIMITE_CLIENTES_SEM_VENDEDOR, linhas };
    });
  }
}
