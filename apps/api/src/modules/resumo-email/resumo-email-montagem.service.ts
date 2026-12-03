import { Injectable, Logger } from '@nestjs/common';
import type {
  AcompanhamentoResposta,
  ResumoItem,
  ResumoPeriodicidade,
} from '@plataforma/contracts';
import { PrismaService } from '../../common/prisma/prisma.service';
import { resolverEscopoDoUsuario } from '../../common/escopo/escopo-vendedores';
import { AcompanhamentoService } from '../acompanhamento/acompanhamento.service';
import { ObjetivosService } from '../objetivos/objetivos.service';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  diaLocal,
  offsetLocal,
  type Destinatario,
} from './resumo-email-config.service';

const DIA = 86_400_000;
const TITULO_ITEM: Record<ResumoItem, string> = {
  metas: 'Metas',
  cobertura: 'Cobertura de carteira',
  leads: 'Leads',
  orcamentos: 'Orçamentos',
  atendimento: 'Atendimento por WhatsApp',
  agenda: 'Agenda',
};

/**
 * Uma segunda tentativa antes de desistir do item: os cálculos usam
 * transações com tempo-limite, e o envio roda junto com outras varreduras.
 */
async function comRepeticao<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch {
    await new Promise((r) => setTimeout(r, 2_000));
    return fn();
  }
}

/** Mais que isto numa tabela de equipe vira "e mais N" — e-mail não é relatório. */
const MAX_LINHAS = 60;

const esc = (v: string | number | null | undefined) =>
  (v === null || v === undefined ? '' : String(v))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const moeda = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (v: unknown) =>
  v === null || v === undefined ? '—' : Number(v).toLocaleString('pt-BR');
const pctTxt = (v: unknown) =>
  v === null || v === undefined ? '—' : `${num(v)}%`;

/** Início (00:00 local) de "AAAA-MM-DD". */
const inicioDia = (ymd: string) =>
  new Date(`${ymd}T00:00:00${offsetLocal(new Date(`${ymd}T12:00:00Z`))}`);

export interface PeriodoResumo {
  /** Texto para o assunto e o título ("02/12/2026", "26/11 a 02/12", "novembro de 2026"). */
  rotulo: string;
  de: Date;
  ate: Date;
  /** Dias da janela, para os indicadores do acompanhamento. */
  dias: number;
  /** Mês das metas e quanto dele já passou (1 = fechado). */
  metaMes: number;
  metaAno: number;
  fracaoMes: number;
}

/**
 * O que cada envio cobre: diária = ontem; semanal = os 7 dias anteriores;
 * mensal = o mês anterior fechado. Metas: o mês de ontem (no mensal, o mês
 * anterior, fechado).
 */
export function periodoDoResumo(
  p: ResumoPeriodicidade,
  agora: Date,
): PeriodoResumo {
  const hoje = diaLocal(agora);
  const ontem = diaLocal(new Date(inicioDia(hoje).getTime() - DIA / 2));
  const br = (ymd: string, ano = true) =>
    `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}${ano ? `/${ymd.slice(0, 4)}` : ''}`;
  if (p === 'mensal') {
    const [a, m] = hoje.slice(0, 7).split('-').map(Number);
    const anoAnt = m === 1 ? a - 1 : a;
    const mesAnt = m === 1 ? 12 : m - 1;
    const ini = `${anoAnt}-${String(mesAnt).padStart(2, '0')}-01`;
    const de = inicioDia(ini);
    const ate = inicioDia(`${hoje.slice(0, 7)}-01`);
    return {
      rotulo: new Date(`${ini}T12:00:00Z`).toLocaleDateString('pt-BR', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }),
      de,
      ate,
      dias: Math.round((ate.getTime() - de.getTime()) / DIA),
      metaMes: mesAnt,
      metaAno: anoAnt,
      fracaoMes: 1,
    };
  }
  const ate = inicioDia(hoje);
  const dias = p === 'diaria' ? 1 : 7;
  const de = new Date(ate.getTime() - dias * DIA);
  const [a, m, d] = ontem.split('-').map(Number);
  const diasNoMes = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return {
    rotulo:
      p === 'diaria' ? br(ontem) : `${br(diaLocal(de), false)} a ${br(ontem)}`,
    de,
    ate,
    dias,
    metaMes: m,
    metaAno: a,
    fracaoMes: d / diasNoMes,
  };
}

// ---------------------------------------------------------------- HTML

