import { Injectable, Logger } from '@nestjs/common';
import {
  RESUMO_ITENS,
  type AcompanhamentoResposta,
  ResumoItem,
  ResumoPeriodicidade,
  ResumoPublico,
} from '@plataforma/contracts';
import { PrismaService } from '../../common/prisma/prisma.service';
import { resolverEscopoDoUsuario } from '../../common/escopo/escopo-vendedores';
import {
  buscarEmpresaDoEmail,
  carregarLogoEmail,
  layoutEmail,
} from '../../common/mail/email-layout';
import { urlDoSistema } from '../../common/mail/email-acesso';
import type { AnexoEmail } from '../../common/mail/mail.service';
import { AcompanhamentoService } from '../acompanhamento/acompanhamento.service';
import { ObjetivosService } from '../objetivos/objetivos.service';
import { ParametrosService } from '../parametros/parametros.service';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  diaLocal,
  offsetLocal,
  type Destinatario,
} from './resumo-email-config.service';
import {
  historicoDaCarteira,
  sinaisPorVendedor,
  vendasPorMes,
  type HistoricoCliente,
} from './resumo-email-carteira';
import {
  COR,
  COR_SECAO,
  barra,
  colunas,
  botao,
  chip,
  destaques,
  esc,
  lista,
  primeiroNome,
  secao,
  tabela,
  tomCobertura,
  tomMeta,
  tomPendencias,
  tomResposta,
  SELO_PENDENCIA,
  type Celula,
  type Destaque,
  type Tom,
} from './resumo-email-visual';

const DIA = 86_400_000;
const TITULO_ITEM: Record<ResumoItem, string> = {
  metas: 'Metas do mês',
  cobertura: 'Cobertura de carteira',
  leads: 'Leads',
  orcamentos: 'Orçamentos',
  atendimento: 'Atendimento por WhatsApp',
  agenda: 'Agenda',
  evolucao: 'Evolução de vendas',
  oportunidades: 'Clientes com chance de compra',
  risco: 'Clientes em risco de perda',
  comodato: 'Comodato sem venda',
};

/** Itens com cliente por trás: o e-mail leva só a contagem (LGPD, 03/12/2026). */
const NOTA_LGPD =
  'Por proteção de dados (LGPD), o e-mail traz só a quantidade: a lista de clientes fica no sistema, em Comercial > Oportunidades da Carteira.';

const MESES = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

/** Mês anterior/seguinte de (ano, mês 1–12). */
const somaMes = (ano: number, mes: number, delta: number) => {
  const i = ano * 12 + (mes - 1) + delta;
  return { ano: Math.floor(i / 12), mes: (i % 12) + 1 };
};
const NOME_PERIODICIDADE: Record<ResumoPeriodicidade, string> = {
  diaria: 'Resumo do dia',
  semanal: 'Resumo semanal',
  mensal: 'Resumo mensal',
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

const moeda = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** "R$ 63,5 mil", para caber em cima da coluna do gráfico. */
const moedaCurta = (v: number) =>
  v >= 1_000_000
    ? `R$ ${(v / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`
    : v >= 1_000
      ? `R$ ${(v / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`
      : `R$ ${Math.round(v).toLocaleString('pt-BR')}`;
const num = (v: unknown) =>
  v === null || v === undefined ? '—' : Number(v).toLocaleString('pt-BR');
const pctTxt = (v: unknown) =>
  v === null || v === undefined ? '—' : `${num(v)}%`;
const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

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
  /** "Semana", "Dia" ou "Mês": o cabeçalho da coluna do período. */
  nomeCurto: string;
  /**
   * Acumulado do mês (dia 1 até o fim do período), mostrado ao lado do
   * período no diário e no semanal (pedido de 03/12/2026: "semana e mês").
   * Nulo no mensal, em que o período já é o mês.
   */
  mes: { de: Date; dias: number } | null;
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
      nomeCurto: 'Mês',
      mes: null,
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
    nomeCurto: p === 'diaria' ? 'Dia' : 'Semana',
    mes: { de: inicioDia(`${ontem.slice(0, 7)}-01`), dias: d },
  };
}

interface Vend {
  id: string;
  nome: string;
}

/** O que cada item devolve: o cartão e, se fizer sentido, um número de destaque. */
interface Bloco {
  html: string;
  destaque?: Destaque;
}

interface Contexto {
  empresaId: string;
  user: AuthenticatedUser;
  equipe: boolean;
  vendedores: Vend[];
  periodo: PeriodoResumo;
  coberturaDias: number;
  agora: Date;
  /** Histórico da carteira, lido uma vez e usado por chance de compra e risco. */
  historico?: Promise<HistoricoCliente[]>;
  /** Endereço do sistema, para o link da lista (nulo sem WEB_URL/CORS_ORIGIN). */
  base: string | null;
}

/** "Ver a lista no sistema": a aba certa de Comercial > Oportunidades da Carteira. */
function linkLista(c: Contexto, aba: 'chance' | 'risco' | 'comodato') {
  return c.base
    ? {
        texto: 'Ver a lista no sistema',
        href: `${c.base}/comercial/oportunidades-carteira?aba=${aba}`,
      }
    : null;
}

/** Célula com a situação (cor + texto) ao lado do número. */
const comChip = (texto: string, tom: Tom, selo?: string): Celula => ({
  html: `${esc(texto)}&nbsp;${chip(tom, selo)}`,
});

/** Célula de pendência: zero é "Em dia", não "No ritmo". */
const comPendencia = (texto: string, qtd: number) => {
  const tom = tomPendencias(qtd);
  return comChip(texto, tom, SELO_PENDENCIA[tom]);
};

/**
 * Monta o resumo de uma pessoa: os mesmos números das telas (painel de metas,
 * acompanhamento da equipe, leads), no recorte dela — a carteira do vendedor,
 * a equipe do supervisor/gerente, a empresa para a diretoria.
 *
 * O visual é o layout padrão de e-mail da empresa (logo embutido, cor do
 * cabeçalho de Administração > E-mail > Identidade Visual), com números em
 * destaque e barras em HTML — gráfico de imagem ou script não abre em todo
 * programa de e-mail; tabela abre.
 */
