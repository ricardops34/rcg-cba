import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import { resolverEscopoVendedores } from '../../common/escopo/escopo-vendedores';
import {
  corteDeVenda,
  JOIN_CATEGORIA_DO_ITEM_SQL,
} from '../../common/vendas/venda-analitica';
import type {
  BaseVendedor,
  ConsultaEvolucaoQuery,
  ConsultaEvolucaoResultado,
  ConsultaVendasCategoriaQuery,
  ConsultaVendasCategoriaResultado,
  ConsultaVendasClienteQuery,
  ConsultaVendasCnaeDetalheLinha,
  ConsultaVendasCnaeDetalheQuery,
  ConsultaVendasCnaeDetalheResultado,
  ConsultaVendasCnaeQuery,
  ConsultaVendasCnaeResultado,
  ConsultaVendasColuna,
  ConsultaVendasLinha,
  ConsultaVendasNoCategoria,
  ConsultaVendasNoCnae,
  ConsultaVendasProdutoQuery,
  ConsultaVendasResultado,
  ConsultaVendasVendedorQuery,
  EvolucaoVendasNo,
  EvolucaoVendasOpcoes,
  EvolucaoVendasQuery,
  EvolucaoVendasResultado,
  FormatoEvolucao,
} from '@plataforma/contracts';
import {
  INDICADORES_EVOLUCAO,
  PARAMETRO_BASE_VENDEDOR,
  SEM_CATEGORIA_ID,
  SEM_CATEGORIA_LABEL,
  SEM_CNAE_ID,
  SEM_CNAE_LABEL,
  SEM_SUBCATEGORIA_ID,
  SEM_SUBCATEGORIA_LABEL,
  SEM_VENDEDOR_LABEL,
  colunasDoPeriodo,
  descontoMedioPonderado,
  emMeses,
  rotuloMes,
} from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { ParametrosService } from '../parametros/parametros.service';

/** Presente nas linhas cruas só quando a consulta separa por vendedor. */
interface VendedorDaLinha {
  vendedorId?: string | null;
  vendedorNome?: string | null;
}

/** Linha crua do banco: uma por (entidade, ano, mês). O pivô é feito aqui. */
interface LinhaAgregada extends VendedorDaLinha {
  id: string;
  codigo: string | null;
  descricao: string;
  ano: number;
  mes: number;
  valor: number;
  /** Detalhe (20/11/2026): só nas consultas com item de produto. */
  quantidade?: number;
  desconto?: number;
}

/**
 * Linha crua da consulta em árvore: uma por (produto, ano, mês), já com os
 * dois ancestrais ao lado. Categoria e subcategoria vêm de LEFT JOIN, então
 * são nulas quando o produto não as tem no cadastro.
 */
interface LinhaArvore extends VendedorDaLinha {
  categoriaId: string | null;
  categoriaCodigo: string | null;
  categoriaDescricao: string | null;
  subCategoriaId: string | null;
  subCategoriaCodigo: string | null;
  subCategoriaDescricao: string | null;
  produtoId: string;
  produtoCodigo: string | null;
  produtoDescricao: string;
  ano: number;
  mes: number;
  valor: number;
  /** Detalhe (20/11/2026): só nas consultas com item de produto. */
  quantidade?: number;
  desconto?: number;
}

/**
 * Linha crua da consulta por CNAE: uma por (cnae, produto, ano, mês). O CNAE
 * vem de LEFT JOIN em cliente_cnaes/cnaes (é do cliente, não do produto) —
 * nulo quando o cliente não tem CNAE cadastrado.
 */
interface LinhaArvoreCnae extends VendedorDaLinha {
  cnaeId: string | null;
  cnaeCodigo: string | null;
  cnaeDescricao: string | null;
  produtoId: string;
  produtoCodigo: string | null;
  produtoDescricao: string;
  ano: number;
  mes: number;
  valor: number;
  /** Detalhe (20/11/2026): só nas consultas com item de produto. */
  quantidade?: number;
  desconto?: number;
}

/**
 * Nó da árvore enquanto ela é montada. Os filhos ficam em Map para o
 * agrupamento ser feito em uma passada; `fecharNivel` os converte em lista
 * ordenada no fim.
 */
interface NoEmMontagem {
  id: string;
  codigo: string | null;
  descricao: string;
  /** Só na raiz, e só quando a consulta separa por vendedor. */
  vendedor?: ConsultaVendasLinha['vendedor'];
  valores: number[];
  total: number;
  filhos: Map<string, NoEmMontagem>;
  quantidade: number;
  /** Soma do desconto e do vendido, para o desconto médio ponderado. */
  desconto: number;
  vendido: number;
}

interface Periodo {
  anoInicial: number;
  mesInicial: number;
  anoFinal: number;
  mesFinal: number;
}

/**
 * Consultas gerenciais de venda. Duas características valem o SQL bruto: a
 * agregação por mês (o query builder não pivota) e o fato de o campo do
 * vendedor variar conforme o parâmetro da empresa.
 *
 * Base: o que `common/vendas/venda-analitica` define como venda — nota ativa,
 * fora de comodato, do tipo Normal e com financeiro —, somada pelos itens de
 * categoria acompanhada. A mesma base do Dashboard e dos Objetivos.
 */