const COR = {
  texto: '#1f2937',
  suave: '#6b7280',
  borda: '#e5e7eb',
  fundo: '#f9fafb',
  alerta: '#b91c1c',
};

function secao(titulo: string, corpo: string, nota?: string) {
  return `
  <h2 style="font-size:16px;margin:24px 0 8px;color:${COR.texto}">${esc(titulo)}</h2>
  ${corpo}
  ${nota ? `<p style="font-size:12px;color:${COR.suave};margin:6px 0 0">${esc(nota)}</p>` : ''}`;
}

/** Pares "rótulo: valor" (resumo individual). */
function pares(itens: [string, string, boolean?][]) {
  return `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">${itens
    .map(
      ([r, v, alerta]) =>
        `<tr><td style="padding:4px 16px 4px 0;color:${COR.suave}">${esc(r)}</td><td style="padding:4px 0;font-weight:600;color:${alerta ? COR.alerta : COR.texto}">${esc(v)}</td></tr>`,
    )
    .join('')}</table>`;
}

/** Tabela de equipe: uma linha por vendedor e a de total. */
function tabela(cabecalho: string[], linhas: string[][], total?: string[]) {
  const th = (c: string, i: number) =>
    `<th style="text-align:${i ? 'right' : 'left'};padding:6px 8px;border-bottom:1px solid ${COR.borda};font-size:12px;color:${COR.suave};font-weight:600">${esc(c)}</th>`;
  const td = (c: string, i: number, negrito = false) =>
    `<td style="text-align:${i ? 'right' : 'left'};padding:6px 8px;border-bottom:1px solid ${COR.borda};font-size:13px;${negrito ? 'font-weight:600;' : ''}white-space:nowrap">${esc(c)}</td>`;
  const corpo = linhas.slice(0, MAX_LINHAS);
  return `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%">
    <tr>${cabecalho.map(th).join('')}</tr>
    ${corpo.map((l) => `<tr>${l.map((c, i) => td(c, i)).join('')}</tr>`).join('')}
    ${linhas.length > MAX_LINHAS ? `<tr><td colspan="${cabecalho.length}" style="padding:6px 8px;font-size:12px;color:${COR.suave}">e mais ${linhas.length - MAX_LINHAS}</td></tr>` : ''}
    ${total ? `<tr style="background:${COR.fundo}">${total.map((c, i) => td(c, i, true)).join('')}</tr>` : ''}
  </table>`;
}

interface Vend {
  id: string;
  nome: string;
}

/**
 * Monta o resumo de uma pessoa: os mesmos números das telas (painel de metas,
 * acompanhamento da equipe, leads), no recorte dela — a carteira do vendedor,
 * a equipe do supervisor/gerente, a empresa para a diretoria.
 */
@Injectable()
export class ResumoEmailMontagemService {
  private readonly logger = new Logger(ResumoEmailMontagemService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly objetivos: ObjetivosService,
    private readonly acompanhamento: AcompanhamentoService,
  ) {}