@Injectable()
export class ResumoEmailMontagemService {
  private readonly logger = new Logger(ResumoEmailMontagemService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly objetivos: ObjetivosService,
    private readonly acompanhamento: AcompanhamentoService,
    private readonly parametros: ParametrosService,
  ) {}

  async montar(
    empresaId: string,
    dest: Destinatario,
    envio: { periodicidade: ResumoPeriodicidade; itens: ResumoItem[] },
    coberturaDias: number,
    agora = new Date(),
  ): Promise<{ assunto: string; html: string; anexos: AnexoEmail[] }> {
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

    const vendedores = await this.prisma.withTenant(empresaId, async (tx) => {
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
      return vs.map((v) => ({ id: v.id, nome: v.nomeReduzido || v.nome }));
    });

    const ctx: Contexto = {
      base: urlDoSistema(),
      empresaId,
      user,
      equipe,
      vendedores,
      periodo,
      coberturaDias,
      agora,
    };
    const blocos: Bloco[] = [];
    // A ordem do catálogo, não a do parâmetro: item novo acrescentado no fim
    // da lista gravada continua no lugar dele no e-mail.
    for (const item of RESUMO_ITENS.filter((i) => envio.itens.includes(i))) {
      if (!vendedores.length) break;
      try {
        blocos.push(await comRepeticao(() => this.item(item, ctx)));
      } catch (e) {
        // Um indicador que falha não derruba o resto do resumo. O detalhe
        // técnico vai para o log, não para o e-mail do vendedor.
        this.logger.warn(
          `Resumo de ${dest.nome}, item ${item}: ${(e as Error).message}`,
        );
        blocos.push({
          html: secao(
            TITULO_ITEM[item],
            COR_SECAO[item],
            `<div style="font-size:13px;color:${COR.suave}">Não foi possível calcular este item agora.</div>`,
          ),
        });
      }
    }

    // ------------------------------------------------------------ layout
    const empresa = await buscarEmpresaDoEmail(this.prisma, empresaId);
    const logo = await carregarLogoEmail(empresa.logoUrl);
    const corCabecalho = await this.parametros.obterTexto(
      empresaId,
      'EMAIL_COR_CABECALHO',
    );
    const corMarca = corCabecalho || empresa.bannerCor || '#0f172a';
    const titulo = tituloDoPublico(dest.publico);
    const base = urlDoSistema();
    const saudacao = `
      <div style="font-size:22px;font-weight:800;color:${COR.texto};line-height:1.3">Olá, ${esc(primeiroNome(dest.nome))}!</div>
      <div style="font-size:14px;color:${COR.suave};margin-top:4px">
        ${esc(titulo.subtitulo)} · <strong style="color:${COR.texto}">${esc(periodo.rotulo)}</strong>
      </div>`;
    const corpo = [
      saudacao,
      destaques(
        blocos.flatMap((b) => (b.destaque ? [b.destaque] : [])).slice(0, 4),
      ),
      ...blocos.map((b) => b.html),
      blocos.length
        ? ''
        : `<div style="font-size:14px;margin-top:16px">Nenhum item escolhido para este resumo.</div>`,
      base ? botao('Abrir o sistema', base, corMarca) : '',
      `<div style="font-size:11px;color:${COR.suave};text-align:center;margin-top:16px;line-height:1.5">
        Os números são os mesmos das telas de Metas, Acompanhamento da equipe e Leads.<br>
        Envio automático — periodicidade e itens em Administração &gt; Resumo por e-mail.
      </div>`,
    ].join('\n');
    const html = layoutEmail(empresa, corpo, {
      corCabecalho: corMarca,
      badgeTitulo: NOME_PERIODICIDADE[envio.periodicidade],
      temLogo: !!logo,
    });
    return {
      assunto: `${titulo.assunto} — ${periodo.rotulo}`,
      html,
      anexos: logo
        ? [
            {
              nome: logo.nome,
              conteudo: logo.conteudo,
              mime: logo.mime,
              cid: logo.cid,
            },
          ]
        : [],
    };
  }

  private item(item: ResumoItem, c: Contexto): Promise<Bloco> {
    switch (item) {
      case 'metas':
        return this.metas(c);
      case 'cobertura':
        return this.cobertura(c);
      case 'orcamentos':
        return this.orcamentos(c);
      case 'atendimento':
        return this.atendimento(c);
      case 'leads':
        return this.leads(c);
      case 'agenda':
        return this.agenda(c);
      case 'evolucao':
        return this.evolucao(c);
      case 'oportunidades':
        return this.oportunidades(c);
      case 'risco':
        return this.risco(c);
      case 'comodato':
        return this.comodato(c);
    }
  }

  // ------------------------------------------------------------- metas

