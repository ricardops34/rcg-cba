import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import {
  resolverEscopoOrcamentos,
  resolverEscopoVendedores,
  vendedoresDoFiltro,
  vendedoresPermitidos,
} from '../../common/escopo/escopo-vendedores';
import { condicaoBuscaTermosSql } from '../../common/busca/termos-busca';
import {
  resolverTabelaPrecoCliente,
  resolverTabelaPrecoPorPraca,
} from '../../common/precos/resolver-tabela-preco-cliente';
import {
  paginationToSkipTake,
  buildPaginatedResult,
} from '../../common/pagination/paginate';
import { ParametrosService } from '../parametros/parametros.service';
import { PESO_NIVEL_CNAE, sugestaoCompraQuerySchema } from '@plataforma/contracts';
import type {
  ClienteSemelhante,
  LeadSugestao,
  LeadSugestaoItem,
  ProdutoSugerido,
  SugestaoCompraCalculada,
  SugestaoCompraExcluirResultado,
  SugestaoCompraExecucao,
  SugestaoCompraGerarLoteBody,
  SugestaoCompraGerarResultado,
  SugestaoCompraListQuery,
  SugestaoCompraListRow,
  SugestaoCompraQuery,
  SugestaoCompraResultado,
} from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { registrarNotificacao } from '../notificacoes/registrar-notificacao';

/**
 * O que conta como venda — a mesma definição das Consultas e da Posição de
 * Cliente: nota ativa, fora de comodato e do tipo Normal. Devolução e remessa
 * não são compra e não podem virar sinal de afinidade.
 */
/** Teto do lote (timeout da transação em `gerarLote`). */
const TEMPO_MAXIMO_LOTE_MS = 15 * 60_000;

/**
 * O item de nota que conta como compra do cliente — no cálculo inteiro: a
 * cesta, a semelhança entre clientes e o que se sugere (decisão do usuário,
 * 2026-10-07: "só notas com financeiro e de categorias usadas"). `n` é a
 * nota, `i` o item.
 *
 * - Nota de venda: ativa, normal (`tipo = 'N'`), sem comodato e **com
 *   financeiro** — o mesmo critério de duplicata do Dashboard e das Consultas
 *   (`common/vendas/venda-analitica.ts`): nota que não gerou duplicata
 *   (bonificação, transferência, remessa) não é compra. `geraDuplicata` nulo
 *   é nota de integração antiga e cai na condição de pagamento.
 * - Item vivo, de produto de categoria **usada** (a raiz, como em
 *   `PRODUTO_VENDAVEL`).
 */
const NOTA_DE_VENDA = Prisma.sql`
  n."deletedAt" IS NULL AND n."ativo" = true AND n."comodato" = false AND n."tipo" = 'N'
  AND (n."geraDuplicata" = true OR (n."geraDuplicata" IS NULL AND n."condicaoPagamentoId" IS NOT NULL))
  AND EXISTS (
    SELECT 1 FROM "produtos" p_cat
    JOIN "categorias" cat_i ON cat_i."id" = p_cat."categoriaId"
    LEFT JOIN "categorias" pai_i ON pai_i."id" = cat_i."categoriaPaiId"
    WHERE p_cat."id" = i."produtoId"
      AND COALESCE(pai_i."usado", cat_i."usado") = true
  )`;

/**
 * Só se sugere **mercadoria que a empresa vende** (decisão do usuário,
 * 2026-10-07) — sobre o produto `pr`:
 *
 * - ativo (não bloqueado) e não excluído;
 * - de categoria marcada como **usada** (Cadastros > Categorias, a mesma
 *   marcação do Dashboard Comercial). Vale a raiz: produto ligado a uma
 *   subcategoria olha a categoria pai. Fica fora o que não é mercadoria —
 *   serviços, comodatos, descontinuados, frete, amostras, imobilizado — e o
 *   produto sem categoria;
 * - não é equipamento de comodato: nem cadastrado em Equipamentos de
 *   Comodato, nem de categoria marcada como de equipamento.
 */
const PRODUTO_VENDAVEL = Prisma.sql`
  pr."deletedAt" IS NULL AND pr."ativo" = true
  AND EXISTS (
    SELECT 1 FROM "categorias" cat
    LEFT JOIN "categorias" pai ON pai."id" = cat."categoriaPaiId"
    WHERE cat."id" = pr."categoriaId"
      AND COALESCE(pai."usado", cat."usado") = true
  )
  AND NOT EXISTS (
    SELECT 1 FROM "equipamentos_comodato" ec
    WHERE ec."produtoId" = pr."id" AND ec."deletedAt" IS NULL
  )
  AND NOT EXISTS (
    SELECT 1 FROM "categorias" ce
    WHERE ce."id" IN (pr."categoriaId", pr."subCategoriaId")
      AND ce."equipamentoComodato" = true
  )`;

/**
 * Tradução do nível numérico que a query devolve (`MAX(nivel)`, do mais
 * próximo ao mais distante) para o nome do parentesco. Precisa ser número no
 * SQL para o `MAX()` escolher o mais próximo; vira nome aqui, onde é lido.
 */
const NIVEL_CNAE: Record<number, keyof typeof PESO_NIVEL_CNAE | undefined> = {
  4: 'subclasse',
  3: 'classe',
  2: 'grupo',
  1: 'divisao',
};

/**
 * Teto do sinal de "ramo vizinho", multiplicando o peso do nível.
 *
 * 0,2 não é arbitrário: o menor score possível por CNAE idêntico é 0,217 (um
 * único CNAE em comum, sem ser o principal → 0,65/3). Com este teto, o vizinho
 * mais próximo — mesma classe — chega a 0,14, ficando garantidamente abaixo.
 * Mexer nisto sem refazer a conta inverte a ordem entre "mesmo ramo" e "ramo
 * parecido".
 */
const TETO_VIZINHO = 0.2;

/**
 * Quantos clientes que compraram no período o nível de CNAE precisa ter para
 * servir de ramo (ver `clientesDoMesmoRamo`). Abaixo disso, sobe um degrau
 * (subclasse → classe → grupo). Cinco porque o produto sugerido precisa ser
 * comprado por pelo menos dois da referência: com um ou dois clientes, a
 * sugestão vira o hábito de uma loja, não o padrão do ramo.
 */
const MIN_PARES_RAMO = 5;

interface LinhaSemelhante {
  clienteId: string;
  razaoSocial: string;
  codigoErp: string | null;
  municipio: string | null;
  uf: string | null;
  produtosEmComum: number;
  tamanhoCesta: number;
  cnaesEmComum: number;
  nivelMaximo: number;
  naCarteira: boolean;
  mesmoCnaePrincipal: boolean;
  mesmaRegiao: boolean;
}

interface LinhaProduto {
  produtoId: string;
  codigoErp: string;
  descricao: string;
  clientes: number;
  valorTotal: number;
  ultimaCompra: Date | null;
  evidencia: string[] | null;
  outrosClientes: number;
}

interface LinhaListagem {
  id: string;
  codigoErp: string | null;
  razaoSocial: string;
  municipio: string | null;
  uf: string | null;
  ativo: boolean;
  bloqueado: boolean;
  ultimoCalculo: Date | null;
  qtdSugestoes: number;
}

/**
 * Sugestão de compra por afinidade entre clientes.
 *
 * A pergunta que responde: *"clientes parecidos com este compram alguma coisa
 * que ele não compra?"* — que é a conversa de cross-sell que o vendedor já tenta
 * fazer de cabeça, só que sobre 800 clientes e milhares de produtos.
 *
 * ## Escopo: compara com a base inteira, identifica só a carteira
 *
 * O **alvo** precisa estar na carteira do usuário — consultar cliente alheio
 * continua vedado. Os **comparáveis**, não: a semelhança por ramo diz muito
 * mais com 800 clientes do que com os 60 de uma carteira, e o que se entrega
 * aqui são produtos, não clientes.
 *
 * O que fecha a porta é a saída, não a entrada. Comparável de outra carteira
 * volta sem identificação (`naCarteira: false`, sem razão social, sem id, sem
 * município) e não pode ser nomeado na evidência — vira contagem. Ele
 * contribuiu para o padrão sem nunca ter sido revelado.
 *
 * Ao acrescentar campo ao retorno de `clientesSemelhantes`, lembre que parte
 * deles é de carteira alheia: todo campo novo precisa passar pelo mesmo corte.
 */