  async montar(
    empresaId: string,
    dest: Destinatario,
    envio: { periodicidade: ResumoPeriodicidade; itens: ResumoItem[] },
    coberturaDias: number,
    agora = new Date(),
  ): Promise<{ assunto: string; html: string }> {
    const equipe = dest.publico !== 'vendedor';
    // Usuário "de mentira" só com o que o recorte usa: o id e, na diretoria,
    // a carteira inteira. Nada aqui vira sessão ou permissão.
    const user = {
      id: dest.usuarioId,
      nome: dest.nome,
      isAdmin: dest.publico === 'diretoria',
      permissoes: [],
    } as unknown as AuthenticatedUser;
    const periodo = periodoDoResumo(envio.periodicidade, agora);

    const { vendedores, empresaNome } = await this.prisma.withTenant(
      empresaId,
      async (tx) => {
        const escopo = await resolverEscopoDoUsuario(tx, empresaId, {
          usuarioId: dest.usuarioId,
          isAdmin: dest.publico === 'diretoria',
        });
        const vs = await tx.vendedor.findMany({
          where: {
            empresaId,
            deletedAt: null,
            ativo: true,
            desligado: false,
            // Vínculo vazio é a maioria: `NOT sistema` sozinho os descartaria (NULL).
            OR: [{ vinculo: null }, { vinculo: { not: 'sistema' } }],
            ...(escopo ? { id: { in: escopo } } : {}),
          },
          select: { id: true, nome: true, nomeReduzido: true },
          orderBy: { nome: 'asc' },
        });
        const empresa = await tx.empresa.findFirst({
          where: { id: empresaId },
          select: { nomeFantasia: true, razaoSocial: true },
        });
        return {
          vendedores: vs.map((v) => ({
            id: v.id,
            nome: v.nomeReduzido || v.nome,
          })),
          empresaNome: empresa?.nomeFantasia || empresa?.razaoSocial || '',
        };
      },
    );

    const partes: string[] = [];
    for (const item of envio.itens) {
      try {
        const html = await comRepeticao(() =>
          this.item(
            item,
            empresaId,
            user,
            equipe,
            vendedores,
            periodo,
            coberturaDias,
            agora,
          ),
        );
        if (html) partes.push(html);
      } catch (e) {
        // Um indicador que falha não derruba o resto do resumo. O detalhe
        // técnico vai para o log, não para o e-mail do vendedor.
        this.logger.warn(
          `Resumo de ${dest.nome}, item ${item}: ${(e as Error).message}`,
        );
        partes.push(
          secao(
            TITULO_ITEM[item],
            `<p style="font-size:13px;color:${COR.alerta}">Não foi possível calcular este item agora.</p>`,
          ),
        );
      }
    }

    const titulo = equipe
      ? dest.publico === 'diretoria'
        ? 'Resumo comercial da empresa'
        : 'Resumo comercial da equipe'
      : 'Seu resumo comercial';
    const assunto = `${titulo} — ${periodo.rotulo}`;
    const html = `<!doctype html><html><body style="margin:0;padding:0;background:#ffffff">
  <div style="max-width:760px;margin:0 auto;padding:24px;font-family:Arial,Helvetica,sans-serif;color:${COR.texto}">
    <p style="font-size:12px;color:${COR.suave};margin:0">${esc(empresaNome)}</p>
    <h1 style="font-size:20px;margin:4px 0 2px">${esc(titulo)}</h1>
    <p style="font-size:13px;color:${COR.suave};margin:0">${esc(dest.nome)} · ${esc(periodo.rotulo)}</p>
    ${partes.join('\n') || `<p style="font-size:14px">Nenhum item escolhido para este resumo.</p>`}
    <p style="font-size:11px;color:${COR.suave};margin-top:32px;border-top:1px solid ${COR.borda};padding-top:12px">
      Enviado automaticamente. Os números são os mesmos das telas de Metas, Acompanhamento da equipe e Leads.
      Periodicidade e itens: Administração &gt; Resumo por e-mail.
    </p>
  </div></body></html>`;
    return { assunto, html };
  }

  private async item(
    item: ResumoItem,
    empresaId: string,
    user: AuthenticatedUser,
    equipe: boolean,
    vendedores: Vend[],
    periodo: PeriodoResumo,
    coberturaDias: number,
    agora: Date,
  ): Promise<string | null> {
    if (!vendedores.length) return null;
    switch (item) {
      case 'metas':
        return this.metas(empresaId, user, equipe, vendedores, periodo);
      case 'cobertura':
        return this.cobertura(
          await this.acompanhamento.carteira(empresaId, user, coberturaDias),
          equipe,
          coberturaDias,
        );
      case 'orcamentos':
        return this.orcamentos(
          await this.acompanhamento.orcamentos(empresaId, user, periodo.dias),
          equipe,
          periodo,
        );
      case 'atendimento':
        return this.atendimento(
          await this.acompanhamento.atendimento(empresaId, user, periodo.dias),
          equipe,
          periodo,
        );
      case 'leads':
        return this.leads(empresaId, equipe, vendedores, periodo, agora);
      case 'agenda':
        return this.agenda(empresaId, equipe, vendedores, agora);
    }
  }