  private async metas(c: Contexto): Promise<Bloco> {
    const q = { mes: c.periodo.metaMes, ano: c.periodo.metaAno };
    const ritmo = Math.round(c.periodo.fracaoMes * 1000) / 10;
    const mesTxt = `${String(q.mes).padStart(2, '0')}/${q.ano}`;
    const nota =
      c.periodo.fracaoMes < 1
        ? `Mês ${mesTxt} até ontem: ${num(ritmo)}% do mês já passou. Quem está abaixo disso está atrás do ritmo.`
        : `Mês ${mesTxt} fechado.`;
    const t = await this.objetivos.dashboard(c.empresaId, c.user, q);
    const tom = tomMeta(t.percRealizado, ritmo, t.objetivoValor > 0);
    const destaque: Destaque = {
      rotulo: 'Meta atingida',
      valor: t.objetivoValor > 0 ? pctTxt(t.percRealizado) : '—',
      detalhe: t.objetivoValor > 0 ? `ritmo ${num(ritmo)}%` : 'sem meta no mês',
      tom,
    };
    const geral = `
      <table cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
        <td style="font-size:13px;color:${COR.suave}">Realizado</td>
        <td style="font-size:13px;color:${COR.suave};text-align:right">Meta</td>
      </tr><tr>
        <td style="font-size:20px;font-weight:800;color:${COR.texto}">${esc(moeda(t.realizadoValor))}</td>
        <td style="font-size:16px;font-weight:700;color:${COR.texto};text-align:right">${esc(moeda(t.objetivoValor))}</td>
      </tr></table>
      ${barra(
        t.objetivoValor > 0 ? t.percRealizado : 0,
        tom,
        t.objetivoValor > 0
          ? `${num(t.percRealizado)}% da meta · o mês está em ${num(ritmo)}%`
          : 'Sem meta cadastrada para o mês.',
      )}`;
    if (!c.equipe)
      return {
        destaque,
        html: secao(
          TITULO_ITEM.metas,
          COR_SECAO.metas,
          geral +
            `<div style="margin-top:10px">${lista([
              {
                rotulo: 'Clientes positivados',
                valor: `${num(t.clientesPositivados)} de ${num(t.objetivoClientes)} (meta)`,
              },
              {
                rotulo: 'Positivação da carteira',
                valor: `${pctTxt(t.percBase)} de ${num(t.baseTotal)} clientes`,
              },
            ])}</div>`,
          nota,
        ),
      };
    const linhas: Celula[][] = [];
    for (const v of c.vendedores) {
      const d = await this.objetivos.dashboard(c.empresaId, c.user, {
        ...q,
        vendedorId: v.id,
      });
      if (!d.objetivoValor && !d.realizadoValor) continue;
      const tv = tomMeta(d.percRealizado, ritmo, d.objetivoValor > 0);
      linhas.push([
        v.nome,
        moeda(d.realizadoValor),
        moeda(d.objetivoValor),
        {
          html: `<table cellpadding="0" cellspacing="0" border="0" width="90" style="display:inline-table"><tr><td>${barra(d.objetivoValor > 0 ? d.percRealizado : 0, tv)}</td></tr></table>`,
        },
        comChip(d.objetivoValor > 0 ? pctTxt(d.percRealizado) : '—', tv),
      ]);
    }
    return {
      destaque,
      html: secao(
        TITULO_ITEM.metas,
        COR_SECAO.metas,
        geral +
          `<div style="margin-top:12px">${tabela(
            ['Vendedor', 'Realizado', 'Meta', '', 'Atingido'],
            linhas,
            [
              'Equipe',
              moeda(t.realizadoValor),
              moeda(t.objetivoValor),
              '',
              comChip(t.objetivoValor > 0 ? pctTxt(t.percRealizado) : '—', tom),
            ],
          )}</div>`,
        nota,
      ),
    };
  }

  // --------------------------------------------------------- cobertura

  private async cobertura(c: Contexto): Promise<Bloco> {
    const r: AcompanhamentoResposta = await this.acompanhamento.carteira(
      c.empresaId,
      c.user,
      c.coberturaDias,
    );
    const nota = `Coberto = comprou ou foi contatado (visita, atendimento, atividade concluída ou mensagem no WhatsApp) nos últimos ${c.coberturaDias} dias. Só clientes ativos.`;
    const total = c.equipe ? r.total : (r.linhas[0] ?? {});
    const pct =
      total.pctCobertura === undefined
        ? null
        : (total.pctCobertura as number | null);
    const tom = tomCobertura(pct);
    const destaque: Destaque = {
      rotulo: 'Cobertura da carteira',
      valor: pctTxt(pct),
      detalhe: `${num(total.cobertos)} de ${num(total.clientes)} clientes`,
      tom,
    };
    const geral = barra(
      pct ?? 0,
      tom,
      `${num(total.cobertos)} de ${num(total.clientes)} clientes tocados nos últimos ${c.coberturaDias} dias · ${num(total.semMovimento)} sem compra nem contato`,
    );
    if (!c.equipe)
      return {
        destaque,
        html: secao(
          TITULO_ITEM.cobertura,
          COR_SECAO.cobertura,
          geral +
            `<div style="margin-top:10px">${lista([
              { rotulo: 'Clientes ativos', valor: num(total.clientes) },
              {
                rotulo: 'Atendidos (contato no período)',
                valor: num(total.contatados),
              },
              { rotulo: 'Compraram', valor: num(total.comprou) },
              {
                rotulo: 'Sem compra nem contato',
                valor: num(total.semMovimento),
                tom: n(total.semMovimento) > 0 ? 'atencao' : 'bom',
              },
            ])}</div>`,
          nota,
        ),
      };
    // Do pior para o melhor: quem precisa de atenção aparece primeiro.
    const linhas = [...r.linhas]
      .filter((l) => n(l.clientes) > 0)
      .sort((a, b) => n(a.pctCobertura) - n(b.pctCobertura))
      .map((l) => {
        const tv = tomCobertura(l.pctCobertura as number | null);
        return [
          l.vendedor,
          num(l.clientes),
          {
            html: `<table cellpadding="0" cellspacing="0" border="0" width="80" style="display:inline-table"><tr><td>${barra(n(l.pctCobertura), tv)}</td></tr></table>`,
          },
          comChip(pctTxt(l.pctCobertura), tv),
          num(l.semMovimento),
        ] as Celula[];
      });
    return {
      destaque,
      html: secao(
        TITULO_ITEM.cobertura,
        COR_SECAO.cobertura,
        geral +
          `<div style="margin-top:12px">${tabela(
            ['Vendedor', 'Clientes', '', 'Cobertura', 'Sem movimento'],
            linhas,
            [
              'Equipe',
              num(total.clientes),
              '',
              comChip(pctTxt(pct), tom),
              num(total.semMovimento),
            ],
          )}</div>`,
        nota,
      ),
    };
  }

  // -------------------------------------------------------- orçamentos