@Injectable()
export class SugestaoCompraService {
  private readonly logger = new Logger(SugestaoCompraService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  async paraCliente(
    empresaId: string,
    user: AuthenticatedUser,
    clienteId: string,
    query: SugestaoCompraQuery,
  ): Promise<SugestaoCompraResultado> {
    return this.prisma.withTenant(
      empresaId,
      async (tx) => {
        const escopo = await resolverEscopoVendedores(tx, empresaId, user);

        const alvo = await tx.cliente.findFirst({
          where: {
            id: clienteId,
            empresaId,
            deletedAt: null,
            ...(escopo ? { vendedorId: { in: escopo } } : {}),
          },
          select: {
            id: true,
            razaoSocial: true,
            municipio: true,
            uf: true,
            tabelaPrecoId: true,
            cnpjCpf: true,
          },
        });
        if (!alvo) throw new NotFoundException('Cliente não encontrado');

        const meses = await this.parametros.obterNumero(
          empresaId,
          'SUGESTAO_COMPRA_MESES',
          query.meses,
          tx,
        );
        const desde = new Date();
        desde.setMonth(desde.getMonth() - meses);

        const cnaesAlvo = await tx.clienteCnae.findMany({
          where: { empresaId, clienteId, deletedAt: null },
          include: { cnae: { select: { codigoErp: true, descricao: true } } },
          orderBy: { principal: 'desc' },
        });

        const cestaAlvo = await this.cestaDoCliente(
          tx,
          empresaId,
          clienteId,
          desde,
        );

        const vazio = (aviso: string): SugestaoCompraResultado => ({
          clienteId: alvo.id,
          razaoSocial: alvo.razaoSocial,
          produtosNaCesta: cestaAlvo.length,
          cnaes: cnaesAlvo.map(
            (c) => `${c.cnae.codigoErp ?? '—'} — ${c.cnae.descricao}`,
          ),
          clientesSemelhantes: [],
          sugestoes: [],
          aviso,
        });

        // A comparação é só com clientes da mesma atividade — comparar com a
        // base toda sugeria produto sem ligação com o ramo (decisão do
        // usuário, 2026-10-07). CPF e cliente sem CNAE ficam de fora.
        const inelegivel = await this.motivoInelegivel(
          tx,
          empresaId,
          clienteId,
          alvo.cnpjCpf,
        );
        if (inelegivel) return vazio(inelegivel);
        const ramo = await this.clientesDoMesmoRamo(
          tx,
          empresaId,
          clienteId,
          desde,
        );
        if (!ramo || ramo.pares.length === 0) {
          return vazio(
            'Nenhum outro cliente ativo do mesmo ramo, nem da mesma classe ou grupo de atividade (CNAE principal), para comparar.',
          );
        }

        // Sem histórico não há cesta a comparar. O cálculo gravado cai no
        // ramo inteiro nesse caso; aqui, que devolve a evidência de
        // semelhança, o aviso pede para usar o cálculo.
        if (cestaAlvo.length === 0) {
          return vazio(
            'Este cliente não tem compras no período — sem cesta para comparar. ' +
              'Aumente a janela de meses ou use a lista de mais vendidos do ramo.',
          );
        }

        const semelhantes = await this.buscarSemelhantes(tx, {
          empresaId,
          clienteId,
          escopo,
          desde,
          cestaAlvo,
          municipio: alvo.municipio,
          uf: alvo.uf,
          query,
          hierarquico: query.afinidadeCnae === 'hierarquica',
          restringirA: ramo.pares,
        });

        if (semelhantes.length === 0) {
          return vazio(
            'Nenhum cliente do mesmo ramo com compras no período para comparar.',
          );
        }

        const produtos = await this.produtosDosSemelhantes(tx, {
          empresaId,
          desde,
          semelhantes: semelhantes.map((s) => s.clienteId),
          daCarteira: semelhantes
            .filter((s) => s.naCarteira)
            .map((s) => s.clienteId),
          cestaAlvo,
          limite: query.limite,
        });

        if (produtos.length === 0) {
          return vazio(
            'Os clientes semelhantes não compram nada além do que este cliente já compra.',
          );
        }

        const precos = await this.precosNaTabelaDoCliente(
          tx,
          empresaId,
          alvo.tabelaPrecoId,
          produtos.map((p) => p.produtoId),
        );

        const total = semelhantes.length;
        const sugestoes: ProdutoSugerido[] = produtos.map((p) => {
          const cobertura = p.clientes / total;
          return {
            produtoId: p.produtoId,
            codigoErp: p.codigoErp,
            descricao: p.descricao,
            score: Math.round(cobertura * 100) / 100,
            semelhantesQueCompram: p.clientes,
            totalSemelhantes: total,
            cobertura: Math.round(cobertura * 100) / 100,
            valorMedio:
              Math.round((p.valorTotal / Math.max(p.clientes, 1)) * 100) / 100,
            ultimaCompraNoGrupo: p.ultimaCompra ?? null,
            precoTabelaCliente: precos.get(p.produtoId) ?? null,
            // Sem nomes a mostrar (todos os compradores são de outras
            // carteiras), a evidência vira o número — que continua sendo
            // argumento, sem identificar ninguém.
            evidencia: [
              ...(p.evidencia ?? []),
              ...(p.outrosClientes > 0
                ? [
                    `+${p.outrosClientes} cliente(s) do mesmo perfil em outras carteiras`,
                  ]
                : []),
            ],
          };
        }) as ProdutoSugerido[];

        return {
          clienteId: alvo.id,
          razaoSocial: alvo.razaoSocial,
          produtosNaCesta: cestaAlvo.length,
          cnaes: cnaesAlvo.map(
            (c) => `${c.cnae.codigoErp ?? '—'} — ${c.cnae.descricao}`,
          ),
          // Anonimização acontece **aqui**, na saída: o cálculo acima precisou
          // dos ids reais para agregar os produtos. Quem está fora da carteira
          // contribuiu para o padrão e volta sem identificação.
          clientesSemelhantes: semelhantes.map((s) =>
            s.naCarteira
              ? s
              : {
                  ...s,
                  clienteId: '',
                  razaoSocial: 'Cliente de outra carteira',
                  codigoErp: null,
                  municipio: null,
                  uf: null,
                },
          ),
          sugestoes,
          aviso: null,
        };
      },
      // A varredura de cesta cruza a maior tabela da base; o default de 5s do
      // Prisma é curto para carteiras grandes.
      { timeout: 30_000 },
    );
  }

  /**
   * Listagem administrativa: um cliente por linha, com quando a sugestão dele
   * foi calculada pela última vez — mesmo escopo hierárquico de
   * `listagemPosicao` (vendedor vê a própria carteira; supervisor/gerente, o
   * time; quem não tem cadastro de Vendedor — Administrador Empresa,
   * Administrativo, Diretor — vê tudo).
   */
  async listagem(
    empresaId: string,
    user: AuthenticatedUser,
    query: SugestaoCompraListQuery,
  ): Promise<{
    data: SugestaoCompraListRow[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);

      const condicoes: Prisma.Sql[] = [
        Prisma.sql`c."empresaId" = ${empresaId}`,
        Prisma.sql`c."deletedAt" IS NULL`,
      ];
      if (escopo !== null) {
        condicoes.push(
          escopo.length > 0
            ? Prisma.sql`c."vendedorId" IN (${Prisma.join(escopo)})`
            : Prisma.sql`false`,
        );
      }
      const pedidos = vendedoresDoFiltro(query);
      if (pedidos) {
        const ok = vendedoresPermitidos(escopo, pedidos);
        condicoes.push(
          ok.length
            ? Prisma.sql`c."vendedorId" IN (${Prisma.join(ok)})`
            : Prisma.sql`false`,
        );
      }
      if (query.ativo !== undefined) condicoes.push(Prisma.sql`c."ativo" = ${query.ativo}`);
      if (query.uf) condicoes.push(Prisma.sql`c."uf" = ${query.uf}`);
      if (query.municipio) condicoes.push(Prisma.sql`c."municipio" = ${query.municipio}`);
      const buscaSql = condicaoBuscaTermosSql(query.search, [
        Prisma.sql`c."razaoSocial"`,
        Prisma.sql`c."nomeFantasia"`,
        Prisma.sql`c."codigoErp"`,
        Prisma.sql`c."cnpjCpf"`,
      ]);
      if (buscaSql) condicoes.push(buscaSql);
      // Mesma expressão de ClientesService.listagemPosicao — não reinventada
      // aqui, para as duas telas concordarem sobre quem está bloqueado.
      const bloqueadoExpr = Prisma.sql`(c."dataBloqueio" IS NOT NULL AND (c."dataReativacao" IS NULL OR c."dataReativacao" < c."dataBloqueio"))`;
      if (query.bloqueado !== undefined) {
        condicoes.push(query.bloqueado ? bloqueadoExpr : Prisma.sql`NOT ${bloqueadoExpr}`);
      }

      const where = Prisma.join(condicoes, ' AND ');

      const sortMap: Record<string, Prisma.Sql> = {
        razaoSocial: Prisma.sql`c."razaoSocial"`,
        codigoErp: Prisma.sql`c."codigoErp"`,
        municipio: Prisma.sql`c."municipio"`,
        ultimoCalculo: Prisma.sql`s."ultimoCalculo"`,
        ativo: Prisma.sql`c."ativo"`,
      };
      const sortField = query.sortBy && Object.hasOwn(sortMap, query.sortBy) ? query.sortBy : 'razaoSocial';
      const sortDir = query.sortOrder === 'desc' ? Prisma.raw('DESC') : Prisma.raw('ASC');

      const { skip, take } = paginationToSkipTake(query);

      const select = Prisma.sql`
        SELECT
          c.id, c."codigoErp", c."razaoSocial", c."municipio", c."uf", c."ativo",
          ${bloqueadoExpr} AS "bloqueado",
          s."ultimoCalculo",
          COALESCE(s.qtd, 0)::int AS "qtdSugestoes"
        FROM clientes c
        LEFT JOIN (
          SELECT "clienteId", MAX("geradaEm") AS "ultimoCalculo", COUNT(*)::int AS qtd
          FROM sugestoes_compra
          WHERE "empresaId" = ${empresaId}
          GROUP BY "clienteId"
        ) s ON s."clienteId" = c.id
        WHERE ${where}
        ORDER BY ${sortMap[sortField]} ${sortDir} NULLS LAST
        LIMIT ${take} OFFSET ${skip}
      `;
      const countSelect = Prisma.sql`SELECT COUNT(*)::int AS count FROM clientes c WHERE ${where}`;

      const [rows, countRows] = await Promise.all([
        tx.$queryRaw<LinhaListagem[]>(select),
        tx.$queryRaw<{ count: number }[]>(countSelect),
      ]);

      const data: SugestaoCompraListRow[] = rows.map((r) => ({
        id: r.id,
        codigoErp: r.codigoErp,
        razaoSocial: r.razaoSocial,
        municipio: r.municipio,
        uf: r.uf,
        ativo: r.ativo,
        bloqueado: r.bloqueado,
        ultimoCalculo: r.ultimoCalculo ? r.ultimoCalculo.toISOString() : null,
        qtdSugestoes: r.qtdSugestoes,
      }));

      return buildPaginatedResult(data, countRows[0]?.count ?? 0, query);
    });
  }

  /**
   * O que já está gravado para um cliente — não um cálculo ao vivo. Alimenta
   * a ação "Visualizar" da listagem e a aba de Sugestão na Posição de
   * Cliente, que precisam mostrar exatamente a mesma coisa.
   */
  async calculadaDoCliente(
    empresaId: string,
    user: AuthenticatedUser,
    clienteId: string,
    paraOrcamento = false,
  ): Promise<SugestaoCompraCalculada> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      // `paraOrcamento`: a aba Sugestão do orçamento segue o escopo do
      // orçamento (quem "atende outras carteiras" orça qualquer cliente).
      const escopo = paraOrcamento
        ? await resolverEscopoOrcamentos(tx, empresaId, user)
        : await resolverEscopoVendedores(tx, empresaId, user);
      const cliente = await tx.cliente.findFirst({
        where: {
          id: clienteId,
          empresaId,
          deletedAt: null,
          ...(escopo ? { vendedorId: { in: escopo } } : {}),
        },
        select: { id: true, razaoSocial: true, cnpjCpf: true },
      });
      if (!cliente) throw new NotFoundException('Cliente não encontrado');

      const itens = await tx.sugestaoCompraGerada.findMany({
        where: { empresaId, clienteId },
        orderBy: { ordem: 'asc' },
        select: {
          produtoId: true,
          ordem: true,
          score: true,
          motivo: true,
          origem: true,
          geradaEm: true,
          produto: { select: { codigoErp: true, descricao: true } },
        },
      });

      const ultimoCalculo = itens.reduce<Date | null>(
        (max, it) => (!max || it.geradaEm > max ? it.geradaEm : max),
        null,
      );

      // Preço de agora, não o do cálculo: é o que entra no orçamento quando o
      // vendedor adiciona a sugestão. Mesma resolução de tabela do orçamento
      // (preco-produto), para os dois não divergirem.
      const precos = itens.length
        ? await this.precosNaTabelaDoCliente(
            tx,
            empresaId,
            await resolverTabelaPrecoCliente(tx, empresaId, clienteId),
            itens.map((it) => it.produtoId),
          )
        : new Map<string, number>();

      return {
        clienteId: cliente.id,
        razaoSocial: cliente.razaoSocial,
        ultimoCalculo: ultimoCalculo ? ultimoCalculo.toISOString() : null,
        itens: itens.map((it) => ({
          produtoId: it.produtoId,
          codigoErp: it.produto.codigoErp,
          descricao: it.produto.descricao,
          ordem: it.ordem,
          score: it.score,
          motivo: it.motivo,
          origem: it.origem,
          geradaEm: it.geradaEm.toISOString(),
          precoTabelaCliente: precos.get(it.produtoId) ?? null,
        })),
        // Lista vazia: o motivo de verdade, em vez de "use Calcular" — a
        // maioria vê a aba sem poder calcular (20/11/2026).
        aviso: itens.length
          ? null
          : ((await this.motivoInelegivel(
              tx,
              empresaId,
              clienteId,
              cliente.cnpjCpf,
            )) ?? 'Ainda não calculada para este cliente.'),
      };
    });
  }

  /**
   * Clientes que podem receber sugestão gerada: dentro do escopo, ativos e
   * **não bloqueados** — mesma expressão de bloqueio de
   * `ClientesService.listagemPosicao`, não reinventada aqui. `codigoDe`/
   * `codigoAte` (inclusive nas duas pontas) implementam a faixa "Cliente de/
   * até" do botão de lote; ausentes, não limitam aquela ponta.
   */
  private async clientesElegiveis(
    tx: TenantTx,
    empresaId: string,
    escopo: string[] | null,
    faixa: { codigoDe?: string; codigoAte?: string } = {},
    /**
     * `true` devolve o **recorte inteiro** (escopo + faixa), elegível ou não:
     * é de quem o lote apaga a sugestão anterior — CPF ou cliente sem CNAE
     * não pode ficar com a sugestão de um cálculo antigo.
     */
    recorteInteiro = false,
  ): Promise<{ id: string }[]> {
    const condicoes: Prisma.Sql[] = [
      Prisma.sql`"empresaId" = ${empresaId}`,
      Prisma.sql`"deletedAt" IS NULL`,
    ];
    if (!recorteInteiro) {
      condicoes.push(
        Prisma.sql`"ativo" = true`,
        Prisma.sql`NOT ("dataBloqueio" IS NOT NULL AND ("dataReativacao" IS NULL OR "dataReativacao" < "dataBloqueio"))`,
        // A sugestão é pelo ramo (ver `gerarLinhasParaCliente`): só CNPJ, e só
        // com CNAE vinculado.
        Prisma.sql`length(regexp_replace(COALESCE("cnpjCpf", ''), '[^0-9]', '', 'g')) = 14`,
        Prisma.sql`EXISTS (SELECT 1 FROM "cliente_cnaes" cc WHERE cc."clienteId" = "clientes"."id" AND cc."deletedAt" IS NULL)`,
      );
    }
    if (escopo !== null) {
      condicoes.push(
        escopo.length > 0
          ? Prisma.sql`"vendedorId" IN (${Prisma.join(escopo)})`
          : Prisma.sql`false`,
      );
    }
    if (faixa.codigoDe) condicoes.push(Prisma.sql`"codigoErp" >= ${faixa.codigoDe}`);
    if (faixa.codigoAte) condicoes.push(Prisma.sql`"codigoErp" <= ${faixa.codigoAte}`);

    return tx.$queryRaw<{ id: string }[]>(
      Prisma.sql`SELECT "id" FROM "clientes" WHERE ${Prisma.join(condicoes, ' AND ')}`,
    );
  }

  /**
   * Exclui a sugestão calculada (`origem: local`): de um cliente, ou do
   * recorte (escopo do usuário + faixa de código; sem faixa, o escopo
   * inteiro). Recusa enquanto um "Calcular" em lote roda — ele regravaria
   * por cima no fim, e quem excluiu acharia que não funcionou.
   */
  async excluirCalculo(
    empresaId: string,
    user: AuthenticatedUser,
    filtro: {
      clienteId?: string;
      clienteCodigoDe?: string;
      clienteCodigoAte?: string;
    },
  ): Promise<SugestaoCompraExcluirResultado> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const rodando = await tx.sugestaoCompraExecucao.count({
        where: { empresaId, situacao: 'rodando' },
      });
      if (rodando > 0) {
        throw new ConflictException(
          'Há um cálculo em andamento nesta empresa. Aguarde ele terminar para excluir.',
        );
      }
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);

      let clienteIds: string[];
      if (filtro.clienteId) {
        const cliente = await tx.cliente.findFirst({
          where: {
            id: filtro.clienteId,
            empresaId,
            deletedAt: null,
            ...(escopo ? { vendedorId: { in: escopo } } : {}),
          },
          select: { id: true },
        });
        if (!cliente) throw new NotFoundException('Cliente não encontrado');
        clienteIds = [cliente.id];
      } else {
        const recorte = await this.clientesElegiveis(
          tx,
          empresaId,
          escopo,
          {
            codigoDe: filtro.clienteCodigoDe,
            codigoAte: filtro.clienteCodigoAte,
          },
          true,
        );
        clienteIds = recorte.map((c) => c.id);
      }
      if (clienteIds.length === 0)
        return { clientes: 0, sugestoesExcluidas: 0 };

      const afetados = await tx.sugestaoCompraGerada.groupBy({
        by: ['clienteId'],
        where: { empresaId, origem: 'local', clienteId: { in: clienteIds } },
      });
      const { count } = await tx.sugestaoCompraGerada.deleteMany({
        where: { empresaId, origem: 'local', clienteId: { in: clienteIds } },
      });
      return { clientes: afetados.length, sugestoesExcluidas: count };
    });
  }

  /**
   * Os clientes do mesmo ramo do cliente — a única base de comparação da
   * sugestão (gravada ou ao vivo). O ramo é o CNAE principal (sem principal
   * marcado, todos os CNAEs dele); do mesmo ramo é o cliente ativo da base
   * inteira cujo CNAE principal cai no mesmo nível do código.
   *
   * **Em degraus** (decisão do usuário, 2026-11-11 — amplia a de 2026-10-07,
   * que era só a subclasse exata): mesma subclasse (7 dígitos) → mesma
   * classe (5) → mesmo grupo (3), parando no primeiro nível com pelo menos
   * `MIN_PARES_RAMO` clientes que compraram no período. Muita subclasse tem
   * zero ou um cliente, e a regra exata deixava esses clientes sem sugestão.
   * Nenhum nível chega ao mínimo: fica o mais amplo que tiver alguém que
   * comprou. A divisão (2 dígitos) não entra — junta negócios que não compram
   * a mesma coisa (ver `PESO_NIVEL_CNAE`). O rótulo diz o nível usado, para o
   * motivo gravado não vender "mesmo ramo" quando foi o grupo.
   *
   * null quando o cliente não tem CNAE: sem atividade, não há com quem
   * comparar.
   */
  private async clientesDoMesmoRamo(
    tx: TenantTx,
    empresaId: string,
    clienteId: string,
    desde: Date,
  ): Promise<{ pares: string[]; rotulo: string } | null> {
    const vinculos = await tx.clienteCnae.findMany({
      where: { empresaId, clienteId, deletedAt: null },
      select: {
        cnaeId: true,
        principal: true,
        cnae: { select: { codigoErp: true, descricao: true } },
      },
    });
    const principais = vinculos.filter((v) => v.principal);
    const doRamo = principais.length > 0 ? principais : vinculos;
    return this.ramoDosCnaes(
      tx,
      empresaId,
      doRamo.map((v) => ({
        codigo: v.cnae.codigoErp,
        descricao: v.cnae.descricao,
      })),
      desde,
      clienteId,
    );
  }

  /**
   * Os degraus de `clientesDoMesmoRamo` a partir dos códigos: o alvo pode ser
   * um cliente ou um lead, que tem CNAE mas não tem cadastro. `clienteId` é o
   * próprio alvo, que não se compara consigo (nulo no lead sem cadastro).
   */
  private async ramoDosCnaes(
    tx: TenantTx,
    empresaId: string,
    cnaes: { codigo: string | null; descricao: string | null }[],
    desde: Date,
    clienteId: string | null,
  ): Promise<{ pares: string[]; rotulo: string } | null> {
    const alvos = cnaes
      .map((c) => ({ ...c, codigo: (c.codigo ?? '').replace(/\D/g, '') }))
      .filter((c) => c.codigo.length === 7);
    if (alvos.length === 0) return null;
    const codigosAlvo = alvos.map((c) => c.codigo);

    // Uma consulta só, no nível mais amplo (grupo); os degraus se resolvem
    // aqui, pelo prefixo do código. `comprou` usa a mesma definição de venda
    // do resto do cálculo.
    const grupos = [...new Set(codigosAlvo.map((c) => c.slice(0, 3)))];
    const candidatos = await tx.$queryRaw<
      { clienteId: string; codigo: string; comprou: boolean }[]
    >(Prisma.sql`
      SELECT cc."clienteId", k."codigoErp" AS "codigo",
             EXISTS (
               SELECT 1
               FROM "notas_saida_itens" i
               JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
               WHERE i."empresaId" = ${empresaId}
                 AND i."clienteId" = cc."clienteId"
                 AND i."produtoId" IS NOT NULL
                 AND i."deletedAt" IS NULL
                 AND i."ativo" = true
                 AND i."dtEmissao" >= ${desde}
                 AND ${NOTA_DE_VENDA}
             ) AS "comprou"
      FROM "cliente_cnaes" cc
      JOIN "cnaes" k ON k."id" = cc."cnaeId"
      JOIN "clientes" c ON c."id" = cc."clienteId"
           AND c."deletedAt" IS NULL AND c."ativo" = true
      WHERE cc."empresaId" = ${empresaId}
        AND cc."deletedAt" IS NULL
        AND cc."principal" = true
        AND cc."clienteId" IS DISTINCT FROM ${clienteId}
        AND left(k."codigoErp", 3) IN (${Prisma.join(grupos)})
    `);

    const codigo = codigosAlvo[0];
    const descricao = alvos[0].descricao ?? '';
    const degraus = [
      {
        digitos: 7,
        rotulo: `do mesmo ramo (${codigo.slice(0, 4)}-${codigo[4]}/${codigo.slice(5)} ${descricao})`,
      },
      {
        digitos: 5,
        rotulo: `da mesma classe de atividade (CNAE ${codigo.slice(0, 4)}-${codigo[4]})`,
      },
      {
        digitos: 3,
        rotulo: `do mesmo grupo de atividade (CNAE ${codigo.slice(0, 2)}.${codigo[2]})`,
      },
    ];

    // Nenhum nível chegando ao mínimo: vale o mais amplo com alguém que
    // comprou; sem comprador em nível nenhum, o primeiro que tiver algum
    // cliente (o cálculo então cai no vazio pelo motivo certo).
    let maisAmploComCompra: { pares: string[]; rotulo: string } | null = null;
    let primeiroComPares: { pares: string[]; rotulo: string } | null = null;
    for (const degrau of degraus) {
      const prefixos = new Set(
        codigosAlvo.map((c) => c.slice(0, degrau.digitos)),
      );
      const doNivel = candidatos.filter((p) =>
        prefixos.has((p.codigo ?? '').slice(0, degrau.digitos)),
      );
      const compradores = new Set(
        doNivel.filter((p) => p.comprou).map((p) => p.clienteId),
      ).size;
      const atual = {
        pares: [...new Set(doNivel.map((p) => p.clienteId))],
        rotulo: degrau.rotulo,
      };
      if (compradores >= MIN_PARES_RAMO) return atual;
      if (compradores > 0) maisAmploComCompra = atual;
      if (!primeiroComPares && atual.pares.length > 0) primeiroComPares = atual;
    }
    return (
      maisAmploComCompra ??
      primeiroComPares ?? { pares: [], rotulo: degraus[0].rotulo }
    );
  }

  /**
   * Por que um cliente não recebe sugestão gravada, ou null se recebe. A
   * regra é pelo ramo, então CPF e cliente sem CNAE ficam de fora.
   */
  private async motivoInelegivel(
    tx: TenantTx,
    empresaId: string,
    clienteId: string,
    cnpjCpf: string | null,
  ): Promise<string | null> {
    if ((cnpjCpf ?? '').replace(/\D/g, '').length !== 14) {
      return 'A sugestão de compra é pelo ramo de atividade (CNAE) e vale só para CNPJ.';
    }
    const cnaes = await tx.clienteCnae.count({
      where: { empresaId, clienteId, deletedAt: null },
    });
    return cnaes === 0
      ? 'Cliente sem CNAE — a sugestão é pelo ramo de atividade. Atualize o cadastro pela Receita.'
      : null;
  }

  /**
   * O motor da sugestão **gravada** — compartilhado por `gerarLote` e
   * `gerarParaCliente` para as duas rotas nunca divergirem. Devolve as linhas
   * prontas para `createMany`, não grava nada.
   *
   * Regra (decisão do usuário, 2026-10-07): **semelhança de compra entre
   * clientes do mesmo CNAE**. "Outro açougue que compra parecido compra o
   * produto X e este açougue não compra: sugere X." Comparar com qualquer
   * cliente sugeria produto sem ligação com a atividade.
   *
   * 1. O ramo do cliente é o CNAE principal (sem principal marcado, todos os
   *    CNAEs dele); os do mesmo ramo são os clientes ativos da base inteira
   *    cujo CNAE principal é um desses — em degraus, subclasse → classe →
   *    grupo, quando o nível exato tem poucos clientes (2026-11-11, ver
   *    `clientesDoMesmoRamo`). O resultado são produtos, não clientes, e o
   *    ramo diz mais com a base toda do que com uma carteira.
   * 2. Dentro do ramo, os K que compram mais parecido (Jaccard das cestas).
   * 3. O que eles compram e este não, por quantos deles compram.
   *
   * Cliente sem compra no período (ou sem ninguém do ramo com produto em
   * comum) recebe o que o ramo inteiro compra.
   *
   * A consulta ao vivo (`paraCliente`, tela e assistente) usa o mesmo recorte
   * de ramo (`clientesDoMesmoRamo`).
   */
  private async gerarLinhasParaCliente(
    tx: TenantTx,
    empresaId: string,
    clienteId: string,
    desde: Date,
    queryPadrao: SugestaoCompraQuery,
    loteId: string,
  ): Promise<Prisma.SugestaoCompraGeradaCreateManyInput[]> {
    const ramo = await this.clientesDoMesmoRamo(
      tx,
      empresaId,
      clienteId,
      desde,
    );
    if (!ramo || ramo.pares.length === 0) return [];
    const pares = ramo.pares.map((clienteId) => ({ clienteId }));

    const cestaAlvo = await this.cestaDoCliente(
      tx,
      empresaId,
      clienteId,
      desde,
    );

    // Dentro do ramo, os que compram parecido: Jaccard entre as cestas
    // (interseção sobre união — penaliza quem compra de tudo). Os K mais
    // parecidos viram a referência; sem compra do cliente, ou sem ninguém do
    // ramo com produto em comum, a referência é o ramo inteiro.
    const medidas = cestaAlvo.length
      ? await tx.$queryRaw<
          { clienteId: string; tamanhoCesta: number; produtosEmComum: number }[]
        >(Prisma.sql`
          WITH cestas AS (
            SELECT i."clienteId", i."produtoId"
            FROM "notas_saida_itens" i
            JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
            WHERE i."empresaId" = ${empresaId}
              AND i."clienteId" IN (${Prisma.join(pares.map((p) => p.clienteId))})
              AND i."produtoId" IS NOT NULL
              AND i."deletedAt" IS NULL
              AND i."ativo" = true
              AND i."dtEmissao" >= ${desde}
              AND ${NOTA_DE_VENDA}
            GROUP BY i."clienteId", i."produtoId"
          )
          SELECT "clienteId",
                 COUNT(*)::int AS "tamanhoCesta",
                 COUNT(*) FILTER (WHERE "produtoId" = ANY(${cestaAlvo}::text[]))::int AS "produtosEmComum"
          FROM cestas
          GROUP BY "clienteId"
        `)
      : [];
    const parecidos = medidas
      .filter((m) => m.produtosEmComum > 0)
      .map((m) => ({
        clienteId: m.clienteId,
        indice:
          m.produtosEmComum /
          (cestaAlvo.length + m.tamanhoCesta - m.produtosEmComum),
      }))
      .sort((a, b) => b.indice - a.indice)
      .slice(0, queryPadrao.semelhantes);
    const porCompra = parecidos.length > 0;
    const referencia = porCompra
      ? parecidos.map((p) => p.clienteId)
      : pares.map((p) => p.clienteId);
    const total = referencia.length;

    const produtos = await this.produtosDaReferencia(tx, {
      empresaId,
      referencia,
      cestaAlvo,
      desde,
      limite: queryPadrao.limite,
    });
    if (produtos.length === 0) return [];

    const ramoTexto = ramo.rotulo;
    return produtos.map((p, i) => ({
      empresaId,
      clienteId,
      produtoId: p.produtoId,
      origem: 'local' as const,
      ordem: i + 1,
      score: Math.round((p.clientes / total) * 100) / 100,
      motivo: porCompra
        ? `${p.clientes} de ${total} clientes ${ramoTexto} com compras parecidas compram este produto`
        : `${p.clientes} de ${total} clientes ${ramoTexto} compram este produto`,
      loteId,
    }));
  }

  /** O que a referência compra e o alvo não, por quantos dela compram. */
  private async produtosDaReferencia(
    tx: TenantTx,
    p: {
      empresaId: string;
      referencia: string[];
      cestaAlvo: string[];
      desde: Date;
      limite: number;
    },
  ): Promise<
    {
      produtoId: string;
      codigoErp: string;
      descricao: string;
      clientes: number;
    }[]
  > {
    // Produto que só um da referência compra é idiossincrasia dele, não padrão
    // — salvo quando a referência tem só um cliente.
    const minimo = Math.min(2, p.referencia.length);
    return tx.$queryRaw(Prisma.sql`
      SELECT pr."id" AS "produtoId", pr."codigoErp", pr."descricao",
             COUNT(DISTINCT i."clienteId")::int AS "clientes"
      FROM "notas_saida_itens" i
      JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
      JOIN "produtos" pr ON pr."id" = i."produtoId"
           AND ${PRODUTO_VENDAVEL}
      WHERE i."empresaId" = ${p.empresaId}
        AND i."clienteId" IN (${Prisma.join(p.referencia)})
        AND i."produtoId" IS NOT NULL
        AND NOT (i."produtoId" = ANY(${p.cestaAlvo}::text[]))
        AND i."deletedAt" IS NULL
        AND i."ativo" = true
        AND i."dtEmissao" >= ${p.desde}
        AND ${NOTA_DE_VENDA}
      GROUP BY pr."id"
      HAVING COUNT(DISTINCT i."clienteId") >= ${minimo}
      ORDER BY "clientes" DESC, SUM(i."vlrTotal") DESC
      LIMIT ${p.limite}
    `);
  }

  /**
   * O que oferecer a um **lead**, pelos CNAEs dele (2026-12-07). Calculado na
   * hora, nada gravado: lead não tem compra, então a referência é o ramo
   * inteiro — o mesmo que o cliente sem compras recebe.
   *
   * 1. Atividade principal, com os degraus de `clientesDoMesmoRamo`.
   * 2. Atividades secundárias, como complemento: só a subclasse exata e só com
   *    `MIN_PARES_RAMO` compradores. Empresa registra CNAE secundário que não
   *    exerce; em degraus, ele puxaria produto sem ligação com o negócio.
   *
   * Lead que já virou cliente (`clienteId`) não recebe o que já compra. Só
   * saem produtos e contagens, nunca o nome dos clientes comparados. Quem
   * chama confere antes se o usuário vê o lead.
   */
  async paraLead(
    tx: TenantTx,
    empresaId: string,
    lead: {
      id: string;
      clienteId: string | null;
      municipio: string | null;
      uf: string | null;
      cnaes: { codigo: string; descricao: string | null; principal: boolean }[];
    },
  ): Promise<LeadSugestao> {
    if (lead.cnaes.length === 0) {
      return {
        leadId: lead.id,
        itens: [],
        aviso:
          'Lead sem CNAE — a sugestão é pelo ramo de atividade. Informe o CNPJ para buscar a empresa na Receita.',
      };
    }
    const padrao = sugestaoCompraQuerySchema.parse({});
    const meses = await this.parametros.obterNumero(
      empresaId,
      'SUGESTAO_COMPRA_MESES',
      padrao.meses,
      tx,
    );
    const desde = new Date();
    desde.setMonth(desde.getMonth() - meses);

    const cesta = lead.clienteId
      ? await this.cestaDoCliente(tx, empresaId, lead.clienteId, desde)
      : [];
    const principais = lead.cnaes.filter((c) => c.principal);
    const doRamo = principais.length > 0 ? principais : lead.cnaes;
    const secundarios = lead.cnaes.filter((c) => !doRamo.includes(c));

    const achados: Omit<
      LeadSugestaoItem,
      'ordem' | 'origem' | 'geradaEm' | 'precoTabelaCliente'
    >[] = [];

    const ramo = await this.ramoDosCnaes(
      tx,
      empresaId,
      doRamo,
      desde,
      lead.clienteId,
    );
    if (ramo && ramo.pares.length > 0) {
      const total = ramo.pares.length;
      const produtos = await this.produtosDaReferencia(tx, {
        empresaId,
        referencia: ramo.pares,
        cestaAlvo: cesta,
        desde,
        limite: padrao.limite,
      });
      for (const p of produtos) {
        achados.push({
          produtoId: p.produtoId,
          codigoErp: p.codigoErp,
          descricao: p.descricao,
          score: Math.round((p.clientes / total) * 100) / 100,
          motivo: `${p.clientes} de ${total} clientes ${ramo.rotulo} compram este produto`,
          base: 'principal',
        });
      }
    }

    if (secundarios.length > 0) {
      const produtos = await this.produtosDosCnaesSecundarios(tx, {
        empresaId,
        codigos: secundarios.map((c) => c.codigo),
        clienteId: lead.clienteId,
        foraDaLista: [...cesta, ...achados.map((a) => a.produtoId)],
        desde,
        limite: padrao.limite,
      });
      for (const p of produtos) {
        const nome =
          secundarios.find((c) => c.codigo === p.codigo)?.descricao ?? '';
        achados.push({
          produtoId: p.produtoId,
          codigoErp: p.codigoErp,
          descricao: p.descricao,
          score: Math.round((p.clientes / p.total) * 100) / 100,
          motivo: `${p.clientes} de ${p.total} clientes da atividade secundária (${p.codigo.slice(0, 4)}-${p.codigo[4]}/${p.codigo.slice(5)} ${nome}) compram este produto`,
          base: 'secundaria',
        });
      }
    }

    // Lead não tem tabela de preço: vale a padrão da praça, a mesma que o
    // orçamento avulso usa.
    const precos = achados.length
      ? await this.precosNaTabelaDoCliente(
          tx,
          empresaId,
          lead.clienteId
            ? await resolverTabelaPrecoCliente(tx, empresaId, lead.clienteId)
            : await resolverTabelaPrecoPorPraca(tx, empresaId, {
                municipio: lead.municipio,
                uf: lead.uf,
              }),
          achados.map((a) => a.produtoId),
        )
      : new Map<string, number>();
    const agora = new Date().toISOString();
    return {
      leadId: lead.id,
      itens: achados.map((a, i) => ({
        ...a,
        ordem: i + 1,
        origem: 'local' as const,
        geradaEm: agora,
        precoTabelaCliente: precos.get(a.produtoId) ?? null,
      })),
      aviso: achados.length
        ? null
        : 'Nenhum cliente das atividades (CNAE) deste lead com compras no período para comparar.',
    };
  }

  /**
   * Produtos comprados pelos clientes cujo CNAE principal é uma das
   * atividades secundárias do lead. O mesmo produto pode vir de mais de uma:
   * fica a atividade em que mais clientes compram. `total` são os clientes da
   * atividade, como no ramo principal.
   */
  private async produtosDosCnaesSecundarios(
    tx: TenantTx,
    p: {
      empresaId: string;
      codigos: string[];
      clienteId: string | null;
      foraDaLista: string[];
      desde: Date;
      limite: number;
    },
  ): Promise<
    {
      produtoId: string;
      codigoErp: string;
      descricao: string;
      codigo: string;
      clientes: number;
      total: number;
    }[]
  > {
    // Os clientes saem antes, numa consulta à parte: com a lista pronta o banco
    // varre as notas pelo cliente; tudo numa consulta só levava segundos.
    const pares = await tx.$queryRaw<
      { clienteId: string; codigo: string }[]
    >(Prisma.sql`
      SELECT DISTINCT cc."clienteId", k."codigoErp" AS "codigo"
      FROM "cliente_cnaes" cc
      JOIN "cnaes" k ON k."id" = cc."cnaeId"
      JOIN "clientes" c ON c."id" = cc."clienteId"
           AND c."deletedAt" IS NULL AND c."ativo" = true
      WHERE cc."empresaId" = ${p.empresaId}
        AND cc."deletedAt" IS NULL
        AND cc."principal" = true
        AND cc."clienteId" IS DISTINCT FROM ${p.clienteId}
        AND k."codigoErp" IN (${Prisma.join(p.codigos)})
    `);
    if (pares.length < MIN_PARES_RAMO) return [];
    const clienteIds = pares.map((x) => x.clienteId);

    return tx.$queryRaw(Prisma.sql`
      WITH cestas AS MATERIALIZED (
        SELECT i."clienteId", i."produtoId", SUM(i."vlrTotal") AS "valor"
        FROM "notas_saida_itens" i
        JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
        WHERE i."empresaId" = ${p.empresaId}
          AND i."clienteId" IN (${Prisma.join([...new Set(clienteIds)])})
          AND i."produtoId" IS NOT NULL
          AND i."deletedAt" IS NULL
          AND i."ativo" = true
          AND i."dtEmissao" >= ${p.desde}
          AND ${NOTA_DE_VENDA}
        GROUP BY i."clienteId", i."produtoId"
      ),
      pares AS MATERIALIZED (
        SELECT * FROM unnest(
          ${clienteIds}::text[],
          ${pares.map((x) => x.codigo)}::text[]
        ) AS u("clienteId", "codigo")
      ),
      compras AS MATERIALIZED (
        SELECT pa."codigo", ce.*
        FROM cestas ce
        JOIN pares pa ON pa."clienteId" = ce."clienteId"
      ),
      atividades AS (
        SELECT t."codigo", t."total"
        FROM (
          SELECT "codigo", COUNT(*)::int AS "total" FROM pares GROUP BY "codigo"
        ) t
        JOIN (
          SELECT "codigo" FROM compras
          GROUP BY "codigo"
          HAVING COUNT(DISTINCT "clienteId") >= ${MIN_PARES_RAMO}
        ) q ON q."codigo" = t."codigo"
      ),
      melhores AS (
        SELECT DISTINCT ON (co."produtoId")
               co."produtoId", co."codigo", a."total",
               COUNT(*)::int AS "clientes", SUM(co."valor") AS "valor"
        FROM compras co
        JOIN atividades a ON a."codigo" = co."codigo"
        WHERE NOT (co."produtoId" = ANY(${p.foraDaLista}::text[]))
        GROUP BY co."produtoId", co."codigo", a."total"
        HAVING COUNT(*) >= 2
        ORDER BY co."produtoId", COUNT(*) DESC, SUM(co."valor") DESC
      )
      SELECT m."produtoId", pr."codigoErp", pr."descricao",
             m."codigo", m."clientes", m."total"
      FROM melhores m
      JOIN "produtos" pr ON pr."id" = m."produtoId" AND ${PRODUTO_VENDAVEL}
      ORDER BY m."clientes" DESC, m."valor" DESC
      LIMIT ${p.limite}
    `);
  }

  /**
   * Roda o mesmo motor de `paraCliente` para os clientes elegíveis (escopo do
   * usuário, ativos, não bloqueados, e a faixa de código quando informada) e
   * grava o resultado em `sugestoes_compra` (`origem: 'local'`) — o que faz o
   * catálogo de sugestões parar de depender de uma consulta síncrona cara a
   * cada leitura. É o que `clientes_sem_compra_no_mes` (WhatsApp funcionário)
   * espera encontrar já gravado.
   *
   * Disparo manual, de propósito: hoje não há scheduler no projeto, e um job
   * automático traria uma decisão de cadência que ainda não foi tomada.
   *
   * A substituição do lote anterior é **por cliente processado**, não pela
   * empresa inteira: rodar só a faixa "004000 a 004999" não pode apagar a
   * sugestão de quem está fora dela.
   */
  async gerarLote(
    empresaId: string,
    user: AuthenticatedUser,
    body: SugestaoCompraGerarLoteBody = {},
  ): Promise<SugestaoCompraGerarResultado> {
    const loteId = randomUUID();
    const queryPadrao = {
      ...sugestaoCompraQuerySchema.parse({}),
      ...(body.meses ? { meses: body.meses } : {}),
    };

    return this.prisma.withTenant(
      empresaId,
      async (tx) => {
        const escopo = await resolverEscopoVendedores(tx, empresaId, user);

        const meses = await this.parametros.obterNumero(
          empresaId,
          'SUGESTAO_COMPRA_MESES',
          queryPadrao.meses,
          tx,
        );
        const desde = new Date();
        desde.setMonth(desde.getMonth() - meses);

        const clientes = await this.clientesElegiveis(tx, empresaId, escopo, {
          codigoDe: body.clienteCodigoDe,
          codigoAte: body.clienteCodigoAte,
        });

        const linhas: Prisma.SugestaoCompraGeradaCreateManyInput[] = [];
        let clientesComSugestao = 0;

        // Sequencial, de propósito: cada cliente já dispara uma varredura
        // pesada sobre a base inteira (a mesma de `paraCliente`, que usa 30s
        // de timeout para um cliente só). Em paralelo isso satura o pool de
        // conexões do Postgres sem acelerar nada — a base é a mesma para
        // todo mundo.
        for (const cliente of clientes) {
          const geradas = await this.gerarLinhasParaCliente(
            tx,
            empresaId,
            cliente.id,
            desde,
            queryPadrao,
            loteId,
          );
          if (geradas.length > 0) {
            linhas.push(...geradas);
            clientesComSugestao += 1;
          }
        }

        // Apaga a sugestão anterior do recorte inteiro, não só de quem foi
        // recalculado: CPF, cliente sem CNAE, inativo ou bloqueado não pode
        // ficar com a sugestão de um cálculo antigo.
        const recorte = await this.clientesElegiveis(
          tx,
          empresaId,
          escopo,
          { codigoDe: body.clienteCodigoDe, codigoAte: body.clienteCodigoAte },
          true,
        );
        if (recorte.length > 0) {
          await tx.sugestaoCompraGerada.deleteMany({
            where: {
              empresaId,
              origem: 'local',
              clienteId: { in: recorte.map((c) => c.id) },
            },
          });
        }
        if (linhas.length > 0) {
          await tx.sugestaoCompraGerada.createMany({ data: linhas });
        }

        return {
          loteId,
          clientesProcessados: clientes.length,
          clientesComSugestao,
          sugestoesGravadas: linhas.length,
        };
      },
      // Lote sobre (até) a base inteira: uma varredura pesada por cliente
      // elegível, então o timeout da tela (30s, para um cliente só) não chega
      // perto do necessário aqui.
      { timeout: TEMPO_MAXIMO_LOTE_MS },
    );
  }

  /**
   * "Calcular" em lote em segundo plano. O lote pode levar minutos (uma
   * varredura por cliente), então o pedido só registra a execução e responde;
   * o cálculo corre depois, e a tela acompanha por `ultimaExecucao`.
   *
   * Uma execução em andamento por empresa — quem garante é o índice parcial
   * único da migration, não esta checagem. Execução que ficou "rodando" além
   * do tempo máximo do lote (a API reiniciou no meio) é dada como falha, senão
   * travaria a empresa para sempre.
   */
  async iniciarLote(
    empresaId: string,
    user: AuthenticatedUser,
    body: SugestaoCompraGerarLoteBody = {},
  ): Promise<SugestaoCompraExecucao> {
    const limite = new Date(Date.now() - TEMPO_MAXIMO_LOTE_MS - 5 * 60_000);
    let execucao: { id: string };
    try {
      execucao = await this.prisma.withTenant(empresaId, async (tx) => {
        await tx.sugestaoCompraExecucao.updateMany({
          where: { empresaId, situacao: 'rodando', iniciadaEm: { lt: limite } },
          data: { situacao: 'falhou', erro: 'Interrompido: o servidor reiniciou durante o cálculo.', concluidaEm: new Date() },
        });
        return tx.sugestaoCompraExecucao.create({
          data: { empresaId, usuarioId: user.id, parametros: body },
          select: { id: true },
        });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Já existe um cálculo em andamento nesta empresa. Aguarde ele terminar.');
      }
      throw err;
    }
    // Sem `await`: é isto que tira o cálculo da requisição.
    void this.executarLote(execucao.id, empresaId, user, body);
    return (await this.ultimaExecucao(empresaId))!;
  }

  private async executarLote(
    execucaoId: string,
    empresaId: string,
    user: AuthenticatedUser,
    body: SugestaoCompraGerarLoteBody,
  ) {
    let titulo: string;
    let descricao: string;
    try {
      const { clientesProcessados, clientesComSugestao, sugestoesGravadas } = await this.gerarLote(empresaId, user, body);
      const resultado = { clientesProcessados, clientesComSugestao, sugestoesGravadas };
      await this.prisma.withTenant(empresaId, (tx) =>
        tx.sugestaoCompraExecucao.update({
          where: { id: execucaoId },
          data: { situacao: 'concluida', resultado, concluidaEm: new Date() },
        }),
      );
      titulo = 'Sugestão de compra calculada';
      descricao = `${resultado.clientesComSugestao} de ${resultado.clientesProcessados} cliente(s) ganharam sugestão.`;
    } catch (err) {
      this.logger.error(`Cálculo em lote da sugestão de compra falhou (execução ${execucaoId})`, err as Error);
      const erro = err instanceof Error ? err.message : String(err);
      await this.prisma
        .withTenant(empresaId, (tx) =>
          tx.sugestaoCompraExecucao.update({
            where: { id: execucaoId },
            data: { situacao: 'falhou', erro: erro.slice(0, 1000), concluidaEm: new Date() },
          }),
        )
        .catch((e) => this.logger.error(`Não foi possível registrar a falha da execução ${execucaoId}`, e as Error));
      titulo = 'O cálculo da sugestão de compra falhou';
      descricao = 'Abra a Sugestão de Compra para ver o motivo e tentar de novo.';
    }
    // Aviso no sino de quem pediu; sem ele, a pessoa precisaria ficar na tela.
    await this.prisma
      .withTenant(empresaId, (tx) =>
        registrarNotificacao(tx, {
          empresaId,
          usuarioId: user.id,
          tipo: 'sugestao_compra_calculada',
          titulo,
          descricao,
          rota: '/gerencial/sugestao-compra',
          referenciaId: execucaoId,
        }),
      )
      .catch((e) => this.logger.error('Não foi possível notificar o fim do cálculo', e as Error));
  }

  /** A execução mais recente da empresa, para a tela acompanhar. */
  async ultimaExecucao(empresaId: string): Promise<SugestaoCompraExecucao | null> {
    const e = await this.prisma.withTenant(empresaId, (tx) =>
      tx.sugestaoCompraExecucao.findFirst({ where: { empresaId }, orderBy: { iniciadaEm: 'desc' } }),
    );
    if (!e) return null;
    const usuario = await this.prisma.usuario.findUnique({ where: { id: e.usuarioId }, select: { nome: true } });
    return {
      id: e.id,
      situacao: e.situacao,
      iniciadaEm: e.iniciadaEm.toISOString(),
      concluidaEm: e.concluidaEm?.toISOString() ?? null,
      usuarioNome: usuario?.nome ?? null,
      resultado: (e.resultado as SugestaoCompraExecucao['resultado']) ?? null,
      erro: e.erro,
    };
  }

  /**
   * Recalcula um único cliente — a ação "Calcular" do menu da linha.
   * Escopo, ativo e não-bloqueado são exigidos aqui do mesmo jeito que no
   * lote; a diferença é que aqui vira 404/400 em vez de "pular em silêncio",
   * porque foi um pedido explícito sobre um cliente nomeado.
   */
  async gerarParaCliente(
    empresaId: string,
    user: AuthenticatedUser,
    clienteId: string,
    meses?: number,
  ): Promise<SugestaoCompraGerarResultado> {
    return this.prisma.withTenant(
      empresaId,
      async (tx) => {
        const escopo = await resolverEscopoVendedores(tx, empresaId, user);
        return this.gerarUm(tx, empresaId, clienteId, escopo, meses);
      },
      { timeout: 30_000 },
    );
  }

  /**
   * O mesmo cálculo de `gerarParaCliente`, sem usuário: para o cliente novo
   * que chegou do ERP (ver `ClientesNovosErpService`). Não há escopo de
   * carteira a aplicar — ninguém pediu; é o sistema preparando o cadastro.
   */
  async gerarParaClienteSistema(
    empresaId: string,
    clienteId: string,
  ): Promise<SugestaoCompraGerarResultado> {
    return this.prisma.withTenant(
      empresaId,
      (tx) => this.gerarUm(tx, empresaId, clienteId, null),
      { timeout: 30_000 },
    );
  }

  private async gerarUm(
    tx: TenantTx,
    empresaId: string,
    clienteId: string,
    escopo: string[] | null,
    meses?: number,
  ): Promise<SugestaoCompraGerarResultado> {
    const loteId = randomUUID();
    const cliente = await tx.cliente.findFirst({
      where: {
        id: clienteId,
        empresaId,
        deletedAt: null,
        ...(escopo ? { vendedorId: { in: escopo } } : {}),
      },
      select: {
        id: true,
        ativo: true,
        dataBloqueio: true,
        dataReativacao: true,
        cnpjCpf: true,
      },
    });
    if (!cliente) throw new NotFoundException('Cliente não encontrado');
    if (!cliente.ativo) {
      throw new BadRequestException(
        'Cliente inativo — não é possível gerar sugestão de compra',
      );
    }
    const bloqueado =
      cliente.dataBloqueio != null &&
      (cliente.dataReativacao == null ||
        cliente.dataReativacao < cliente.dataBloqueio);
    if (bloqueado) {
      throw new BadRequestException(
        'Cliente bloqueado — não é possível gerar sugestão de compra',
      );
    }

    // CPF ou sem CNAE: não há ramo para comparar. A sugestão que tiver
    // ficado de um cálculo antigo sai, e o motivo volta para a tela.
    const inelegivel = await this.motivoInelegivel(
      tx,
      empresaId,
      clienteId,
      cliente.cnpjCpf,
    );
    if (inelegivel) {
      await tx.sugestaoCompraGerada.deleteMany({
        where: { empresaId, clienteId, origem: 'local' },
      });
      return {
        loteId,
        clientesProcessados: 1,
        clientesComSugestao: 0,
        sugestoesGravadas: 0,
        aviso: inelegivel,
      };
    }

    const queryPadrao = {
      ...sugestaoCompraQuerySchema.parse({}),
      ...(meses ? { meses } : {}),
    };
    const mesesResolvido = await this.parametros.obterNumero(
      empresaId,
      'SUGESTAO_COMPRA_MESES',
      queryPadrao.meses,
      tx,
    );
    const desde = new Date();
    desde.setMonth(desde.getMonth() - mesesResolvido);

    const linhas = await this.gerarLinhasParaCliente(
      tx,
      empresaId,
      clienteId,
      desde,
      queryPadrao,
      loteId,
    );

    await tx.sugestaoCompraGerada.deleteMany({
      where: { empresaId, clienteId, origem: 'local' },
    });
    if (linhas.length > 0) {
      await tx.sugestaoCompraGerada.createMany({ data: linhas });
    }

    return {
      loteId,
      clientesProcessados: 1,
      clientesComSugestao: linhas.length > 0 ? 1 : 0,
      sugestoesGravadas: linhas.length,
    };
  }

  /** Produtos distintos que o cliente comprou no período. */
  private async cestaDoCliente(
    tx: TenantTx,
    empresaId: string,
    clienteId: string,
    desde: Date,
  ): Promise<string[]> {
    const linhas = await tx.$queryRaw<{ produtoId: string }[]>(Prisma.sql`
      SELECT DISTINCT i."produtoId"
      FROM "notas_saida_itens" i
      JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
      WHERE i."empresaId" = ${empresaId}
        AND i."clienteId" = ${clienteId}
        AND i."produtoId" IS NOT NULL
        AND i."deletedAt" IS NULL
        AND i."ativo" = true
        AND i."dtEmissao" >= ${desde}
        AND ${NOTA_DE_VENDA}
    `);
    return linhas.map((l) => l.produtoId);
  }

  /**
   * Top-K clientes mais parecidos. O teto de K não é enfeite: sem ele a
   * agregação de produtos varreria a carteira inteira para cada consulta.
   */
  private async buscarSemelhantes(
    tx: TenantTx,
    p: {
      empresaId: string;
      clienteId: string;
      escopo: string[] | null;
      desde: Date;
      cestaAlvo: string[];
      municipio: string | null;
      uf: string | null;
      query: SugestaoCompraQuery;
      hierarquico: boolean;
      /** Só estes clientes entram na comparação (os do mesmo ramo). */
      restringirA: string[];
    },
  ): Promise<ClienteSemelhante[]> {
    // Restrito aos clientes do mesmo ramo (`restringirA`, decisão de
    // 07/10/2026) — dentro do ramo, a base inteira.
    //
    // O universo de comparação é a **base inteira**, de propósito: a semelhança
    // por ramo fica muito melhor com 800 clientes do que com os 60 de uma
    // carteira, e o resultado entregue são produtos, não clientes.
    //
    // O escopo não sumiu — mudou de papel. Deixou de filtrar *quem entra no
    // cálculo* e passou a decidir *quem pode ser nomeado na saída*: cliente de
    // outra carteira contribui para o padrão, mas volta sem identificação.
    const naCarteira =
      p.escopo === null
        ? Prisma.sql`true`
        : p.escopo.length > 0
          ? Prisma.sql`c."vendedorId" IN (${Prisma.join(p.escopo)})`
          : Prisma.sql`false`;

    const linhas = await tx.$queryRaw<LinhaSemelhante[]>(Prisma.sql`
      WITH cestas AS (
        SELECT i."clienteId", i."produtoId"
        FROM "notas_saida_itens" i
        JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
        JOIN "clientes" c ON c."id" = i."clienteId"
             AND c."deletedAt" IS NULL AND c."ativo" = true
        WHERE i."empresaId" = ${p.empresaId}
          AND i."clienteId" <> ${p.clienteId}
          AND i."clienteId" IN (${Prisma.join(p.restringirA)})
          AND i."produtoId" IS NOT NULL
          AND i."deletedAt" IS NULL
          AND i."ativo" = true
          AND i."dtEmissao" >= ${p.desde}
          AND ${NOTA_DE_VENDA}
        GROUP BY i."clienteId", i."produtoId"
      ),
      medidas AS (
        SELECT
          ct."clienteId",
          COUNT(*)::int AS "tamanhoCesta",
          COUNT(*) FILTER (
            WHERE ct."produtoId" = ANY(${p.cestaAlvo}::text[])
          )::int AS "produtosEmComum"
        FROM cestas ct
        GROUP BY ct."clienteId"
      ),
      cnae_alvo AS (
        SELECT cc."cnaeId", cc."principal",
               c."subclasse", c."classe", c."grupo", c."divisao"
        FROM "cliente_cnaes" cc
        JOIN "cnaes" c ON c."id" = cc."cnaeId"
        WHERE cc."empresaId" = ${p.empresaId} AND cc."clienteId" = ${p.clienteId}
          AND cc."deletedAt" IS NULL
      ),
      -- Parentesco entre cada CNAE do candidato e cada CNAE do alvo. O JOIN
      -- deixou de ser por id: agora casa em qualquer nível da hierarquia, e o
      -- nível mais próximo é escolhido depois com MAX() sobre a escala.
      cnae_pares AS (
        SELECT
          cc."clienteId",
          cc."cnaeId",
          -- Exige a subclasse idêntica: "mesmo CNAE principal" significa o
          -- mesmo ramo, não um ramo vizinho. Sem comparar os ids, o bônus de
          -- 0,35 passaria a valer para parentesco de classe e inflaria o score
          -- de quem a regra exata já pontuava.
          (cc."principal" AND ca."principal" AND c."id" = ca."cnaeId") AS "principalCasado",
          (c."id" = ca."cnaeId") AS "mesmoCnae",
          CASE
            WHEN c."subclasse" IS NOT DISTINCT FROM ca."subclasse" THEN 4
            WHEN ${p.hierarquico}::boolean IS NOT TRUE THEN 0
            WHEN c."classe"  IS NOT DISTINCT FROM ca."classe"  THEN 3
            WHEN c."grupo"   IS NOT DISTINCT FROM ca."grupo"   THEN 2
            WHEN c."divisao" IS NOT DISTINCT FROM ca."divisao" THEN 1
            ELSE 0
          END AS "nivel"
        FROM "cliente_cnaes" cc
        JOIN "cnaes" c ON c."id" = cc."cnaeId"
        JOIN cnae_alvo ca ON (
          c."subclasse" IS NOT DISTINCT FROM ca."subclasse"
          OR (${p.hierarquico}::boolean AND (
                c."classe"  IS NOT DISTINCT FROM ca."classe"
             OR c."grupo"   IS NOT DISTINCT FROM ca."grupo"
             OR c."divisao" IS NOT DISTINCT FROM ca."divisao"))
        )
        WHERE cc."empresaId" = ${p.empresaId} AND cc."deletedAt" IS NULL
      ),
      cnae_medidas AS (
        SELECT
          "clienteId",
          -- Continua contando só a subclasse idêntica: é o número que a tela
          -- já mostra como "CNAEs em comum", e mudar seu significado
          -- confundiria quem usa a consulta hoje.
          COUNT(DISTINCT CASE WHEN "mesmoCnae" THEN "cnaeId" END)::int AS "cnaesEmComum",
          MAX("nivel")::int AS "nivelMaximo",
          BOOL_OR("principalCasado") AS "mesmoCnaePrincipal"
        FROM cnae_pares
        WHERE "nivel" > 0
        GROUP BY "clienteId"
      )
      SELECT
        m."clienteId",
        c."razaoSocial",
        c."codigoErp",
        c."municipio",
        c."uf",
        m."produtosEmComum",
        m."tamanhoCesta",
        COALESCE(cm."cnaesEmComum", 0) AS "cnaesEmComum",
        COALESCE(cm."nivelMaximo", 0) AS "nivelMaximo",
        COALESCE(cm."mesmoCnaePrincipal", false) AS "mesmoCnaePrincipal",
        ${naCarteira} AS "naCarteira",
        (c."uf" IS NOT DISTINCT FROM ${p.uf}
         AND c."municipio" IS NOT DISTINCT FROM ${p.municipio}) AS "mesmaRegiao"
      FROM medidas m
      JOIN "clientes" c ON c."id" = m."clienteId"
      LEFT JOIN cnae_medidas cm ON cm."clienteId" = m."clienteId"
      -- Descarta quem não tem nenhuma afinidade: sem produto em comum e sem
      -- CNAE em comum não é "pouco parecido", é outro negócio.
      WHERE m."produtosEmComum" > 0 OR COALESCE(cm."nivelMaximo", 0) > 0
    `);

    const tamanhoAlvo = p.cestaAlvo.length;
    const usaCesta = p.query.baseSemelhanca !== 'cnae';
    const usaCnae = p.query.baseSemelhanca !== 'cesta';

    return linhas
      .map((l) => {
        // Jaccard: interseção sobre união. Penaliza naturalmente o cliente
        // gigante que compra de tudo e por isso "parece" com todo mundo.
        const uniao = tamanhoAlvo + l.tamanhoCesta - l.produtosEmComum;
        const indiceCesta = uniao > 0 ? l.produtosEmComum / uniao : 0;

        // CNAE: satura em 3 compartilhados — do quarto em diante não diz mais
        // nada sobre o ramo.
        const afinidadeCnae = Math.min(l.cnaesEmComum, 3) / 3;
        const bonusPrincipal = l.mesmoCnaePrincipal ? 0.35 : 0;

        const nivel = NIVEL_CNAE[l.nivelMaximo] ?? null;

        // Quem divide a subclasse mantém **exatamente** a fórmula anterior: a
        // regra hierárquica não pode remexer no score de quem a regra antiga
        // já reconhecia, senão a comparação entre as duas não diz nada.
        //
        // O ramo vizinho entra como sinal fraco, tabelado por `TETO_VIZINHO`
        // para ficar sempre **abaixo do piso do exato** (0,217 = um único CNAE
        // idêntico, sem ser o principal). Assim um vizinho de classe nunca
        // ultrapassa quem de fato divide a subclasse — ele só deixa de valer
        // zero, que é o ponto da mudança.
        const scoreCnae =
          nivel === 'subclasse'
            ? Math.min(afinidadeCnae * 0.65 + bonusPrincipal, 1)
            : nivel
              ? PESO_NIVEL_CNAE[nivel] * TETO_VIZINHO
              : 0;

        const score =
          (usaCesta ? indiceCesta * 0.6 : 0) +
          (usaCnae ? scoreCnae * 0.4 : 0) +
          // Região só desempata; não deve promover um cliente de outro ramo.
          (l.mesmaRegiao ? 0.05 : 0);

        return {
          clienteId: l.clienteId,
          razaoSocial: l.razaoSocial,
          codigoErp: l.codigoErp,
          municipio: l.municipio,
          uf: l.uf,
          naCarteira: l.naCarteira,
          score: Math.round(score * 100) / 100,
          indiceCesta: Math.round(indiceCesta * 100) / 100,
          cnaesEmComum: l.cnaesEmComum,
          nivelCnae: nivel,
          mesmoCnaePrincipal: l.mesmoCnaePrincipal,
          mesmaRegiao: l.mesmaRegiao,
          produtosEmComum: l.produtosEmComum,
        };
      })
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, p.query.semelhantes);
  }

  /** Produtos comprados pelos semelhantes e ausentes da cesta do alvo. */
  private async produtosDosSemelhantes(
    tx: TenantTx,
    p: {
      empresaId: string;
      desde: Date;
      semelhantes: string[];
      /** Subconjunto que pode ser nomeado na evidência. */
      daCarteira: string[];
      cestaAlvo: string[];
      limite: number;
    },
  ): Promise<LinhaProduto[]> {
    return tx.$queryRaw<LinhaProduto[]>(Prisma.sql`
      SELECT
        pr."id"        AS "produtoId",
        pr."codigoErp" AS "codigoErp",
        pr."descricao" AS "descricao",
        COUNT(DISTINCT i."clienteId")::int AS "clientes",
        SUM(i."vlrTotal")::float8          AS "valorTotal",
        MAX(i."dtEmissao")                 AS "ultimaCompra",
        -- Nomeia apenas clientes da carteira do usuário: são os únicos que ele
        -- já poderia ver, e os únicos que servem de argumento de venda ("o
        -- Fulano aqui do lado compra"). Os de fora entram na contagem abaixo.
        (ARRAY_AGG(DISTINCT c."razaoSocial") FILTER (WHERE c."id" = ANY(${p.daCarteira}::text[])))[1:3] AS "evidencia",
        COUNT(DISTINCT i."clienteId") FILTER (
          WHERE NOT (c."id" = ANY(${p.daCarteira}::text[]))
        )::int AS "outrosClientes"
      FROM "notas_saida_itens" i
      JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
      JOIN "produtos" pr ON pr."id" = i."produtoId"
           AND ${PRODUTO_VENDAVEL}
      JOIN "clientes" c ON c."id" = i."clienteId"
      WHERE i."empresaId" = ${p.empresaId}
        AND i."clienteId" IN (${Prisma.join(p.semelhantes)})
        AND i."produtoId" IS NOT NULL
        AND NOT (i."produtoId" = ANY(${p.cestaAlvo}::text[]))
        AND i."deletedAt" IS NULL
        AND i."ativo" = true
        AND i."dtEmissao" >= ${p.desde}
        AND ${NOTA_DE_VENDA}
      GROUP BY pr."id", pr."codigoErp", pr."descricao"
      -- Produto que só um semelhante compra é idiossincrasia dele, não padrão
      -- do grupo.
      HAVING COUNT(DISTINCT i."clienteId") > 1
      ORDER BY "clientes" DESC, "valorTotal" DESC
      LIMIT ${p.limite}
    `);
  }

  /**
   * Preço vigente na tabela do cliente-alvo. Sugerir sem preço obriga o
   * vendedor a abrir outra tela para saber por quanto vender.
   */
  private async precosNaTabelaDoCliente(
    tx: TenantTx,
    empresaId: string,
    tabelaPrecoId: string | null,
    produtoIds: string[],
  ): Promise<Map<string, number>> {
    const mapa = new Map<string, number>();
    if (!tabelaPrecoId || produtoIds.length === 0) return mapa;

    const itens = await tx.tabelaPrecoItem.findMany({
      where: {
        empresaId,
        tabelaPrecoId,
        produtoId: { in: produtoIds },
        deletedAt: null,
      },
      select: { produtoId: true, preco: true },
    });
    for (const item of itens) {
      if (item.produtoId) mapa.set(item.produtoId, item.preco);
    }
    return mapa;
  }
}