  private async metas(
    empresaId: string,
    user: AuthenticatedUser,
    equipe: boolean,
    vendedores: Vend[],
    periodo: PeriodoResumo,
  ) {
    const q = { mes: periodo.metaMes, ano: periodo.metaAno };
    const ritmo = Math.round(periodo.fracaoMes * 1000) / 10;
    const nota =
      periodo.fracaoMes < 1
        ? `Mês ${String(q.mes).padStart(2, '0')}/${q.ano} até ontem: ${ritmo}% do mês já passou — quem está abaixo disso está atrás do ritmo.`
        : `Mês ${String(q.mes).padStart(2, '0')}/${q.ano} fechado.`;
    if (!equipe) {
      const d = await this.objetivos.dashboard(empresaId, user, q);
      return secao(
        'Metas',
        pares([
          ['Meta do mês', moeda(d.objetivoValor)],
          ['Realizado', moeda(d.realizadoValor)],
          [
            'Atingido',
            pctTxt(d.percRealizado),
            d.objetivoValor > 0 && d.percRealizado < ritmo,
          ],
          [
            'Clientes positivados',
            `${num(d.clientesPositivados)} de ${num(d.objetivoClientes)} (meta)`,
          ],
          [
            'Positivação da carteira',
            `${pctTxt(d.percBase)} de ${num(d.baseTotal)} clientes`,
          ],
        ]),
        nota,
      );
    }
    const linhas: string[][] = [];
    for (const v of vendedores) {
      const d = await this.objetivos.dashboard(empresaId, user, {
        ...q,
        vendedorId: v.id,
      });
      if (!d.objetivoValor && !d.realizadoValor) continue;
      linhas.push([
        v.nome,
        moeda(d.objetivoValor),
        moeda(d.realizadoValor),
        pctTxt(d.percRealizado),
        `${num(d.clientesPositivados)}/${num(d.objetivoClientes)}`,
      ]);
    }
    const t = await this.objetivos.dashboard(empresaId, user, q);
    return secao(
      'Metas',
      tabela(
        ['Vendedor', 'Meta', 'Realizado', 'Atingido', 'Positivados/meta'],
        linhas,
        [
          'Equipe',
          moeda(t.objetivoValor),
          moeda(t.realizadoValor),
          pctTxt(t.percRealizado),
          `${num(t.clientesPositivados)}/${num(t.objetivoClientes)}`,
        ],
      ),
      nota,
    );
  }

  private cobertura(r: AcompanhamentoResposta, equipe: boolean, dias: number) {
    const nota = `Coberto = comprou ou foi contatado (visita, atendimento, atividade concluída ou mensagem no WhatsApp) nos últimos ${dias} dias. Só clientes ativos.`;
    if (!equipe) {
      const l = r.linhas[0] ?? {};
      return secao(
        'Cobertura de carteira',
        pares([
          ['Clientes ativos', num(l.clientes)],
          ['Cobertos', `${num(l.cobertos)} (${pctTxt(l.pctCobertura)})`],
          ['Compraram', num(l.comprou)],
          [
            'Sem compra nem contato',
            num(l.semMovimento),
            Number(l.semMovimento) > 0,
          ],
        ]),
        nota,
      );
    }
    return secao(
      'Cobertura de carteira',
      tabela(
        ['Vendedor', 'Clientes', 'Cobertos', '%', 'Compraram', 'Sem movimento'],
        r.linhas.map((l) => [
          l.vendedor,
          num(l.clientes),
          num(l.cobertos),
          pctTxt(l.pctCobertura),
          num(l.comprou),
          num(l.semMovimento),
        ]),
        [
          'Equipe',
          num(r.total.clientes),
          num(r.total.cobertos),
          pctTxt(r.total.pctCobertura),
          num(r.total.comprou),
          num(r.total.semMovimento),
        ],
      ),
      nota,
    );
  }

  private orcamentos(
    r: AcompanhamentoResposta,
    equipe: boolean,
    periodo: PeriodoResumo,
  ) {
    const nota = `Orçamentos criados nos últimos ${periodo.dias} dia${periodo.dias > 1 ? 's' : ''}.`;
    const m = (v: unknown) => moeda(Number(v ?? 0));
    if (!equipe) {
      const l = r.linhas[0] ?? {};
      return secao(
        'Orçamentos',
        pares([
          ['Feitos', num(l.total)],
          ['Aprovados', `${num(l.aprovado)} (${m(l.valorAprovado)})`],
          ['Em aberto', `${num(l.abertos)} (${m(l.valorAberto)})`],
          ['Conversão', pctTxt(l.pctConversao)],
        ]),
        nota,
      );
    }
    return secao(
      'Orçamentos',
      tabela(
        [
          'Vendedor',
          'Feitos',
          'Aprovados',
          'Valor aprovado',
          'Em aberto',
          'Conversão',
        ],
        // Só quem fez orçamento: linha de zeros não diz nada ao gestor.
        r.linhas
          .filter((l) => Number(l.total) > 0)
          .map((l) => [
            l.vendedor,
            num(l.total),
            num(l.aprovado),
            m(l.valorAprovado),
            num(l.abertos),
            pctTxt(l.pctConversao),
          ]),
        [
          'Equipe',
          num(r.total.total),
          num(r.total.aprovado),
          m(r.total.valorAprovado),
          num(r.total.abertos),
          pctTxt(r.total.pctConversao),
        ],
      ),
      nota,
    );
  }