  private async orcamentos(c: Contexto): Promise<Bloco> {
    const r = await this.acompanhamento.orcamentos(
      c.empresaId,
      c.user,
      c.periodo.dias,
    );
    const rMes = c.periodo.mes
      ? await this.acompanhamento.orcamentos(
          c.empresaId,
          c.user,
          c.periodo.mes.dias,
        )
      : null;
    const nota = rMes
      ? `Orçamentos criados nos últimos ${c.periodo.dias} dia${c.periodo.dias > 1 ? 's' : ''} e desde o dia 1 do mês.`
      : 'Orçamentos criados no mês.';
    const t = c.equipe ? r.total : (r.linhas[0] ?? {});
    const tm = rMes ? (c.equipe ? rMes.total : (rMes.linhas[0] ?? {})) : null;
    const destaque: Destaque = {
      rotulo: rMes ? 'Aprovado no mês' : 'Orçamentos aprovados',
      valor: moeda(n((tm ?? t).valorAprovado)),
      detalhe: rMes
        ? `${moeda(n(t.valorAprovado))} na ${c.periodo.nomeCurto.toLowerCase()}`
        : `${num(t.aprovado)} de ${num(t.total)} feitos`,
      tom: 'neutro',
    };
    const resumo = lista(
      [
        {
          rotulo: 'Feitos',
          valor: num(t.total),
          mes: tm ? num(tm.total) : undefined,
        },
        {
          rotulo: 'Aprovados',
          valor: `${num(t.aprovado)} · ${moeda(n(t.valorAprovado))}`,
          mes: tm
            ? `${num(tm.aprovado)} · ${moeda(n(tm.valorAprovado))}`
            : undefined,
          tom: n(t.aprovado) > 0 ? 'bom' : 'neutro',
        },
        {
          rotulo: 'Em aberto',
          valor: `${num(t.abertos)} · ${moeda(n(t.valorAberto))}`,
          mes: tm
            ? `${num(tm.abertos)} · ${moeda(n(tm.valorAberto))}`
            : undefined,
        },
        {
          rotulo: 'Conversão',
          valor: pctTxt(t.pctConversao),
          mes: tm ? pctTxt(tm.pctConversao) : undefined,
        },
      ],
      tm ? [c.periodo.nomeCurto, 'Mês'] : undefined,
    );
    if (!c.equipe)
      return {
        destaque,
        html: secao(TITULO_ITEM.orcamentos, COR_SECAO.orcamentos, resumo, nota),
      };
    // Equipe: o período e o acumulado do mês do valor aprovado; a barra e a
    // ordem seguem o mês (quando há), que é o que pesa na meta.
    const doMes = new Map((rMes?.linhas ?? []).map((l) => [l.vendedorId, l]));
    const valorMes = (l: {
      vendedorId: string | null;
      valorAprovado?: unknown;
    }) =>
      rMes ? n(doMes.get(l.vendedorId)?.valorAprovado) : n(l.valorAprovado);
    const maiorMes = Math.max(
      1,
      ...r.linhas.map(valorMes),
      ...(rMes?.linhas ?? []).map((l) => n(l.valorAprovado)),
    );
    const fonte = rMes ? rMes.linhas : r.linhas;
    const linhas = fonte
      .filter(
        (l) =>
          n(l.total) > 0 ||
          n(r.linhas.find((x) => x.vendedorId === l.vendedorId)?.total) > 0,
      )
      .sort((a, b) => valorMes(b) - valorMes(a))
      .map((l) => {
        const sem: Record<string, unknown> =
          r.linhas.find((x) => x.vendedorId === l.vendedorId) ?? {};
        return [
          l.vendedor,
          num(n(sem.total)),
          moeda(n(sem.valorAprovado)),
          ...(rMes
            ? [
                {
                  html: `<table cellpadding="0" cellspacing="0" border="0" width="70" style="display:inline-table"><tr><td>${barra((valorMes(l) / maiorMes) * 100, 'neutro')}</td></tr></table>`,
                },
                moeda(valorMes(l)),
              ]
            : []),
          pctTxt(l.pctConversao),
        ] as Celula[];
      });
    const nomeP = c.periodo.nomeCurto;
    return {
      destaque,
      html: secao(
        TITULO_ITEM.orcamentos,
        COR_SECAO.orcamentos,
        tabela(
          rMes
            ? [
                'Vendedor',
                `Feitos ${nomeP.toLowerCase()}`,
                `Aprovado ${nomeP.toLowerCase()}`,
                '',
                'Aprovado mês',
                'Conversão mês',
              ]
            : ['Vendedor', 'Feitos', 'Aprovado', 'Conversão'],
          linhas,
          rMes && tm
            ? [
                'Equipe',
                num(t.total),
                moeda(n(t.valorAprovado)),
                '',
                moeda(n(tm.valorAprovado)),
                pctTxt(tm.pctConversao),
              ]
            : [
                'Equipe',
                num(t.total),
                moeda(n(t.valorAprovado)),
                pctTxt(t.pctConversao),
              ],
        ),
        nota,
      ),
    };
  }

  // ------------------------------------------------------- atendimento

  private async atendimento(c: Contexto): Promise<Bloco> {
    const r = await this.acompanhamento.atendimento(
      c.empresaId,
      c.user,
      c.periodo.dias,
    );
    const rMes = c.periodo.mes
      ? await this.acompanhamento.atendimento(
          c.empresaId,
          c.user,
          c.periodo.mes.dias,
        )
      : null;
    const nota = `WhatsApp dos vendedores, últimos ${c.periodo.dias} dia${c.periodo.dias > 1 ? 's' : ''}. Tempo até a 1ª resposta de uma pessoa.`;
    const min = (v: unknown) =>
      v === null || v === undefined ? '—' : `${num(v)} min`;
    const t = c.equipe ? r.total : (r.linhas[0] ?? {});
    const tm = rMes ? (c.equipe ? rMes.total : (rMes.linhas[0] ?? {})) : null;
    const tom = tomResposta(
      t.mediaMin === undefined ? null : (t.mediaMin as number | null),
    );
    const destaque: Destaque = {
      rotulo: 'Tempo de resposta',
      valor: min(t.mediaMin),
      detalhe: `${num(t.conversas)} conversas`,
      tom,
    };
    const resumo = lista(
      [
        {
          rotulo: 'Conversas',
          valor: num(t.conversas),
          mes: tm ? num(tm.conversas) : undefined,
        },
        {
          rotulo: 'Tempo médio até responder',
          valor: min(t.mediaMin),
          mes: tm ? min(tm.mediaMin) : undefined,
          tom,
        },
        {
          rotulo: 'Respondidas em até 15 min',
          valor: pctTxt(t.pctRapidas),
          mes: tm ? pctTxt(tm.pctRapidas) : undefined,
        },
        {
          rotulo: 'Sem resposta',
          valor: num(t.semResposta),
          mes: tm ? num(tm.semResposta) : undefined,
          tom: tomPendencias(n(t.semResposta)),
        },
      ],
      tm ? [c.periodo.nomeCurto, 'Mês'] : undefined,
    );
    if (!c.equipe)
      return {
        destaque,
        html: secao(
          TITULO_ITEM.atendimento,
          COR_SECAO.atendimento,
          resumo,
          nota,
        ),
      };
    const linhas = r.linhas
      .filter((l) => n(l.conversas) > 0)
      .map(
        (l) =>
          [
            l.vendedor,
            num(l.conversas),
            comChip(min(l.mediaMin), tomResposta(l.mediaMin as number | null)),
            pctTxt(l.pctRapidas),
            num(l.semResposta),
          ] as Celula[],
      );
    return {
      destaque,
      html: secao(
        TITULO_ITEM.atendimento,
        COR_SECAO.atendimento,
        tabela(
          [
            'Vendedor',
            'Conversas',
            'Tempo médio',
            'Até 15 min',
            'Sem resposta',
          ],
          linhas,
          [
            'Equipe',
            num(t.conversas),
            comChip(min(t.mediaMin), tom),
            pctTxt(t.pctRapidas),
            num(t.semResposta),
          ],
        ),
        nota,
      ),
    };
  }

