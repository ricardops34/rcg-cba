import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  OportunidadeCliente,
  OportunidadesCarteira,
  OportunidadesCarteiraQuery,
} from '@plataforma/contracts';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { TenantTx } from '../../common/prisma/prisma.service';
import { resolverEscopoAcompanhamento } from '../../common/escopo/escopo-vendedores';
import { AcompanhamentoService } from '../acompanhamento/acompanhamento.service';
import { ParametrosService } from '../parametros/parametros.service';
import { clienteTambemFornecedorSql } from '../clientes/cliente-fornecedor-sql';
import {
  cicloDeCompra,
  historicoDaCarteira,
  motivoDeFora,
  sinalDoCliente,
} from '../resumo-email/resumo-email-carteira';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

const DIA = 86_400_000;

/**
 * Oportunidades da carteira (pedido do usuário, 03/12/2026): a lista dos
 * clientes que o resumo por e-mail só conta — o nome fica aqui, atrás do
 * login e do recorte de carteira (LGPD).
 *
 * Mesmos critérios do resumo (`resumo-email-carteira.ts`), mesma janela de
 * "não atendido" (parâmetro RESUMO_COBERTURA_DIAS), para a tela e o e-mail
 * não se desmentirem. Recorte: a hierarquia de Vendedores — o vendedor vê a
 * carteira dele, a supervisão a equipe.
 */