  private atendimento(
    r: AcompanhamentoResposta,
    equipe: boolean,
    periodo: PeriodoResumo,
  ) {
    const nota = `WhatsApp dos vendedores, últimos ${periodo.dias} dia${periodo.dias > 1 ? 's' : ''}. Tempo até a 1ª resposta de uma pessoa.`;
    const min = (v: unknown) =>
      v === null || v === undefined ? '—' : `${num(v)} min`;
    if (!equipe) {
      const l = r.linhas[0] ?? {};
      return secao(
        'Atendimento por WhatsApp',
        pares([
          ['Conversas', num(l.conversas)],
          ['Tempo médio até responder', min(l.mediaMin)],
          ['Respondidas em até 15 min', pctTxt(l.pctRapidas)],
          ['Sem resposta', num(l.semResposta), Number(l.semResposta) > 0],
        ]),
        nota,
      );
    }
    return secao(
      'Atendimento por WhatsApp',
      tabela(
        ['Vendedor', 'Conversas', 'Tempo médio', 'Até 15 min', 'Sem resposta'],
        r.linhas
          .filter((l) => Number(l.conversas) > 0)
          .map((l) => [
            l.vendedor,
            num(l.conversas),
            min(l.mediaMin),
            pctTxt(l.pctRapidas),
            num(l.semResposta),
          ]),
        [
          'Equipe',
          num(r.total.conversas),
          min(r.total.mediaMin),
          pctTxt(r.total.pctRapidas),
          num(r.total.semResposta),
        ],
      ),
      nota,
    );
  }

  private async leads(
    empresaId: string,
    equipe: boolean,
    vendedores: Vend[],
    periodo: PeriodoResumo,
    agora: Date,
  ) {
    const ids = vendedores.map((v) => v.id);
    const abertos = { in: ['novo' as const, 'em_atendimento' as const] };
    const noPeriodo = { gte: periodo.de, lt: periodo.ate };
    const dados = await this.prisma.withTenant(empresaId, async (tx) => {
      const [ab, atrasados, semPasso, conv, desc, receb, fila] =
        await Promise.all([
          tx.lead.groupBy({
            by: ['vendedorId'],
            where: { empresaId, vendedorId: { in: ids }, situacao: abertos },
            _count: { _all: true },
          }),
          tx.lead.groupBy({
            by: ['vendedorId'],
            where: {
              empresaId,
              vendedorId: { in: ids },
              situacao: abertos,
              proximoPassoEm: { lt: agora },
            },
            _count: { _all: true },
          }),
          tx.lead.groupBy({
            by: ['vendedorId'],
            where: {
              empresaId,
              vendedorId: { in: ids },
              situacao: abertos,
              proximoPassoEm: null,
            },
            _count: { _all: true },
          }),
          tx.lead.groupBy({
            by: ['vendedorId'],
            where: {
              empresaId,
              vendedorId: { in: ids },
              convertidoEm: noPeriodo,
            },
            _count: { _all: true },
          }),
          tx.leadEvento.groupBy({
            by: ['vendedorId'],
            where: {
              empresaId,
              vendedorId: { in: ids },
              tipo: 'descartado',
              createdAt: noPeriodo,
            },
            _count: { _all: true },
          }),
          tx.leadDistribuicao.groupBy({
            by: ['paraVendedorId'],
            where: {
              empresaId,
              paraVendedorId: { in: ids },
              createdAt: noPeriodo,
            },
            _count: { _all: true },
          }),
          equipe
            ? tx.lead.count({
                where: {
                  empresaId,
                  situacao: abertos,
                  vendedorId: null,
                  mescladoEmId: null,
                },
              })
            : Promise.resolve(0),
        ]);
      const mapa = (
        g: { _count: { _all: number } }[],
        chave: (x: never) => string | null,
      ) => new Map(g.map((x) => [chave(x as never), x._count._all]));
      return {
        ab: mapa(ab, (x: { vendedorId: string | null }) => x.vendedorId),
        atrasados: mapa(
          atrasados,
          (x: { vendedorId: string | null }) => x.vendedorId,
        ),
        semPasso: mapa(
          semPasso,
          (x: { vendedorId: string | null }) => x.vendedorId,
        ),
        conv: mapa(conv, (x: { vendedorId: string | null }) => x.vendedorId),
        desc: mapa(desc, (x: { vendedorId: string | null }) => x.vendedorId),
        receb: mapa(
          receb,
          (x: { paraVendedorId: string | null }) => x.paraVendedorId,
        ),
        fila,
      };
    });
    const de = (m: Map<string | null, number>, id: string) => m.get(id) ?? 0;
    const soma = (m: Map<string | null, number>) =>
      ids.reduce((s, id) => s + de(m, id), 0);
    const nota = `Recebidos, viraram cliente e descartados: no período. Abertos e próximos passos: hoje.`;
    if (!equipe) {
      const id = ids[0];
      return secao(
        'Leads',
        pares([
          ['Recebidos', num(de(dados.receb, id))],
          ['Abertos', num(de(dados.ab, id))],
          [
            'Com próximo passo atrasado',
            num(de(dados.atrasados, id)),
            de(dados.atrasados, id) > 0,
          ],
          ['Sem próximo passo', num(de(dados.semPasso, id))],
          ['Viraram cliente', num(de(dados.conv, id))],
          ['Descartados', num(de(dados.desc, id))],
        ]),
        nota,
      );
    }
    const linhas = vendedores
      .filter(
        (v) =>
          de(dados.ab, v.id) ||
          de(dados.receb, v.id) ||
          de(dados.conv, v.id) ||
          de(dados.desc, v.id),
      )
      .map((v) => [
        v.nome,
        num(de(dados.receb, v.id)),
        num(de(dados.ab, v.id)),
        num(de(dados.atrasados, v.id)),
        num(de(dados.semPasso, v.id)),
        num(de(dados.conv, v.id)),
        num(de(dados.desc, v.id)),
      ]);
    return secao(
      'Leads',
      (dados.fila
        ? `<p style="font-size:13px;margin:0 0 8px"><strong>${num(dados.fila)}</strong> lead(s) na fila sem vendedor.</p>`
        : '') +
        tabela(
          [
            'Vendedor',
            'Recebidos',
            'Abertos',
            'Passo atrasado',
            'Sem passo',
            'Viraram cliente',
            'Descartados',
          ],
          linhas,
          [
            'Equipe',
            num(soma(dados.receb)),
            num(soma(dados.ab)),
            num(soma(dados.atrasados)),
            num(soma(dados.semPasso)),
            num(soma(dados.conv)),
            num(soma(dados.desc)),
          ],
        ),
      nota,
    );
  }