  // -------------------------------------------------------------- leads

  private async leads(c: Contexto): Promise<Bloco> {
    const ids = c.vendedores.map((v) => v.id);
    const abertos = { in: ['novo' as const, 'em_atendimento' as const] };
    const noPeriodo = { gte: c.periodo.de, lt: c.periodo.ate };
    const noMes = { gte: c.periodo.mes?.de ?? c.periodo.de, lt: c.periodo.ate };
    const { empresaId, agora } = c;
    const conta = (
      g: { _count: { _all: number } }[],
      chave: (x: never) => string | null,
    ) => new Map(g.map((x) => [chave(x as never), x._count._all]));
    const porVendedor = (x: { vendedorId: string | null }) => x.vendedorId;
    const dados = await this.prisma.withTenant(empresaId, async (tx) => {
      const [
        ab,
        atrasados,
        semPasso,
        conv,
        desc,
        receb,
        fila,
        convM,
        descM,
        recebM,
      ] = await Promise.all([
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
        c.equipe
          ? tx.lead.count({
              where: {
                empresaId,
                situacao: abertos,
                vendedorId: null,
                mescladoEmId: null,
              },
            })
          : Promise.resolve(0),
        tx.lead.groupBy({
          by: ['vendedorId'],
          where: { empresaId, vendedorId: { in: ids }, convertidoEm: noMes },
          _count: { _all: true },
        }),
        tx.leadEvento.groupBy({
          by: ['vendedorId'],
          where: {
            empresaId,
            vendedorId: { in: ids },
            tipo: 'descartado',
            createdAt: noMes,
          },
          _count: { _all: true },
        }),
        tx.leadDistribuicao.groupBy({
          by: ['paraVendedorId'],
          where: { empresaId, paraVendedorId: { in: ids }, createdAt: noMes },
          _count: { _all: true },
        }),
      ]);
      return {
        ab: conta(ab, porVendedor),
        atrasados: conta(atrasados, porVendedor),
        semPasso: conta(semPasso, porVendedor),
        conv: conta(conv, porVendedor),
        desc: conta(desc, porVendedor),
        receb: conta(
          receb,
          (x: { paraVendedorId: string | null }) => x.paraVendedorId,
        ),
        fila,
        convM: conta(convM, porVendedor),
        descM: conta(descM, porVendedor),
        recebM: conta(
          recebM,
          (x: { paraVendedorId: string | null }) => x.paraVendedorId,
        ),
      };
    });
    const de = (m: Map<string | null, number>, id: string) => m.get(id) ?? 0;
    const soma = (m: Map<string | null, number>) =>
      ids.reduce((s, id) => s + de(m, id), 0);
    const atrasadosTotal = soma(dados.atrasados);
    const destaque: Destaque = {
      rotulo: 'Leads com passo atrasado',
      valor: num(atrasadosTotal),
      detalhe: `${num(soma(dados.ab))} abertos`,
      tom: tomPendencias(atrasadosTotal),
      selo: SELO_PENDENCIA[tomPendencias(atrasadosTotal)],
    };
    const comMes = !!c.periodo.mes;
    const nota = comMes
      ? 'Recebidos, viraram cliente e descartados: no período e no mês. Abertos e próximos passos: hoje.'
      : 'Recebidos, viraram cliente e descartados: no mês. Abertos e próximos passos: hoje.';
    // Situação de hoje: não tem acumulado no mês (a nota explica).
    const hoje = comMes ? '' : undefined;
    if (!c.equipe)
      return {
        destaque,
        html: secao(
          TITULO_ITEM.leads,
          COR_SECAO.leads,
          lista(
            [
              {
                rotulo: 'Recebidos',
                valor: num(soma(dados.receb)),
                mes: comMes ? num(soma(dados.recebM)) : undefined,
              },
              {
                rotulo: 'Viraram cliente',
                valor: num(soma(dados.conv)),
                mes: comMes ? num(soma(dados.convM)) : undefined,
                tom: soma(dados.conv) ? 'bom' : 'neutro',
              },
              {
                rotulo: 'Descartados',
                valor: num(soma(dados.desc)),
                mes: comMes ? num(soma(dados.descM)) : undefined,
              },
              { rotulo: 'Abertos', valor: num(soma(dados.ab)), mes: hoje },
              {
                rotulo: 'Com próximo passo atrasado',
                valor: num(atrasadosTotal),
                mes: hoje,
                tom: tomPendencias(atrasadosTotal),
              },
              {
                rotulo: 'Sem próximo passo',
                valor: num(soma(dados.semPasso)),
                mes: hoje,
                tom: soma(dados.semPasso) ? 'atencao' : 'bom',
              },
            ],
            comMes ? [c.periodo.nomeCurto, 'Mês'] : undefined,
          ),
          nota,
        ),
      };
    const linhas = c.vendedores
      .filter(
        (v) =>
          de(dados.ab, v.id) ||
          de(dados.receb, v.id) ||
          de(dados.conv, v.id) ||
          de(dados.desc, v.id),
      )
      .map(
        (v) =>
          [
            v.nome,
            num(de(dados.receb, v.id)),
            num(de(dados.ab, v.id)),
            comChip(
              num(de(dados.atrasados, v.id)),
              tomPendencias(de(dados.atrasados, v.id)),
            ),
            num(de(dados.semPasso, v.id)),
            comMes
              ? `${num(de(dados.conv, v.id))} / ${num(de(dados.convM, v.id))}`
              : num(de(dados.conv, v.id)),
            num(de(dados.desc, v.id)),
          ] as Celula[],
      );
    const fila = dados.fila
      ? `<div style="margin:0 0 10px;padding:10px 12px;border-radius:8px;background:#f5f3ff;font-size:13px;color:${COR.texto}"><strong>${num(dados.fila)}</strong> lead${dados.fila > 1 ? 's' : ''} na fila esperando um vendedor.</div>`
      : '';
    return {
      destaque,
      html: secao(
        TITULO_ITEM.leads,
        COR_SECAO.leads,
        fila +
          tabela(
            [
              'Vendedor',
              'Recebidos',
              'Abertos',
              'Atrasados',
              'Sem passo',
              comMes
                ? `Clientes ${c.periodo.nomeCurto.toLowerCase()}/mês`
                : 'Clientes',
              'Descartados',
            ],
            linhas,
            [
              'Equipe',
              num(soma(dados.receb)),
              num(soma(dados.ab)),
              comPendencia(num(atrasadosTotal), atrasadosTotal),
              num(soma(dados.semPasso)),
              comMes
                ? `${num(soma(dados.conv))} / ${num(soma(dados.convM))}`
                : num(soma(dados.conv)),
              num(soma(dados.desc)),
            ],
          ),
        nota,
      ),
    };
  }