@Injectable()
export class ConsultasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  /**
   * `nota` (padrão) credita a venda a quem a fez; `cliente`, ao titular da
   * carteira.
   *
   * O parâmetro da empresa (Administração > Parâmetros) define o padrão da
   * casa; a consulta pode sobrescrevê-lo pontualmente pela cortina de
   * parâmetros, sem mudar a configuração para todo mundo.
   */
  private async baseVendedor(
    empresaId: string,
    tx: TenantTx,
    escolhaDaConsulta?: BaseVendedor,
  ): Promise<BaseVendedor> {
    if (escolhaDaConsulta) return escolhaDaConsulta;
    const valor = await this.parametros.obterTexto(
      empresaId,
      PARAMETRO_BASE_VENDEDOR,
      'nota',
      tx,
    );
    return valor === 'cliente' ? 'cliente' : 'nota';
  }

  /**
   * Restrição de acesso: o usuário só enxerga o que vendeu para os clientes
   * da carteira que alcança — sempre por `clientes.vendedorId`, mesmo quando
   * a apuração credita o vendedor da nota. Quem pode ver é uma pergunta de
   * permissão (carteira de clientes), não de critério de comissionamento.
   */
  private condicaoEscopoClientes(escopo: string[] | null): Prisma.Sql[] {
    if (escopo === null) return [];
    return [
      escopo.length > 0
        ? Prisma.sql`c."vendedorId" IN (${Prisma.join(escopo)})`
        : Prisma.sql`false`,
    ];
  }

  /**
   * Filtro de vendedor(es) escolhido na tela, sobre a coluna que a base
   * define. Ids fora do escopo são descartados em vez de consultados — e se
   * NENHUM dos pedidos for permitido, o resultado é vazio, não "todos": cair
   * no sem-filtro aqui mostraria a carteira inteira a quem pediu justamente a
   * de outra pessoa (mesma regra de combinarFiltroVendedor).
   *
   * Sem filtro escolhido, quem tem carteira restrita fica preso ao próprio
   * escopo **também na coluna da base**. Com a base "vendedor da nota", o
   * recorte por cliente (`condicaoEscopoClientes`) sozinho deixava aparecer a
   * venda que outro vendedor fez a um cliente da carteira — e a linha desse
   * outro vendedor. Regra de 30/09/2026: o vendedor vê só os próprios dados;
   * supervisor e gerente, os do time.
   */
  private condicaoFiltroVendedor(
    coluna: Prisma.Sql,
    escopo: string[] | null,
    vendedorIds?: string[],
  ): Prisma.Sql[] {
    if (!vendedorIds || vendedorIds.length === 0) {
      if (escopo === null) return [];
      return [escopo.length > 0 ? Prisma.sql`${coluna} IN (${Prisma.join(escopo)})` : Prisma.sql`false`];
    }
    const permitidos =
      escopo === null ? vendedorIds : vendedorIds.filter((id) => escopo.includes(id));
    if (permitidos.length === 0) return [Prisma.sql`false`];
    return [Prisma.sql`${coluna} IN (${Prisma.join(permitidos)})`];
  }

  /**
   * Trechos de SQL que separam a linha por vendedor, ou vazios quando a
   * consulta não pediu. LEFT JOIN e sem filtrar vendedor excluído: separar não
   * pode tirar venda do total.
   */
  private separacaoPorVendedor(colunaVendedor: Prisma.Sql, separar?: boolean) {
    if (!separar) {
      return {
        colunas: Prisma.empty,
        join: Prisma.empty,
        grupo: Prisma.empty,
      };
    }
    return {
      colunas: Prisma.sql`,
          vl."id" AS "vendedorId",
          COALESCE(vl."nomeReduzido", vl."nome") AS "vendedorNome"`,
      join: Prisma.sql`LEFT JOIN "vendedores" vl ON vl."id" = ${colunaVendedor}`,
      grupo: Prisma.sql`, vl."id", vl."nomeReduzido", vl."nome"`,
    };
  }

  /** Vendedor da linha crua; `undefined` quando a consulta não separa. */
  private vendedorDaLinha(
    linha: VendedorDaLinha,
  ): ConsultaVendasLinha['vendedor'] {
    if (linha.vendedorId === undefined) return undefined;
    return {
      id: linha.vendedorId,
      nome: linha.vendedorNome ?? SEM_VENDEDOR_LABEL,
    };
  }

  /** Chave de agrupamento: a entidade e, quando separa, o vendedor. */
  private chaveDaLinha(id: string, linha: VendedorDaLinha): string {
    return linha.vendedorId === undefined
      ? id
      : `${linha.vendedorId ?? ''}|${id}`;
  }

  /**
   * O que conta como venda, aqui e no Dashboard/Objetivos — a definição mora
   * em `common/vendas/venda-analitica`, para as três telas responderem a
   * mesma coisa. Cabeçalho (alias `n`: nota que gerou duplicata, nas séries de
   * `VENDAS_SERIES_NOTA`) e item (alias `i` e categoria em `cat`).
   */
  private async condicoesDeVenda(
    tx: TenantTx,
    empresaId: string,
  ): Promise<Prisma.Sql[]> {
    const corte = await corteDeVenda(tx, empresaId);
    return [...corte.notaSql, ...corte.itemSql];
  }

  /** Recorte do período em meses corridos, sobre as colunas ano/mes do ERP. */
  private condicaoPeriodo(prefixo: Prisma.Sql, periodo: Periodo): Prisma.Sql[] {
    return [
      Prisma.sql`(${prefixo}."ano" * 12 + ${prefixo}."mes") BETWEEN ${emMeses(
        periodo.anoInicial,
        periodo.mesInicial,
      )} AND ${emMeses(periodo.anoFinal, periodo.mesFinal)}`,
    ];
  }

  /**
   * Média por mês COM movimento: o divisor é quantos meses tiveram valor, não
   * o tamanho do período. Cliente que comprou em 2 dos 12 meses tem a média do
   * que ele compra quando compra — dividir por 12 diluiria o número até virar
   * outra coisa. Mês que zerou por compensação (venda e devolução iguais) não
   * conta, porque `valores` guarda o líquido e ele ficou 0.
   */
  private mediaMesesComMovimento(valores: number[], total: number): number {
    const meses = valores.filter((v) => v !== 0).length;
    return meses > 0 ? Math.round((total / meses) * 100) / 100 : 0;
  }

  /** Pivota as linhas (entidade, ano, mês) numa linha por entidade. */
  private pivotar(
    agregadas: LinhaAgregada[],
    colunas: ConsultaVendasColuna[],
  ): {
    linhas: ConsultaVendasLinha[];
    totais: number[];
    total: number;
    media: number;
  } {
    const indicePorMes = new Map(
      colunas.map((c, i) => [emMeses(c.ano, c.mes), i]),
    );
    const porEntidade = new Map<string, ConsultaVendasLinha>();
    const descontoPorEntidade = new Map<
      string,
      { desconto: number; vendido: number }
    >();
    const totais = Array<number>(colunas.length).fill(0);

    for (const linha of agregadas) {
      const indice = indicePorMes.get(emMeses(linha.ano, linha.mes));
      if (indice === undefined) continue;

      const chave = this.chaveDaLinha(linha.id, linha);
      let atual = porEntidade.get(chave);
      if (!atual) {
        atual = {
          id: linha.id,
          codigo: linha.codigo,
          descricao: linha.descricao,
          vendedor: this.vendedorDaLinha(linha),
          valores: Array<number>(colunas.length).fill(0),
          total: 0,
          media: 0, // preenchido no fim, com os valores todos somados
        };
        porEntidade.set(chave, atual);
      }
      const valor = Number(linha.valor);
      atual.valores[indice] += valor;
      atual.total += valor;
      totais[indice] += valor;
      // Quantidade e desconto só onde a consulta os traz (por produto).
      if (linha.quantidade !== undefined) {
        atual.quantidade = (atual.quantidade ?? 0) + Number(linha.quantidade);
        const d = descontoPorEntidade.get(chave) ?? {
          desconto: 0,
          vendido: 0,
        };
        d.desconto += Number(linha.desconto ?? 0);
        d.vendido += valor;
        descontoPorEntidade.set(chave, d);
      }
    }

    const fechadas = [...porEntidade.entries()].sort(
      ([, a], [, b]) => b.total - a.total,
    );
    for (const [chave, linha] of fechadas) {
      linha.media = this.mediaMesesComMovimento(linha.valores, linha.total);
      const d = descontoPorEntidade.get(chave);
      if (d) {
        linha.descontoMedio = descontoMedioPonderado(d.desconto, d.vendido);
      }
    }
    const total = totais.reduce((acc, v) => acc + v, 0);
    return {
      linhas: fechadas.map(([, linha]) => linha),
      totais,
      total,
      media: this.mediaMesesComMovimento(totais, total),
    };
  }

  /**
   * Nomes dos vendedores filtrados, para a tela e o cabeçalho do PDF dizerem
   * de quem é o número. Ordena por nome, não pela ordem em que vieram na
   * query — o cabeçalho é para ler, não para refletir cliques.
   */
  private async vendedoresRef(
    tx: TenantTx,
    empresaId: string,
    ids?: string[],
  ): Promise<{ id: string; nome: string }[]> {
    if (!ids || ids.length === 0) return [];
    const encontrados = await tx.vendedor.findMany({
      where: { id: { in: ids }, empresaId, deletedAt: null },
      select: { id: true, nome: true, nomeReduzido: true },
    });
    return encontrados
      .map((v) => ({ id: v.id, nome: v.nomeReduzido || v.nome }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  /** Cabeçalho comum das três consultas. */
  private cabecalho(periodo: Periodo, base: BaseVendedor) {
    return {
      periodo: {
        ...periodo,
        label: `${rotuloMes(periodo.anoInicial, periodo.mesInicial)} a ${rotuloMes(
          periodo.anoFinal,
          periodo.mesFinal,
        )}`,
      },
      colunas: colunasDoPeriodo(periodo),
      baseVendedor: base,
    };
  }

  /**
   * Vendas do período por cliente, mês a mês. Valor = soma do `vlrTotal` dos
   * itens que entram na análise.
   *
   * Era o `vlrBruto` do cabeçalho, que é mais simples e batia com o "Total
   * comprado" da Posição de Cliente — mas no cabeçalho não há como descartar
   * o item de categoria que a empresa não acompanha: ou entra a nota inteira,
   * ou nenhuma. Somando item a item, o recorte de categoria vale aqui como
   * vale no Dashboard, ao preço de o total deixar de incluir o que só existe
   * no cabeçalho (IPI/ST e frete). A Posição de Cliente segue no vlrBruto:
   * lá o assunto é o documento, não a análise.
   */
  async vendasPorCliente(
    empresaId: string,
    user: AuthenticatedUser,
    query: ConsultaVendasClienteQuery,
  ): Promise<ConsultaVendasResultado> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const base = await this.baseVendedor(empresaId, tx, query.baseVendedor);
      const colunaVendedor =
        base === 'cliente'
          ? Prisma.sql`c."vendedorId"`
          : Prisma.sql`n."vendedorId"`;

      const porVendedor = this.separacaoPorVendedor(
        colunaVendedor,
        query.porVendedor,
      );
      const condicoes: Prisma.Sql[] = [
        Prisma.sql`n."empresaId" = ${empresaId}`,
        ...(await this.condicoesDeVenda(tx, empresaId)),
        ...this.condicaoPeriodo(Prisma.sql`n`, query),
        ...this.condicaoEscopoClientes(escopo),
        ...this.condicaoFiltroVendedor(
          colunaVendedor,
          escopo,
          query.vendedorIds,
        ),
      ];

      const agregadas = await tx.$queryRaw<LinhaAgregada[]>(Prisma.sql`
        SELECT
          c."id"          AS "id",
          c."codigoErp"   AS "codigo",
          c."razaoSocial" AS "descricao",
          n."ano"         AS "ano",
          n."mes"         AS "mes",
          SUM(i."vlrTotal")::float8 AS "valor"${porVendedor.colunas}
        FROM "notas_saida" n
        JOIN "clientes" c ON c."id" = n."clienteId" AND c."deletedAt" IS NULL
        JOIN "notas_saida_itens" i ON i."notaSaidaId" = n."id"
        ${JOIN_CATEGORIA_DO_ITEM_SQL}
        ${porVendedor.join}
        WHERE ${Prisma.join(condicoes, ' AND ')}
        GROUP BY c."id", c."codigoErp", c."razaoSocial", n."ano", n."mes"${porVendedor.grupo}
      `);

      const cabecalho = this.cabecalho(query, base);
      return {
        ...cabecalho,
        vendedores: await this.vendedoresRef(tx, empresaId, query.vendedorIds),
        categoria: null,
        ...this.pivotar(agregadas, cabecalho.colunas),
      };
    });
  }

  /**
   * Vendas do período por vendedor, mês a mês. Mesma base da consulta por
   * cliente (soma dos itens) — aqui o vendedor deixa de ser filtro e passa
   * a ser a linha, mas continua sendo o campo que o parâmetro da empresa
   * define: com base `cliente`, a venda é creditada ao titular da carteira,
   * e não a quem emitiu a nota.
   */
  async vendasPorVendedor(
    empresaId: string,
    user: AuthenticatedUser,
    query: ConsultaVendasVendedorQuery,
  ): Promise<ConsultaVendasResultado> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const base = await this.baseVendedor(empresaId, tx, query.baseVendedor);
      const colunaVendedor =
        base === 'cliente'
          ? Prisma.sql`c."vendedorId"`
          : Prisma.sql`n."vendedorId"`;

      const condicoes: Prisma.Sql[] = [
        Prisma.sql`n."empresaId" = ${empresaId}`,
        ...(await this.condicoesDeVenda(tx, empresaId)),
        ...this.condicaoPeriodo(Prisma.sql`n`, query),
        ...this.condicaoEscopoClientes(escopo),
        ...this.condicaoFiltroVendedor(
          colunaVendedor,
          escopo,
          query.vendedorIds,
        ),
      ];

      const agregadas = await tx.$queryRaw<LinhaAgregada[]>(Prisma.sql`
        SELECT
          v."id"        AS "id",
          v."codigoErp" AS "codigo",
          COALESCE(v."nomeReduzido", v."nome") AS "descricao",
          n."ano"       AS "ano",
          n."mes"       AS "mes",
          SUM(i."vlrTotal")::float8 AS "valor"
        FROM "notas_saida" n
        JOIN "clientes" c ON c."id" = n."clienteId" AND c."deletedAt" IS NULL
        JOIN "vendedores" v ON v."id" = ${colunaVendedor} AND v."deletedAt" IS NULL
        JOIN "notas_saida_itens" i ON i."notaSaidaId" = n."id"
        ${JOIN_CATEGORIA_DO_ITEM_SQL}
        WHERE ${Prisma.join(condicoes, ' AND ')}
        GROUP BY v."id", v."codigoErp", v."nomeReduzido", v."nome", n."ano", n."mes"
      `);

      const cabecalho = this.cabecalho(query, base);
      return {
        ...cabecalho,
        vendedores: await this.vendedoresRef(tx, empresaId, query.vendedorIds),
        categoria: null,
        ...this.pivotar(agregadas, cabecalho.colunas),
      };
    });
  }

  /**
   * Vendas do período por produto, mês a mês. Valor = vlrTotal do item (frete
   * e impostos do cabeçalho não são rateados por item).
   */
  async vendasPorProduto(
    empresaId: string,
    user: AuthenticatedUser,
    query: ConsultaVendasProdutoQuery,
  ): Promise<ConsultaVendasResultado> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const base = await this.baseVendedor(empresaId, tx, query.baseVendedor);
      const colunaVendedor =
        base === 'cliente'
          ? Prisma.sql`c."vendedorId"`
          : Prisma.sql`i."vendedorId"`;

      const porVendedor = this.separacaoPorVendedor(
        colunaVendedor,
        query.porVendedor,
      );
      const condicoes: Prisma.Sql[] = [
        Prisma.sql`i."empresaId" = ${empresaId}`,
        // Aqui a categoria vem do produto que a consulta já traz (alias `p`),
        // então não é preciso o join extra de `JOIN_CATEGORIA_DO_ITEM_SQL`.
        ...this.condicaoPeriodo(Prisma.sql`i`, query),
        // O cabeçalho manda no que é venda (nota cancelada, de devolução,
        // de comodato ou sem financeiro), e o CFOP do item tira o resto.
        ...(await this.condicoesDeVenda(tx, empresaId)),
        ...this.condicaoEscopoClientes(escopo),
        ...this.condicaoFiltroVendedor(
          colunaVendedor,
          escopo,
          query.vendedorIds,
        ),
      ];
      if (query.categoriaId) {
        condicoes.push(Prisma.sql`p."categoriaId" = ${query.categoriaId}`);
      }

      const agregadas = await tx.$queryRaw<LinhaAgregada[]>(Prisma.sql`
        SELECT
          p."id"        AS "id",
          p."codigoErp" AS "codigo",
          p."descricao" AS "descricao",
          i."ano"       AS "ano",
          i."mes"       AS "mes",
          SUM(i."vlrTotal")::float8 AS "valor",
          SUM(i."quantidade")::float8 AS "quantidade",
          SUM(i."vlrDesconto")::float8 AS "desconto"${porVendedor.colunas}
        FROM "notas_saida_itens" i
        JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
        JOIN "clientes" c ON c."id" = n."clienteId" AND c."deletedAt" IS NULL
        JOIN "produtos" p ON p."id" = i."produtoId" AND p."deletedAt" IS NULL
        LEFT JOIN "categorias" cat ON cat."id" = p."categoriaId"
        ${porVendedor.join}
        WHERE ${Prisma.join(condicoes, ' AND ')}
        GROUP BY p."id", p."codigoErp", p."descricao", i."ano", i."mes"${porVendedor.grupo}
      `);

      const categoria = query.categoriaId
        ? await tx.categoria.findFirst({
            where: { id: query.categoriaId, empresaId, deletedAt: null },
            select: { id: true, descricao: true },
          })
        : null;

      const cabecalho = this.cabecalho(query, base);
      return {
        ...cabecalho,
        vendedores: await this.vendedoresRef(tx, empresaId, query.vendedorIds),
        categoria,
        ...this.pivotar(agregadas, cabecalho.colunas),
      };
    });
  }

  /**
   * Vendas do período por categoria → subcategoria → produto.
   *
   * Mesma base e mesmos números da consulta por produto — o que muda é o
   * agrupamento. O SQL desce ao produto (o nível mais fino) e a árvore é
   * montada aqui somando de baixo para cima: o total de uma subcategoria é o
   * dos seus produtos, e o da categoria o das suas subcategorias. Somar em SQL
   * com GROUPING SETS traria três resultados que precisariam ser costurados de
   * qualquer forma, e o custo da costura é linear no que já foi lido.
   *
   * Categoria e subcategoria são opcionais no cadastro do produto. Quem não
   * tem cai em "(Sem categoria)"/"(Sem subcategoria)" em vez de sumir: o
   * rodapé desta consulta tem de bater com o da consulta por produto no mesmo
   * período, e um produto sem classificação vendido continua sendo venda.
   */
  async vendasPorCategoria(
    empresaId: string,
    user: AuthenticatedUser,
    query: ConsultaVendasCategoriaQuery,
  ): Promise<ConsultaVendasCategoriaResultado> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const base = await this.baseVendedor(empresaId, tx, query.baseVendedor);
      const colunaVendedor =
        base === 'cliente'
          ? Prisma.sql`c."vendedorId"`
          : Prisma.sql`i."vendedorId"`;

      const porVendedor = this.separacaoPorVendedor(
        colunaVendedor,
        query.porVendedor,
      );
      const condicoes: Prisma.Sql[] = [
        Prisma.sql`i."empresaId" = ${empresaId}`,
        // `cat` é a categoria do produto, já no join abaixo — o mesmo atalho
        // da consulta por produto, que dispensa JOIN_CATEGORIA_DO_ITEM_SQL.
        ...this.condicaoPeriodo(Prisma.sql`i`, query),
        ...(await this.condicoesDeVenda(tx, empresaId)),
        ...this.condicaoEscopoClientes(escopo),
        ...this.condicaoFiltroVendedor(
          colunaVendedor,
          escopo,
          query.vendedorIds,
        ),
      ];
      if (query.categoriaId) {
        condicoes.push(Prisma.sql`p."categoriaId" = ${query.categoriaId}`);
      }
      if (query.subCategoriaId) {
        condicoes.push(
          Prisma.sql`p."subCategoriaId" = ${query.subCategoriaId}`,
        );
      }

      const agregadas = await tx.$queryRaw<LinhaArvore[]>(Prisma.sql`
        SELECT
          cat."id"        AS "categoriaId",
          cat."codigoErp" AS "categoriaCodigo",
          cat."descricao" AS "categoriaDescricao",
          sub."id"        AS "subCategoriaId",
          sub."codigoErp" AS "subCategoriaCodigo",
          sub."descricao" AS "subCategoriaDescricao",
          p."id"          AS "produtoId",
          p."codigoErp"   AS "produtoCodigo",
          p."descricao"   AS "produtoDescricao",
          i."ano"         AS "ano",
          i."mes"         AS "mes",
          SUM(i."vlrTotal")::float8 AS "valor",
          SUM(i."quantidade")::float8 AS "quantidade",
          SUM(i."vlrDesconto")::float8 AS "desconto"${porVendedor.colunas}
        FROM "notas_saida_itens" i
        JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
        JOIN "clientes" c ON c."id" = n."clienteId" AND c."deletedAt" IS NULL
        JOIN "produtos" p ON p."id" = i."produtoId" AND p."deletedAt" IS NULL
        LEFT JOIN "categorias" cat ON cat."id" = p."categoriaId"
        LEFT JOIN "categorias" sub ON sub."id" = p."subCategoriaId"
        ${porVendedor.join}
        WHERE ${Prisma.join(condicoes, ' AND ')}
        GROUP BY
          cat."id", cat."codigoErp", cat."descricao",
          sub."id", sub."codigoErp", sub."descricao",
          p."id", p."codigoErp", p."descricao",
          i."ano", i."mes"${porVendedor.grupo}
      `);

      const cabecalho = this.cabecalho(query, base);
      const [categoria, subCategoria] = await Promise.all([
        query.categoriaId
          ? tx.categoria.findFirst({
              where: { id: query.categoriaId, empresaId, deletedAt: null },
              select: { id: true, descricao: true },
            })
          : null,
        query.subCategoriaId
          ? tx.categoria.findFirst({
              where: { id: query.subCategoriaId, empresaId, deletedAt: null },
              select: { id: true, descricao: true },
            })
          : null,
      ]);

      return {
        ...cabecalho,
        vendedores: await this.vendedoresRef(tx, empresaId, query.vendedorIds),
        categoria,
        subCategoria,
        ...this.montarArvore(agregadas, cabecalho.colunas),
      };
    });
  }

  /**
   * Pivota e aninha as linhas cruas em categoria → subcategoria → produto.
   *
   * Uma passada só: cada linha crua (produto, ano, mês) soma o valor no
   * produto e, no mesmo movimento, nos dois ancestrais e no rodapé. Assim
   * nenhum nível precisa ser recalculado depois, e os totais não podem
   * divergir entre si.
   */
  private montarArvore(
    agregadas: LinhaArvore[],
    colunas: ConsultaVendasColuna[],
  ): {
    linhas: ConsultaVendasNoCategoria[];
    totais: number[];
    total: number;
    media: number;
  } {
    const indicePorMes = new Map(
      colunas.map((c, i) => [emMeses(c.ano, c.mes), i]),
    );
    const raiz = new Map<string, NoEmMontagem>();
    const totais = Array<number>(colunas.length).fill(0);

    const obter = (
      onde: Map<string, NoEmMontagem>,
      id: string,
      codigo: string | null,
      descricao: string,
      chave = id,
      vendedor?: ConsultaVendasLinha['vendedor'],
    ): NoEmMontagem => {
      let no = onde.get(chave);
      if (!no) {
        no = {
          id,
          codigo,
          descricao,
          vendedor,
          valores: Array<number>(colunas.length).fill(0),
          total: 0,
          quantidade: 0,
          desconto: 0,
          vendido: 0,
          filhos: new Map(),
        };
        onde.set(chave, no);
      }
      return no;
    };

    for (const linha of agregadas) {
      const indice = indicePorMes.get(emMeses(linha.ano, linha.mes));
      if (indice === undefined) continue;
      const valor = Number(linha.valor);

      const categoria = obter(
        raiz,
        linha.categoriaId ?? SEM_CATEGORIA_ID,
        linha.categoriaCodigo,
        linha.categoriaDescricao ?? SEM_CATEGORIA_LABEL,
        this.chaveDaLinha(linha.categoriaId ?? SEM_CATEGORIA_ID, linha),
        this.vendedorDaLinha(linha),
      );
      const subcategoria = obter(
        categoria.filhos,
        linha.subCategoriaId ?? SEM_SUBCATEGORIA_ID,
        linha.subCategoriaCodigo,
        linha.subCategoriaDescricao ?? SEM_SUBCATEGORIA_LABEL,
      );
      const produto = obter(
        subcategoria.filhos,
        linha.produtoId,
        linha.produtoCodigo,
        linha.produtoDescricao,
      );

      for (const no of [categoria, subcategoria, produto]) {
        no.valores[indice] += valor;
        no.total += valor;
        no.quantidade += Number(linha.quantidade ?? 0);
        no.desconto += Number(linha.desconto ?? 0);
        no.vendido += valor;
      }
      totais[indice] += valor;
    }

    const total = totais.reduce((acc, v) => acc + v, 0);
    return {
      linhas: this.fecharNivel(raiz).map((cat) => ({
        ...this.folha(cat),
        filhos: this.fecharNivel(cat.filhos).map((sub) => ({
          ...this.folha(sub),
          filhos: this.fecharNivel(sub.filhos).map((prod) => this.folha(prod)),
        })),
      })),
      totais,
      total,
      media: this.mediaMesesComMovimento(totais, total),
    };
  }

  /**
   * Fecha um nível da montagem: vira lista, ordenada pelo maior total. Os
   * `filhos` continuam em Map — quem chama decide se desce mais um nível.
   */
  private fecharNivel(nivel: Map<string, NoEmMontagem>): NoEmMontagem[] {
    return [...nivel.values()].sort((a, b) => b.total - a.total);
  }

  /**
   * O nó como sai na resposta: sem o Map de filhos e com a média calculada.
   * Quem tem descendentes recoloca `filhos` por cima, já em lista.
   */
  private folha(no: NoEmMontagem): ConsultaVendasLinha {
    return {
      id: no.id,
      codigo: no.codigo,
      descricao: no.descricao,
      ...(no.vendedor ? { vendedor: no.vendedor } : {}),
      valores: no.valores,
      total: no.total,
      media: this.mediaMesesComMovimento(no.valores, no.total),
      quantidade: no.quantidade,
      descontoMedio: descontoMedioPonderado(no.desconto, no.vendido),
    };
  }

  /**
   * Vendas do período por CNAE do cliente → produto.
   *
   * O CNAE não é do produto — é do cliente (`cliente_cnaes`), e um cliente
   * pode ter vários (principal e secundários). O LEFT JOIN por isso faz a
   * venda "fanout": a mesma linha de item entra uma vez por CNAE vinculado ao
   * cliente que comprou, e soma em cada um — decisão de 2026-11-12, mesmo
   * critério do filtro "Ramo" da Posição de Cliente. O total geral desta
   * consulta por isso pode superar o da consulta por produto no mesmo
   * período: não é bug, é a mesma venda contando em mais de um ramo.
   *
   * Cliente sem CNAE cadastrado (ou só com vínculos excluídos) cai em
   * "(Sem CNAE)" em vez de sumir — mesmo racional de "(Sem categoria)".
   */
  async vendasPorCnae(
    empresaId: string,
    user: AuthenticatedUser,
    query: ConsultaVendasCnaeQuery,
  ): Promise<ConsultaVendasCnaeResultado> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const base = await this.baseVendedor(empresaId, tx, query.baseVendedor);
      const colunaVendedor =
        base === 'cliente'
          ? Prisma.sql`c."vendedorId"`
          : Prisma.sql`i."vendedorId"`;

      const porVendedor = this.separacaoPorVendedor(
        colunaVendedor,
        query.porVendedor,
      );
      const condicoes: Prisma.Sql[] = [
        Prisma.sql`i."empresaId" = ${empresaId}`,
        ...this.condicaoPeriodo(Prisma.sql`i`, query),
        ...(await this.condicoesDeVenda(tx, empresaId)),
        ...this.condicaoEscopoClientes(escopo),
        ...this.condicaoFiltroVendedor(
          colunaVendedor,
          escopo,
          query.vendedorIds,
        ),
      ];
      if (query.cnaeId) {
        condicoes.push(Prisma.sql`k."id" = ${query.cnaeId}`);
      }

      const agregadas = await tx.$queryRaw<LinhaArvoreCnae[]>(Prisma.sql`
        SELECT
          k."id"          AS "cnaeId",
          k."codigoErp"   AS "cnaeCodigo",
          k."descricao"   AS "cnaeDescricao",
          p."id"          AS "produtoId",
          p."codigoErp"   AS "produtoCodigo",
          p."descricao"   AS "produtoDescricao",
          i."ano"         AS "ano",
          i."mes"         AS "mes",
          SUM(i."vlrTotal")::float8 AS "valor",
          SUM(i."quantidade")::float8 AS "quantidade",
          SUM(i."vlrDesconto")::float8 AS "desconto"${porVendedor.colunas}
        FROM "notas_saida_itens" i
        JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
        JOIN "clientes" c ON c."id" = n."clienteId" AND c."deletedAt" IS NULL
        JOIN "produtos" p ON p."id" = i."produtoId" AND p."deletedAt" IS NULL
        LEFT JOIN "categorias" cat ON cat."id" = p."categoriaId"
        LEFT JOIN "cliente_cnaes" cc ON cc."clienteId" = c."id" AND cc."deletedAt" IS NULL
        LEFT JOIN "cnaes" k ON k."id" = cc."cnaeId" AND k."deletedAt" IS NULL
        ${porVendedor.join}
        WHERE ${Prisma.join(condicoes, ' AND ')}
        GROUP BY
          k."id", k."codigoErp", k."descricao",
          p."id", p."codigoErp", p."descricao",
          i."ano", i."mes"${porVendedor.grupo}
      `);

      const cabecalho = this.cabecalho(query, base);
      const cnae = query.cnaeId
        ? await tx.cnae.findFirst({
            where: { id: query.cnaeId, deletedAt: null },
            select: { id: true, descricao: true },
          })
        : null;

      return {
        ...cabecalho,
        vendedores: await this.vendedoresRef(tx, empresaId, query.vendedorIds),
        categoria: null,
        cnae,
        ...this.montarArvoreCnae(agregadas, cabecalho.colunas),
      };
    });
  }

  /**
   * Pivota e aninha as linhas cruas em CNAE → produto. Mesma técnica de
   * `montarArvore`, um nível a menos.
   */
  private montarArvoreCnae(
    agregadas: LinhaArvoreCnae[],
    colunas: ConsultaVendasColuna[],
  ): {
    linhas: ConsultaVendasNoCnae[];
    totais: number[];
    total: number;
    media: number;
  } {
    const indicePorMes = new Map(
      colunas.map((c, i) => [emMeses(c.ano, c.mes), i]),
    );
    const raiz = new Map<string, NoEmMontagem>();
    const totais = Array<number>(colunas.length).fill(0);

    const obter = (
      onde: Map<string, NoEmMontagem>,
      id: string,
      codigo: string | null,
      descricao: string,
      chave = id,
      vendedor?: ConsultaVendasLinha['vendedor'],
    ): NoEmMontagem => {
      let no = onde.get(chave);
      if (!no) {
        no = {
          id,
          codigo,
          descricao,
          vendedor,
          valores: Array<number>(colunas.length).fill(0),
          total: 0,
          quantidade: 0,
          desconto: 0,
          vendido: 0,
          filhos: new Map(),
        };
        onde.set(chave, no);
      }
      return no;
    };

    for (const linha of agregadas) {
      const indice = indicePorMes.get(emMeses(linha.ano, linha.mes));
      if (indice === undefined) continue;
      const valor = Number(linha.valor);

      const cnae = obter(
        raiz,
        linha.cnaeId ?? SEM_CNAE_ID,
        linha.cnaeCodigo,
        linha.cnaeDescricao ?? SEM_CNAE_LABEL,
        this.chaveDaLinha(linha.cnaeId ?? SEM_CNAE_ID, linha),
        this.vendedorDaLinha(linha),
      );
      const produto = obter(
        cnae.filhos,
        linha.produtoId,
        linha.produtoCodigo,
        linha.produtoDescricao,
      );

      for (const no of [cnae, produto]) {
        no.valores[indice] += valor;
        no.total += valor;
        no.quantidade += Number(linha.quantidade ?? 0);
        no.desconto += Number(linha.desconto ?? 0);
        no.vendido += valor;
      }
      totais[indice] += valor;
    }

    const total = totais.reduce((acc, v) => acc + v, 0);
    return {
      linhas: this.fecharNivel(raiz).map((cnae) => ({
        ...this.folha(cnae),
        filhos: this.fecharNivel(cnae.filhos).map((prod) => this.folha(prod)),
      })),
      totais,
      total,
      media: this.mediaMesesComMovimento(totais, total),
    };
  }

  /**
   * Drill-down de uma célula (CNAE + produto) da consulta acima: a lista
   * crua de cliente/nota por trás do total. `cnaeId` aceita o sentinela
   * SEM_CNAE_ID — vira "o cliente não tem nenhum vínculo ativo em
   * cliente_cnaes", checado por NOT EXISTS em vez de join, porque um JOIN
   * duplicaria a linha do item por vínculo de CNAE do cliente (o mesmo
   * fanout que a árvore quer, mas que aqui exibiria a mesma nota repetida).
   */
  async detalheVendasPorCnae(
    empresaId: string,
    user: AuthenticatedUser,
    query: ConsultaVendasCnaeDetalheQuery,
  ): Promise<ConsultaVendasCnaeDetalheResultado> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const base = await this.baseVendedor(empresaId, tx, query.baseVendedor);
      const colunaVendedor =
        base === 'cliente'
          ? Prisma.sql`c."vendedorId"`
          : Prisma.sql`i."vendedorId"`;

      const condicaoCnae =
        query.cnaeId === SEM_CNAE_ID
          ? Prisma.sql`NOT EXISTS (
              SELECT 1 FROM "cliente_cnaes" cc
              WHERE cc."clienteId" = c."id" AND cc."deletedAt" IS NULL
            )`
          : Prisma.sql`EXISTS (
              SELECT 1 FROM "cliente_cnaes" cc
              WHERE cc."clienteId" = c."id" AND cc."deletedAt" IS NULL
                AND cc."cnaeId" = ${query.cnaeId}
            )`;

      const condicoes: Prisma.Sql[] = [
        Prisma.sql`i."empresaId" = ${empresaId}`,
        Prisma.sql`i."produtoId" = ${query.produtoId}`,
        condicaoCnae,
        ...this.condicaoPeriodo(Prisma.sql`i`, query),
        ...(await this.condicoesDeVenda(tx, empresaId)),
        ...this.condicaoEscopoClientes(escopo),
        ...this.condicaoFiltroVendedor(
          colunaVendedor,
          escopo,
          query.vendedorIds,
        ),
        ...(query.semVendedor ? [Prisma.sql`${colunaVendedor} IS NULL`] : []),
      ];

      const linhas = await tx.$queryRaw<
        {
          clienteId: string;
          clienteCodigo: string | null;
          clienteNome: string;
          notaSaidaId: string;
          notaFiscal: string | null;
          emissao: Date;
          quantidade: number;
          vlrItem: number;
        }[]
      >(Prisma.sql`
        SELECT
          c."id"          AS "clienteId",
          c."codigoErp"   AS "clienteCodigo",
          c."razaoSocial" AS "clienteNome",
          n."id"          AS "notaSaidaId",
          n."numero"      AS "notaFiscal",
          n."dtEmissao"   AS "emissao",
          i."quantidade"::float8 AS "quantidade",
          i."vlrTotal"::float8   AS "vlrItem"
        FROM "notas_saida_itens" i
        JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
        JOIN "clientes" c ON c."id" = n."clienteId" AND c."deletedAt" IS NULL
        JOIN "produtos" p ON p."id" = i."produtoId" AND p."deletedAt" IS NULL
        LEFT JOIN "categorias" cat ON cat."id" = p."categoriaId"
        WHERE ${Prisma.join(condicoes, ' AND ')}
        ORDER BY n."dtEmissao" DESC, n."numero" DESC
      `);

      const [produto, cnae] = await Promise.all([
        tx.produto.findFirst({
          where: { id: query.produtoId, empresaId, deletedAt: null },
          select: { id: true, descricao: true },
        }),
        query.cnaeId === SEM_CNAE_ID
          ? Promise.resolve({ id: SEM_CNAE_ID, descricao: SEM_CNAE_LABEL })
          : tx.cnae.findFirst({
              where: { id: query.cnaeId, deletedAt: null },
              select: { id: true, descricao: true },
            }),
      ]);

      const linhasResposta: ConsultaVendasCnaeDetalheLinha[] = linhas.map(
        (l) => ({
          clienteId: l.clienteId,
          clienteCodigo: l.clienteCodigo,
          clienteNome: l.clienteNome,
          notaSaidaId: l.notaSaidaId,
          notaFiscal: l.notaFiscal,
          emissao: l.emissao.toISOString(),
          quantidade: Number(l.quantidade),
          vlrItem: Number(l.vlrItem),
        }),
      );

      return {
        cnae: cnae ?? { id: query.cnaeId, descricao: SEM_CNAE_LABEL },
        produto: produto ?? { id: query.produtoId, descricao: '—' },
        linhas: linhasResposta,
        quantidadeTotal: linhasResposta.reduce((s, l) => s + l.quantidade, 0),
        total: linhasResposta.reduce((s, l) => s + l.vlrItem, 0),
      };
    });
  }

  /**
   * Evolução mensal por vendedor, no indicador escolhido (ver
   * INDICADORES_EVOLUCAO nos contratos). Sai no mesmo formato pivô das outras
   * consultas — uma linha por vendedor, uma coluna por mês —, que o gráfico da
   * tela lê como uma série por vendedor.
   *
   * Os três indicadores de cliente contam clientes, não dinheiro:
   *
   * - `positivados` — clientes distintos com compra no mês;
   * - `novos` — clientes cuja primeira compra de TODO o histórico caiu no mês
   *   (a apuração da primeira compra ignora o período consultado de
   *   propósito: senão todo cliente que comprou no primeiro mês da consulta
   *   pareceria novo);
   * - `inativados` — clientes com data de bloqueio no mês. Não há nota
   *   envolvida, então o crédito é sempre do vendedor do cadastro e a escolha
   *   de base é ignorada (a resposta devolve `cliente`, que é o que valeu).
   */
  async evolucao(
    empresaId: string,
    user: AuthenticatedUser,
    query: ConsultaEvolucaoQuery,
  ): Promise<ConsultaEvolucaoResultado> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const baseEscolhida = await this.baseVendedor(
        empresaId,
        tx,
        query.baseVendedor,
      );
      const base: BaseVendedor =
        query.indicador === 'inativados' ? 'cliente' : baseEscolhida;

      const agregadas =
        query.indicador === 'inativados'
          ? await this.evolucaoInativados(tx, empresaId, escopo, query)
          : query.indicador === 'novos'
            ? await this.evolucaoNovos(tx, empresaId, escopo, base, query)
            : await this.evolucaoSobreNotas(tx, empresaId, escopo, base, query);

      const formato: FormatoEvolucao =
        INDICADORES_EVOLUCAO.find((i) => i.valor === query.indicador)
          ?.formato ?? 'quantidade';

      const cabecalho = this.cabecalho(query, base);
      return {
        ...cabecalho,
        vendedores: await this.vendedoresRef(tx, empresaId, query.vendedorIds),
        categoria: null,
        indicador: query.indicador,
        formato,
        ...this.pivotar(agregadas, cabecalho.colunas),
      };
    });
  }

  /** Colunas de identificação do vendedor, iguais em todos os indicadores. */
  private readonly selecaoVendedor = Prisma.sql`
    v."id"        AS "id",
    v."codigoErp" AS "codigo",
    COALESCE(v."nomeReduzido", v."nome") AS "descricao"`;
  private readonly agrupamentoVendedor = Prisma.sql`v."id", v."codigoErp", v."nomeReduzido", v."nome"`;

  /**
   * `vendas` (soma dos itens) e `positivados` (clientes distintos no mês).
   *
   * Os dois partem dos itens, e não do cabeçalho: além de o valor precisar
   * disso para respeitar a categoria, positivado é quem comprou **algo que a
   * empresa acompanha** — nota só de item descartado não positiva cliente.
   * O `DISTINCT` já cuida de a nota virar várias linhas no join.
   */
  private async evolucaoSobreNotas(
    tx: TenantTx,
    empresaId: string,
    escopo: string[] | null,
    base: BaseVendedor,
    query: ConsultaEvolucaoQuery,
  ) {
    const colunaVendedor =
      base === 'cliente'
        ? Prisma.sql`c."vendedorId"`
        : Prisma.sql`n."vendedorId"`;
    const condicoes: Prisma.Sql[] = [
      Prisma.sql`n."empresaId" = ${empresaId}`,
      ...(await this.condicoesDeVenda(tx, empresaId)),
      ...this.condicaoPeriodo(Prisma.sql`n`, query),
      ...this.condicaoEscopoClientes(escopo),
      ...this.condicaoFiltroVendedor(colunaVendedor, escopo, query.vendedorIds),
    ];
    const medida =
      query.indicador === 'positivados'
        ? Prisma.sql`COUNT(DISTINCT n."clienteId")::float8`
        : Prisma.sql`SUM(i."vlrTotal")::float8`;

    return tx.$queryRaw<LinhaAgregada[]>(Prisma.sql`
      SELECT
        ${this.selecaoVendedor},
        n."ano" AS "ano",
        n."mes" AS "mes",
        ${medida} AS "valor"
      FROM "notas_saida" n
      JOIN "clientes" c ON c."id" = n."clienteId" AND c."deletedAt" IS NULL
      JOIN "vendedores" v ON v."id" = ${colunaVendedor} AND v."deletedAt" IS NULL
      JOIN "notas_saida_itens" i ON i."notaSaidaId" = n."id"
      ${JOIN_CATEGORIA_DO_ITEM_SQL}
      WHERE ${Prisma.join(condicoes, ' AND ')}
      GROUP BY ${this.agrupamentoVendedor}, n."ano", n."mes"
    `);
  }

  /**
   * `novos`: a CTE reduz cada cliente à sua primeira nota de venda de todo o
   * histórico (DISTINCT ON pelo cliente, ordenado por ano/mês/emissão), e só
   * depois o período recorta quem estreou dentro dele. Com a base em `nota`, o
   * crédito vai para quem emitiu essa primeira nota.
   *
   * A estreia também é medida pelo item: a primeira nota que valeu é a
   * primeira que trouxe algo que a empresa acompanha — senão o cliente
   * "estreava" numa remessa de brinde e nunca mais aparecia como novo.
   */
  private async evolucaoNovos(
    tx: TenantTx,
    empresaId: string,
    escopo: string[] | null,
    base: BaseVendedor,
    query: ConsultaEvolucaoQuery,
  ) {
    const colunaVendedor =
      base === 'cliente'
        ? Prisma.sql`c."vendedorId"`
        : Prisma.sql`p."vendedorId"`;
    const condicoesPrimeira: Prisma.Sql[] = [
      Prisma.sql`n."empresaId" = ${empresaId}`,
      ...(await this.condicoesDeVenda(tx, empresaId)),
      Prisma.sql`n."clienteId" IS NOT NULL`,
      Prisma.sql`n."ano" IS NOT NULL`,
      Prisma.sql`n."mes" IS NOT NULL`,
    ];
    const condicoes: Prisma.Sql[] = [
      ...this.condicaoPeriodo(Prisma.sql`p`, query),
      ...this.condicaoEscopoClientes(escopo),
      ...this.condicaoFiltroVendedor(colunaVendedor, escopo, query.vendedorIds),
    ];

    return tx.$queryRaw<LinhaAgregada[]>(Prisma.sql`
      WITH "primeira_compra" AS (
        SELECT DISTINCT ON (n."clienteId")
          n."clienteId"  AS "clienteId",
          n."ano"        AS "ano",
          n."mes"        AS "mes",
          n."vendedorId" AS "vendedorId"
        FROM "notas_saida" n
        JOIN "notas_saida_itens" i ON i."notaSaidaId" = n."id"
        ${JOIN_CATEGORIA_DO_ITEM_SQL}
        WHERE ${Prisma.join(condicoesPrimeira, ' AND ')}
        ORDER BY n."clienteId", n."ano", n."mes", n."dtEmissao"
      )
      SELECT
        ${this.selecaoVendedor},
        p."ano" AS "ano",
        p."mes" AS "mes",
        COUNT(*)::float8 AS "valor"
      FROM "primeira_compra" p
      JOIN "clientes" c ON c."id" = p."clienteId" AND c."deletedAt" IS NULL
      JOIN "vendedores" v ON v."id" = ${colunaVendedor} AND v."deletedAt" IS NULL
      WHERE ${Prisma.join(condicoes, ' AND ')}
      GROUP BY ${this.agrupamentoVendedor}, p."ano", p."mes"
    `);
  }

  /**
   * `inativados`: parte do cadastro do cliente, não de nota — o mês vem da
   * data de bloqueio e o vendedor é o titular da carteira. Conta o bloqueio
   * registrado, mesmo que o cliente tenha sido reativado depois (a data
   * permanece no cadastro).
   */
  private evolucaoInativados(
    tx: TenantTx,
    empresaId: string,
    escopo: string[] | null,
    query: ConsultaEvolucaoQuery,
  ) {
    const mesDoBloqueio = Prisma.sql`(EXTRACT(YEAR FROM c."dataBloqueio")::int * 12 + EXTRACT(MONTH FROM c."dataBloqueio")::int)`;
    const condicoes: Prisma.Sql[] = [
      Prisma.sql`c."empresaId" = ${empresaId}`,
      Prisma.sql`c."deletedAt" IS NULL`,
      Prisma.sql`c."dataBloqueio" IS NOT NULL`,
      Prisma.sql`${mesDoBloqueio} BETWEEN ${emMeses(
        query.anoInicial,
        query.mesInicial,
      )} AND ${emMeses(query.anoFinal, query.mesFinal)}`,
      ...this.condicaoEscopoClientes(escopo),
      ...this.condicaoFiltroVendedor(
        Prisma.sql`c."vendedorId"`,
        escopo,
        query.vendedorIds,
      ),
    ];

    return tx.$queryRaw<LinhaAgregada[]>(Prisma.sql`
      SELECT
        ${this.selecaoVendedor},
        EXTRACT(YEAR FROM c."dataBloqueio")::int  AS "ano",
        EXTRACT(MONTH FROM c."dataBloqueio")::int AS "mes",
        COUNT(*)::float8 AS "valor"
      FROM "clientes" c
      JOIN "vendedores" v ON v."id" = c."vendedorId" AND v."deletedAt" IS NULL
      WHERE ${Prisma.join(condicoes, ' AND ')}
      GROUP BY ${this.agrupamentoVendedor},
        EXTRACT(YEAR FROM c."dataBloqueio"), EXTRACT(MONTH FROM c."dataBloqueio")
    `);
  }

  // -------------------------------------------------------------------------
  // Comercial > Evolução de Vendas (2026-11-20,
  // docs/planos/2026-11-20-evolucao-vendas-comercial.md)
  // -------------------------------------------------------------------------

  /** Categorias raiz ativas, para o filtro da Evolução de Vendas. */
  async evolucaoVendasOpcoes(empresaId: string): Promise<EvolucaoVendasOpcoes> {
    return this.prisma.withTenant(empresaId, async (tx) => ({
      categorias: (
        await tx.categoria.findMany({
          where: {
            empresaId,
            deletedAt: null,
            ativo: true,
            categoriaPaiId: null,
          },
          select: { id: true, codigoErp: true, descricao: true },
          orderBy: { codigoErp: 'asc' },
        })
      ).map((c) => ({ id: c.id, codigo: c.codigoErp, descricao: c.descricao })),
    }));
  }

  /**
   * Venda do período em árvore, por categoria, cliente ou CNAE, com produto e
   * cliente abaixo. Mesma base das Consultas (corte de venda, soma de
   * `vlrTotal` dos itens, vendedor pela base da empresa) e o escopo de carteira
   * de quem pergunta. O CNAE é o **principal** do cliente (sem principal, o
   * primeiro): somar em todos os CNAEs contaria a mesma venda várias vezes e o
   * % do total passaria de 100.
   */
  async evolucaoVendas(
    empresaId: string,
    user: AuthenticatedUser,
    query: EvolucaoVendasQuery,
  ): Promise<EvolucaoVendasResultado> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const base = await this.baseVendedor(
        empresaId,
        tx,
        query.baseVendedor,
      );
      const colunaVendedor =
        base === 'cliente'
          ? Prisma.sql`c."vendedorId"`
          : Prisma.sql`i."vendedorId"`;

      const condicoes: Prisma.Sql[] = [
        Prisma.sql`i."empresaId" = ${empresaId}`,
        ...this.condicaoPeriodo(Prisma.sql`i`, query),
        ...(await this.condicoesDeVenda(tx, empresaId)),
        ...this.condicaoEscopoClientes(escopo),
        ...this.condicaoFiltroVendedor(
          colunaVendedor,
          escopo,
          query.vendedorIds,
        ),
      ];
      if (query.uf) condicoes.push(Prisma.sql`c."uf" = ${query.uf}`);
      if (query.municipio) {
        condicoes.push(Prisma.sql`c."municipio" = ${query.municipio}`);
      }
      if (query.produtoId) {
        condicoes.push(Prisma.sql`p."id" = ${query.produtoId}`);
      }
      if (query.categoriaId) {
        condicoes.push(Prisma.sql`p."categoriaId" = ${query.categoriaId}`);
      }
      if (query.cnaeId) condicoes.push(Prisma.sql`k."id" = ${query.cnaeId}`);

      const grupoSql =
        query.visao === 'categoria'
          ? Prisma.sql`cat."id" AS "grupoId", cat."codigoErp" AS "grupoCodigo", cat."descricao" AS "grupoDescricao"`
          : query.visao === 'cnae'
            ? Prisma.sql`k."id" AS "grupoId", k."codigoErp" AS "grupoCodigo", k."descricao" AS "grupoDescricao"`
            : Prisma.sql`c."id" AS "grupoId", c."codigoErp" AS "grupoCodigo", c."razaoSocial" AS "grupoDescricao"`;

      const linhas = await tx.$queryRaw<
        Array<{
          grupoId: string | null;
          grupoCodigo: string | null;
          grupoDescricao: string | null;
          produtoId: string;
          produtoCodigo: string | null;
          produtoDescricao: string;
          unidade: string | null;
          clienteId: string;
          clienteCodigo: string | null;
          clienteDescricao: string;
          ano: number;
          mes: number;
          valor: number;
          quantidade: number;
          desconto: number;
        }>
      >(Prisma.sql`
        SELECT
          ${grupoSql},
          p."id"          AS "produtoId",
          p."codigoErp"   AS "produtoCodigo",
          p."descricao"   AS "produtoDescricao",
          p."unidade"     AS "unidade",
          c."id"          AS "clienteId",
          c."codigoErp"   AS "clienteCodigo",
          c."razaoSocial" AS "clienteDescricao",
          i."ano"         AS "ano",
          i."mes"         AS "mes",
          SUM(i."vlrTotal")::float8   AS "valor",
          SUM(i."quantidade")::float8 AS "quantidade",
          SUM(i."vlrDesconto")::float8 AS "desconto"
        FROM "notas_saida_itens" i
        JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
        JOIN "clientes" c ON c."id" = n."clienteId" AND c."deletedAt" IS NULL
        JOIN "produtos" p ON p."id" = i."produtoId" AND p."deletedAt" IS NULL
        LEFT JOIN "categorias" cat ON cat."id" = p."categoriaId"
        LEFT JOIN LATERAL (
          SELECT k1."id", k1."codigoErp", k1."descricao"
          FROM "cliente_cnaes" cc
          JOIN "cnaes" k1 ON k1."id" = cc."cnaeId" AND k1."deletedAt" IS NULL
          WHERE cc."clienteId" = c."id" AND cc."deletedAt" IS NULL
          ORDER BY cc."principal" DESC, cc."createdAt"
          LIMIT 1
        ) k ON true
        WHERE ${Prisma.join(condicoes, ' AND ')}
        GROUP BY 1, 2, 3, p."id", p."codigoErp", p."descricao", p."unidade",
          c."id", c."codigoErp", c."razaoSocial", i."ano", i."mes"
      `);

      const cabecalho = this.cabecalho(query, base);
      const colunas = cabecalho.colunas;
      const indicePorMes = new Map(
        colunas.map((c, k) => [emMeses(c.ano, c.mes), k]),
      );
      type No = Omit<EvolucaoVendasNo, 'filhos'> & {
        filhos: Map<string, No>;
      };
      const novoNo = (
        id: string,
        tipo: EvolucaoVendasNo['tipo'],
        codigo: string | null,
        descricao: string,
        unidade: string | null = null,
      ): No => ({
        id,
        tipo,
        codigo,
        descricao,
        unidade,
        valores: Array<number>(colunas.length).fill(0),
        total: 0,
        quantidade: 0,
        descontoMedio: null,
        filhos: new Map(),
      });
      const filho = (pai: Map<string, No>, chave: string, criar: () => No) => {
        let n = pai.get(chave);
        if (!n) {
          n = criar();
          pai.set(chave, n);
        }
        return n;
      };
      // Desconto médio ponderado: desconto e vendido somados por nó.
      const bases = new WeakMap<No, { desconto: number; vendido: number }>();
      const somar = (
        n: No,
        k: number,
        valor: number,
        qtd: number,
        desconto: number,
      ) => {
        n.valores[k] += valor;
        n.total += valor;
        n.quantidade += qtd;
        const b = bases.get(n) ?? { desconto: 0, vendido: 0 };
        b.desconto += desconto;
        b.vendido += valor;
        bases.set(n, b);
      };

      const raiz = new Map<string, No>();
      const totais = Array<number>(colunas.length).fill(0);
      let quantidadeTotal = 0;
      const semGrupo =
        query.visao === 'categoria'
          ? { id: SEM_CATEGORIA_ID, descricao: SEM_CATEGORIA_LABEL }
          : { id: SEM_CNAE_ID, descricao: SEM_CNAE_LABEL };

      for (const l of linhas) {
        const k = indicePorMes.get(emMeses(l.ano, l.mes));
        if (k === undefined) continue;
        const valor = Number(l.valor);
        const qtd = Number(l.quantidade);
        const desconto = Number(l.desconto ?? 0);
        const grupoId = l.grupoId ?? semGrupo.id;
        const grupo = filho(raiz, grupoId, () =>
          novoNo(
            grupoId,
            query.visao,
            l.grupoCodigo,
            l.grupoDescricao ?? semGrupo.descricao,
          ),
        );
        const produto = filho(grupo.filhos, l.produtoId, () =>
          novoNo(
            l.produtoId,
            'produto',
            l.produtoCodigo,
            l.produtoDescricao,
            l.unidade,
          ),
        );
        somar(grupo, k, valor, qtd, desconto);
        somar(produto, k, valor, qtd, desconto);
        // Cliente abaixo do produto só onde o grupo não é o próprio cliente.
        if (query.visao !== 'cliente') {
          const cliente = filho(produto.filhos, l.clienteId, () =>
            novoNo(l.clienteId, 'cliente', l.clienteCodigo, l.clienteDescricao),
          );
          somar(cliente, k, valor, qtd, desconto);
        }
        totais[k] += valor;
        quantidadeTotal += qtd;
      }

      const arredondar = (v: number) => Math.round(v * 100) / 100;
      const fechar = (mapa: Map<string, No>): EvolucaoVendasNo[] =>
        [...mapa.values()]
          .sort((a, b) => b.total - a.total)
          .map((n) => ({
            ...n,
            valores: n.valores.map(arredondar),
            total: arredondar(n.total),
            descontoMedio: descontoMedioPonderado(
              bases.get(n)?.desconto ?? 0,
              bases.get(n)?.vendido ?? 0,
            ),
            filhos: fechar(n.filhos),
          }));

      return {
        visao: query.visao,
        baseVendedor: base,
        periodo: cabecalho.periodo,
        colunas,
        linhas: fechar(raiz),
        totais: totais.map(arredondar),
        total: arredondar(totais.reduce((a, v) => a + v, 0)),
        quantidade: quantidadeTotal,
      };
    });
  }
}