  private async agenda(
    empresaId: string,
    equipe: boolean,
    vendedores: Vend[],
    agora: Date,
  ) {
    const ids = vendedores.map((v) => v.id);
    const base = {
      empresaId,
      vendedorId: { in: ids },
      deletedAt: null,
      ativo: true,
      concluida: false,
      automatica: false,
    };
    const [atrasadas, proximas] = await this.prisma.withTenant(
      empresaId,
      (tx) =>
        Promise.all([
          tx.atividade.groupBy({
            by: ['vendedorId'],
            where: { ...base, dataVencimento: { lt: agora } },
            _count: { _all: true },
          }),
          tx.atividade.groupBy({
            by: ['vendedorId'],
            where: {
              ...base,
              dataVencimento: {
                gte: agora,
                lt: new Date(agora.getTime() + 7 * DIA),
              },
            },
            _count: { _all: true },
          }),
        ]),
    );
    const at = new Map(atrasadas.map((x) => [x.vendedorId, x._count._all]));
    const pr = new Map(proximas.map((x) => [x.vendedorId, x._count._all]));
    if (!equipe) {
      const id = ids[0];
      return secao(
        'Agenda',
        pares([
          ['Atividades atrasadas', num(at.get(id) ?? 0), (at.get(id) ?? 0) > 0],
          ['Para os próximos 7 dias', num(pr.get(id) ?? 0)],
        ]),
      );
    }
    const linhas = vendedores
      .filter((v) => at.get(v.id) || pr.get(v.id))
      .map((v) => [v.nome, num(at.get(v.id) ?? 0), num(pr.get(v.id) ?? 0)]);
    const s = (m: Map<string, number>) =>
      [...m.values()].reduce((a, b) => a + b, 0);
    return secao(
      'Agenda',
      tabela(['Vendedor', 'Atrasadas', 'Próximos 7 dias'], linhas, [
        'Equipe',
        num(s(at)),
        num(s(pr)),
      ]),
    );
  }
}