  // ----------------------------------------------------------- evolução

  private async evolucao(c: Contexto): Promise<Bloco> {
    const ref = { ano: c.periodo.metaAno, mes: c.periodo.metaMes };
    const ini = somaMes(ref.ano, ref.mes, -12);
    const ids = c.vendedores.map((v) => v.id);
    const linhas = await this.prisma.withTenant(c.empresaId, (tx) =>
      vendasPorMes(
        tx,
        c.empresaId,
        ids,
        new Date(Date.UTC(ini.ano, ini.mes - 1, 1)),
      ),
    );
    const valor = (ano: number, mes: number, vendedorId?: string) =>
      linhas
        .filter(
          (l) =>
            l.ano === ano &&
            l.mes === mes &&
            (!vendedorId || l.vendedorId === vendedorId),
        )
        .reduce((s, l) => s + l.valor, 0);
    const parcial = c.periodo.fracaoMes < 1;
    // No começo do mês a projeção engana (R$ 6 mil em 2 dias viram R$ 100
    // mil): só projeta e compara a partir de 20% do mês.
    const cedo = parcial && c.periodo.fracaoMes < 0.2;
    const projeta = parcial && !cedo;
    const ant = somaMes(ref.ano, ref.mes, -1);
    const atual = valor(ref.ano, ref.mes);
    const projecao = projeta ? atual / c.periodo.fracaoMes : atual;
    const anterior = valor(ant.ano, ant.mes);
    const anoPassado = valor(ref.ano - 1, ref.mes);
    const variacao = (a: number, b: number) =>
      b > 0 ? Math.round(((a - b) / b) * 1000) / 10 : null;
    const varAnt = cedo ? null : variacao(projecao, anterior);
    const tomVar = (v: number | null): Tom =>
      v === null ? 'neutro' : v >= 0 ? 'bom' : v >= -10 ? 'atencao' : 'ruim';
    const sinal = (v: number | null) =>
      v === null ? '—' : `${v > 0 ? '+' : ''}${num(v)}%`;
    const meses = [-5, -4, -3, -2, -1, 0].map((d) =>
      somaMes(ref.ano, ref.mes, d),
    );
    const grafico = colunas(
      [
        ...meses.map((m, i) => ({
          rotulo: `${MESES[m.mes - 1]}${i === 5 && parcial ? '*' : ''}`,
          valor: valor(m.ano, m.mes),
          texto: moedaCurta(valor(m.ano, m.mes)),
          destaque: i === 5,
        })),
        ...(projeta
          ? [
              {
                rotulo: 'projeção',
                valor: projecao,
                texto: moedaCurta(projecao),
                tracejada: true,
              },
            ]
          : []),
      ],
      COR_SECAO.evolucao,
    );
    const destaque: Destaque = {
      rotulo: projeta
        ? 'Projeção do mês'
        : parcial
          ? 'Venda do mês até ontem'
          : 'Venda do mês',
      valor: moeda(projecao),
      detalhe: cedo
        ? `${moedaCurta(anterior)} em ${MESES[ant.mes - 1]}`
        : `${sinal(varAnt)} vs ${MESES[ant.mes - 1]}`,
      tom: tomVar(varAnt),
    };
    const resumo = lista([
      {
        rotulo: parcial
          ? `${MESES[ref.mes - 1]} até ontem`
          : `Venda de ${MESES[ref.mes - 1]}`,
        valor: moeda(atual),
      },
      ...(projeta
        ? [
            {
              rotulo: 'Projeção para o mês',
              valor: moeda(projecao),
              tom: tomVar(varAnt),
            },
          ]
        : []),
      {
        rotulo: `${MESES[ant.mes - 1]} (mês anterior)`,
        valor: cedo ? moeda(anterior) : `${moeda(anterior)} · ${sinal(varAnt)}`,
      },
      {
        rotulo: `${MESES[ref.mes - 1]}/${ref.ano - 1} (ano passado)`,
        valor: cedo
          ? moeda(anoPassado)
          : `${moeda(anoPassado)} · ${sinal(variacao(projecao, anoPassado))}`,
      },
    ]);
    const nota = cedo
      ? `* Mês em andamento (${num(Math.round(c.periodo.fracaoMes * 1000) / 10)}% do mês): ainda cedo para projetar. A projeção e a comparação entram a partir de 20% do mês. Venda líquida, como nas telas de Metas.`
      : parcial
        ? `* Mês em andamento. A projeção segue o ritmo até ontem (${num(Math.round(c.periodo.fracaoMes * 1000) / 10)}% do mês). Venda líquida, como nas telas de Metas.`
        : 'Venda líquida, como nas telas de Metas.';
    if (!c.equipe)
      return {
        destaque,
        html: secao(
          TITULO_ITEM.evolucao,
          COR_SECAO.evolucao,
          grafico + `<div style="margin-top:10px">${resumo}</div>`,
          nota,
        ),
      };
    const porVendedor = c.vendedores
      .map((v) => {
        const a = valor(ref.ano, ref.mes, v.id);
        const p = projeta ? a / c.periodo.fracaoMes : a;
        const an = valor(ant.ano, ant.mes, v.id);
        return { v, a, p, an, var: cedo ? null : variacao(p, an) };
      })
      .filter((x) => x.a || x.an)
      .sort((x, y) => y.p - x.p);
    return {
      destaque,
      html: secao(
        TITULO_ITEM.evolucao,
        COR_SECAO.evolucao,
        grafico +
          `<div style="margin-top:12px">${tabela(
            [
              'Vendedor',
              MESES[ant.mes - 1],
              parcial ? `${MESES[ref.mes - 1]} até ontem` : MESES[ref.mes - 1],
              ...(projeta ? ['Projeção'] : []),
              'Variação',
            ],
            porVendedor.map((x) => [
              x.v.nome,
              moeda(x.an),
              moeda(x.a),
              ...(projeta ? [moeda(x.p)] : []),
              comChip(sinal(x.var), tomVar(x.var)),
            ]),
            [
              'Equipe',
              moeda(anterior),
              moeda(atual),
              ...(projeta ? [moeda(projecao)] : []),
              comChip(sinal(varAnt), tomVar(varAnt)),
            ],
          )}</div>`,
        nota,
      ),
    };
  }