@Injectable()
export class OportunidadesCarteiraService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acompanhamento: AcompanhamentoService,
    private readonly parametros: ParametrosService,
  ) {}

  async listar(
    empresaId: string,
    user: AuthenticatedUser,
    q: OportunidadesCarteiraQuery,
  ): Promise<OportunidadesCarteira> {
    const janelaDias = Math.min(
      365,
      Math.max(
        7,
        await this.parametros.obterNumero(
          empresaId,
          'RESUMO_COBERTURA_DIAS',
          30,
        ),
      ),
    );

    if (q.tipo === 'comodato') {
      const r = await this.acompanhamento.comodato(empresaId, user, null);
      const pedidos = q.vendedorIds ?? [];
      const detalhe = (r.detalhe ?? []).filter(
        (d) => !pedidos.length || pedidos.includes(String(d.vendedorId)),
      );
      const comComodato = r.linhas
        .filter(
          (l) => !pedidos.length || pedidos.includes(String(l.vendedorId)),
        )
        .reduce((s, l) => s + Number(l.comComodato ?? 0), 0);
      const hoje = Date.now();
      // Código, razão social e município do cadastro: o detalhe do comodato
      // só traz o nome — e a lista segue o padrão da Posição de Cliente
      // (Código + Razão Social, 04/12/2026).
      const ids = detalhe.map((d) => String(d.clienteId));
      const cadastro = new Map(
        (
          await this.prisma.withTenant(empresaId, (tx) =>
            tx.cliente.findMany({
              where: { empresaId, id: { in: ids } },
              select: {
                id: true,
                razaoSocial: true,
                codigoErp: true,
                municipio: true,
                uf: true,
              },
            }),
          )
        ).map((c) => [c.id, c]),
      );
      return {
        tipo: 'comodato',
        janelaDias: r.periodoDias,
        criterio: r.nota ?? '',
        carteira: comComodato,
        fora: [
          {
            motivo: `compraram nos últimos ${r.periodoDias} dias`,
            clientes: comComodato - detalhe.length,
          },
        ].filter((f) => f.clientes > 0),
        clientes: detalhe.map((d) => ({
          clienteId: String(d.clienteId),
          nome:
            cadastro.get(String(d.clienteId))?.razaoSocial ?? String(d.cliente),
          codigoErp: cadastro.get(String(d.clienteId))?.codigoErp ?? null,
          municipio: cadastro.get(String(d.clienteId))?.municipio ?? null,
          uf: cadastro.get(String(d.clienteId))?.uf ?? null,
          vendedorNome: d.vendedor ? String(d.vendedor) : null,
          ultimaCompra: d.ultimaCompra ? String(d.ultimaCompra) : null,
          diasSemComprar: d.ultimaCompra
            ? Math.floor(
                (hoje - new Date(String(d.ultimaCompra)).getTime()) / DIA,
              )
            : null,
          ciclo: null,
          compras: null,
          valor12m: null,
          valor: null,
          semCompra: !!d.semCompra,
          semAplicaveis: !!d.semAplicaveis,
        })),
      };
    }

    return this.prisma.withTenant(
      empresaId,
      async (tx) => {
        const escopo = await resolverEscopoAcompanhamento(tx, empresaId, user);
        const pedidos = q.vendedorIds ?? [];
        if (escopo !== null && pedidos.some((id) => !escopo.includes(id)))
          throw new ForbiddenException('Vendedor fora da sua carteira.');
        const vendedores = await tx.vendedor.findMany({
          where: {
            empresaId,
            deletedAt: null,
            ...(pedidos.length
              ? { id: { in: pedidos } }
              : escopo !== null
                ? { id: { in: escopo } }
                : {}),
          },
          select: { id: true, nome: true, nomeReduzido: true },
        });
        const nomeVendedor = new Map(
          vendedores.map((v) => [v.id, v.nomeReduzido || v.nome]),
        );
        const historico = await historicoDaCarteira(
          tx,
          empresaId,
          vendedores.map((v) => v.id),
          janelaDias,
        );
        const agora = new Date();
        const marcados = historico
          .map((h) => ({ h, s: sinalDoCliente(h, agora) }))
          .filter(({ s }) => (q.tipo === 'chance' ? s.oportunidade : s.risco));
        const clientes = await tx.cliente.findMany({
          where: { empresaId, id: { in: marcados.map((m) => m.h.clienteId) } },
          select: {
            id: true,
            razaoSocial: true,
            nomeFantasia: true,
            codigoErp: true,
            municipio: true,
            uf: true,
          },
        });
        const porId = new Map(clientes.map((c) => [c.id, c]));
        const linhas: OportunidadeCliente[] = marcados.map(({ h, s }) => {
          const c = porId.get(h.clienteId);
          const ciclo = cicloDeCompra(h);
          return {
            clienteId: h.clienteId,
            // Razão social, como na Posição de Cliente (04/12/2026).
            nome: c?.razaoSocial || c?.nomeFantasia || 'Cliente',
            codigoErp: c?.codigoErp ?? null,
            municipio: c?.municipio ?? null,
            uf: c?.uf ?? null,
            vendedorNome: nomeVendedor.get(h.vendedorId) ?? null,
            ultimaCompra: h.ultima.toISOString().slice(0, 10),
            diasSemComprar: Math.floor(
              (agora.getTime() - h.ultima.getTime()) / DIA,
            ),
            ciclo: ciclo === null ? null : Math.round(ciclo),
            compras: h.compras,
            valor12m: Math.round(h.valor * 100) / 100,
            valor:
              Math.round(
                (q.tipo === 'chance' ? s.potencial : s.valorMensal) * 100,
              ) / 100,
          };
        });
        const { carteira, fora } = await this.quemFicouFora(
          tx,
          empresaId,
          vendedores.map((v) => v.id),
          historico.map((h) =>
            motivoDeFora(
              q.tipo === 'chance' ? 'chance' : 'risco',
              h,
              janelaDias,
              agora,
            ),
          ),
        );
        linhas.sort((a, b) => (b.valor ?? 0) - (a.valor ?? 0));
        return {
          tipo: q.tipo,
          janelaDias,
          clientes: linhas,
          carteira,
          fora,
          criterio:
            q.tipo === 'chance'
              ? `Compram com regularidade (3 ou mais compras em 12 meses, intervalo de até 120 dias), já passaram do intervalo habitual entre compras e não foram atendidos nos últimos ${janelaDias} dias (visita, atendimento, atividade concluída ou mensagem no WhatsApp). Cliente que também é fornecedor não entra. Valor = o valor médio de uma compra.`
              : 'Compravam em 4 ou mais meses dos últimos 12 e estão sem comprar há mais que o dobro do intervalo habitual (no mínimo 45 dias): quem compra a cada 10 dias entra com 45 sem comprar; quem compra a cada 40, com 80. Cliente que também é fornecedor não entra. Valor = quanto compravam por mês, em média.',
        };
      },
      { timeout: 60_000 },
    );
  }

  /**
   * A carteira inteira e por que os outros clientes não estão na lista: sem
   * isso, uma carteira pequena vem vazia e parece defeito (13/12/2026).
   */
  private async quemFicouFora(
    tx: TenantTx,
    empresaId: string,
    vendedorIds: string[],
    motivos: (string | null)[],
  ) {
    if (!vendedorIds.length) return { carteira: 0, fora: [] };
    const [c] = await tx.$queryRaw<
      { carteira: number; fornecedores: number }[]
    >`
      SELECT COUNT(*)::int AS carteira,
             COUNT(*) FILTER (WHERE ${clienteTambemFornecedorSql(empresaId)})::int AS fornecedores
        FROM "clientes" c
       WHERE c."empresaId" = ${empresaId} AND c."deletedAt" IS NULL AND c."ativo" = true
         AND c."vendedorId" IN (${Prisma.join(vendedorIds)})
    `;
    const porMotivo = new Map<string, number>();
    for (const m of motivos)
      if (m) porMotivo.set(m, (porMotivo.get(m) ?? 0) + 1);
    porMotivo.set(
      'não compraram nos últimos 12 meses',
      c.carteira - c.fornecedores - motivos.length,
    );
    porMotivo.set('também são fornecedores', c.fornecedores);
    return {
      carteira: c.carteira,
      fora: [...porMotivo]
        .map(([motivo, clientes]) => ({ motivo, clientes }))
        .filter((f) => f.clientes > 0)
        .sort((a, b) => b.clientes - a.clientes),
    };
  }
}