  // ---------------------------------------- chance de compra e risco

  private historico(c: Contexto) {
    c.historico ??= this.prisma.withTenant(
      c.empresaId,
      (tx) =>
        historicoDaCarteira(
          tx,
          c.empresaId,
          c.vendedores.map((v) => v.id),
          c.coberturaDias,
        ),
      { timeout: 60_000 },
    );
    return c.historico;
  }

  private async oportunidades(c: Contexto): Promise<Bloco> {
    const sinais = sinaisPorVendedor(await this.historico(c), c.agora);
    const tot = [...sinais.values()].reduce(
      (s, x) => ({ q: s.q + x.oportunidades, v: s.v + x.potencial }),
      { q: 0, v: 0 },
    );
    const tom: Tom = tot.q ? 'atencao' : 'bom';
    const destaque: Destaque = {
      rotulo: 'Chance de compra',
      valor: `${num(tot.q)} cliente${tot.q === 1 ? '' : 's'}`,
      detalhe: `potencial ${moeda(tot.v)}`,
      tom: tot.q ? 'atencao' : 'neutro',
    };
    const nota = `Compram com regularidade, já passaram do intervalo habitual entre compras e não foram atendidos nos últimos ${c.coberturaDias} dias. Potencial = o valor médio de uma compra de cada um. ${NOTA_LGPD}`;
    if (!c.equipe)
      return {
        destaque,
        html: secao(
          TITULO_ITEM.oportunidades,
          COR_SECAO.oportunidades,
          lista([
            { rotulo: 'Clientes para procurar', valor: num(tot.q), tom },
            { rotulo: 'Potencial (uma compra de cada)', valor: moeda(tot.v) },
          ]),
          nota,
          linkLista(c, 'chance'),
        ),
      };
    const linhas = c.vendedores
      .map((v) => ({ v, s: sinais.get(v.id) }))
      .filter((x) => x.s?.oportunidades)
      .sort((a, b) => (b.s?.potencial ?? 0) - (a.s?.potencial ?? 0))
      .map(
        (x) =>
          [
            x.v.nome,
            num(x.s!.oportunidades),
            moeda(x.s!.potencial),
          ] as Celula[],
      );
    return {
      destaque,
      html: secao(
        TITULO_ITEM.oportunidades,
        COR_SECAO.oportunidades,
        tabela(['Vendedor', 'Clientes', 'Potencial'], linhas, [
          'Equipe',
          num(tot.q),
          moeda(tot.v),
        ]),
        nota,
        linkLista(c, 'chance'),
      ),
    };
  }

  private async risco(c: Contexto): Promise<Bloco> {
    const sinais = sinaisPorVendedor(await this.historico(c), c.agora);
    const tot = [...sinais.values()].reduce(
      (s, x) => ({ q: s.q + x.risco, v: s.v + x.valorRisco }),
      { q: 0, v: 0 },
    );
    const tom = tomPendencias(tot.q);
    const destaque: Destaque = {
      rotulo: 'Risco de perda',
      valor: `${num(tot.q)} cliente${tot.q === 1 ? '' : 's'}`,
      detalhe: `${moeda(tot.v)} por mês`,
      tom,
      selo: SELO_PENDENCIA[tom],
    };
    const nota = `Compravam em 4 ou mais meses do ano e estão sem comprar há mais que o dobro do intervalo habitual (no mínimo 45 dias). Valor = quanto compravam por mês, em média. ${NOTA_LGPD}`;
    if (!c.equipe)
      return {
        destaque,
        html: secao(
          TITULO_ITEM.risco,
          COR_SECAO.risco,
          lista([
            { rotulo: 'Clientes em risco', valor: num(tot.q), tom },
            {
              rotulo: 'Quanto compravam por mês',
              valor: moeda(tot.v),
              tom: tot.q ? tom : 'neutro',
            },
          ]),
          nota,
          linkLista(c, 'risco'),
        ),
      };
    const linhas = c.vendedores
      .map((v) => ({ v, s: sinais.get(v.id) }))
      .filter((x) => x.s?.risco)
      .sort((a, b) => (b.s?.valorRisco ?? 0) - (a.s?.valorRisco ?? 0))
      .map(
        (x) =>
          [
            x.v.nome,
            comPendencia(num(x.s!.risco), x.s!.risco),
            moeda(x.s!.valorRisco),
          ] as Celula[],
      );
    return {
      destaque,
      html: secao(
        TITULO_ITEM.risco,
        COR_SECAO.risco,
        tabela(['Vendedor', 'Clientes', 'Por mês'], linhas, [
          'Equipe',
          comPendencia(num(tot.q), tot.q),
          moeda(tot.v),
        ]),
        nota,
        linkLista(c, 'risco'),
      ),
    };
  }

  // ----------------------------------------------------------- comodato

  private async comodato(c: Contexto): Promise<Bloco> {
    const r = await this.acompanhamento.comodato(c.empresaId, c.user);
    // Só as contagens: o detalhe com o nome dos clientes não vai por e-mail.
    const t = c.equipe ? r.total : (r.linhas[0] ?? {});
    const semCompra = n(t.semCompra);
    const destaque: Destaque = {
      rotulo: 'Comodato sem venda',
      valor: `${num(semCompra)} cliente${semCompra === 1 ? '' : 's'}`,
      detalhe: `de ${num(t.comComodato)} com comodato`,
      tom: tomPendencias(semCompra),
      selo: SELO_PENDENCIA[tomPendencias(semCompra)],
    };
    const nota = `Clientes com equipamento em comodato. Sem venda = nenhuma compra nos últimos ${r.periodoDias} dias. ${NOTA_LGPD}`;
    if (!c.equipe)
      return {
        destaque,
        html: secao(
          TITULO_ITEM.comodato,
          COR_SECAO.comodato,
          lista([
            { rotulo: 'Clientes com comodato', valor: num(t.comComodato) },
            {
              rotulo: 'Sem compra no período',
              valor: num(semCompra),
              tom: tomPendencias(semCompra),
            },
            {
              rotulo: 'Sem comprar os produtos do equipamento',
              valor: num(t.semAplicaveis),
              tom: tomPendencias(n(t.semAplicaveis)),
            },
          ]),
          nota,
          linkLista(c, 'comodato'),
        ),
      };
    const linhas = r.linhas
      .filter((l) => n(l.comComodato) > 0)
      .sort((a, b) => n(b.semCompra) - n(a.semCompra))
      .map(
        (l) =>
          [
            l.vendedor,
            num(l.comComodato),
            comPendencia(num(l.semCompra), n(l.semCompra)),
            num(l.semAplicaveis),
          ] as Celula[],
      );
    return {
      destaque,
      html: secao(
        TITULO_ITEM.comodato,
        COR_SECAO.comodato,
        tabela(
          ['Vendedor', 'Com comodato', 'Sem compra', 'Sem os produtos'],
          linhas,
          [
            'Equipe',
            num(t.comComodato),
            comPendencia(num(semCompra), semCompra),
            num(t.semAplicaveis),
          ],
        ),
        nota,
        linkLista(c, 'comodato'),
      ),
    };
  }

  // ------------------------------------------------------------- agenda

  private async agenda(c: Contexto): Promise<Bloco> {
    const ids = c.vendedores.map((v) => v.id);
    const base = {
      empresaId: c.empresaId,
      vendedorId: { in: ids },
      deletedAt: null,
      ativo: true,
      concluida: false,
      automatica: false,
    };
    const [atrasadas, proximas] = await this.prisma.withTenant(
      c.empresaId,
      (tx) =>
        Promise.all([
          tx.atividade.groupBy({
            by: ['vendedorId'],
            where: { ...base, dataVencimento: { lt: c.agora } },
            _count: { _all: true },
          }),
          tx.atividade.groupBy({
            by: ['vendedorId'],
            where: {
              ...base,
              dataVencimento: {
                gte: c.agora,
                lt: new Date(c.agora.getTime() + 7 * DIA),
              },
            },
            _count: { _all: true },
          }),
        ]),
    );
    const at = new Map(atrasadas.map((x) => [x.vendedorId, x._count._all]));
    const pr = new Map(proximas.map((x) => [x.vendedorId, x._count._all]));
    const s = (m: Map<string, number>) =>
      [...m.values()].reduce((a, b) => a + b, 0);
    const destaque: Destaque = {
      rotulo: 'Atividades atrasadas',
      valor: num(s(at)),
      detalhe: `${num(s(pr))} nos próximos 7 dias`,
      tom: tomPendencias(s(at)),
      selo: SELO_PENDENCIA[tomPendencias(s(at))],
    };
    if (!c.equipe)
      return {
        destaque,
        html: secao(
          TITULO_ITEM.agenda,
          COR_SECAO.agenda,
          lista([
            {
              rotulo: 'Atividades atrasadas',
              valor: num(s(at)),
              tom: tomPendencias(s(at)),
            },
            { rotulo: 'Para os próximos 7 dias', valor: num(s(pr)) },
          ]),
        ),
      };
    const linhas = c.vendedores
      .filter((v) => at.get(v.id) || pr.get(v.id))
      .map(
        (v) =>
          [
            v.nome,
            comPendencia(num(at.get(v.id) ?? 0), at.get(v.id) ?? 0),
            num(pr.get(v.id) ?? 0),
          ] as Celula[],
      );
    return {
      destaque,
      html: secao(
        TITULO_ITEM.agenda,
        COR_SECAO.agenda,
        tabela(['Vendedor', 'Atrasadas', 'Próximos 7 dias'], linhas, [
          'Equipe',
          comPendencia(num(s(at)), s(at)),
          num(s(pr)),
        ]),
      ),
    };
  }
}

function tituloDoPublico(p: ResumoPublico) {
  if (p === 'vendedor')
    return { assunto: 'Seu resumo comercial', subtitulo: 'Sua carteira' };
  if (p === 'diretoria')
    return {
      assunto: 'Resumo comercial da empresa',
      subtitulo: 'A empresa toda',
    };
  return { assunto: 'Resumo comercial da equipe', subtitulo: 'Sua equipe' };
}
