import { Injectable, Logger } from '@nestjs/common';
import {
  METAS_ITENS,
  RESUMO_ITENS,
  type MetasItem,
  type ResumoItem,
  type ResumoPeriodicidade,
  type ResumoPublico,
} from '@plataforma/contracts';
import { PrismaService } from '../../common/prisma/prisma.service';
import { carregarCalendarioUtil } from '../../common/horario/calendario-util';
import { resolverEscopoDoUsuario } from '../../common/escopo/escopo-vendedores';
import {
  buscarEmpresaDoEmail,
  carregarLogoEmail,
  layoutEmail,
} from '../../common/mail/email-layout';
import type { AnexoEmail } from '../../common/mail/mail.service';
import { AcompanhamentoService } from '../acompanhamento/acompanhamento.service';
import { ObjetivosService } from '../objetivos/objetivos.service';
import { ParametrosService } from '../parametros/parametros.service';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  diaLocal,
  diasDoMes,
  carregarAgendaEnvio,
  diasUteisRestantes,
  offsetLocal,
  type Aniversariante,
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
  SELO_PENDENCIA,
  cartoes,
  chip,
  esc,
  graficoColunas,
  graficoPares,
  ladoALado,
  primeiroNome,
  quadro,
  tabelaSimples,
  tomCobertura,
  tomMeta,
  tomPendencias,
  tomResposta,
  type Cartao,
  type Tom,
} from './resumo-email-visual';
import {
  metasPorSemana,
  semanasDoMes,
  type SemanaDoMes,
} from './resumo-email-semanas';

const DIA = 86_400_000;

const TITULO_ITEM: Record<ResumoItem, string> = {
  metas: 'Meta do mês',
  evolucao: 'Vendas do mês',
  cobertura: 'Cobertura da carteira',
  oportunidades: 'Chance de compra',
  risco: 'Risco de perda',
  comodato: 'Comodato sem venda',
  leads: 'Leads com passo atrasado',
  orcamentos: 'Orçamentos aprovados',
  atendimento: 'Tempo de resposta',
  agenda: 'Atividades atrasadas',
};

const NOME_PERIODICIDADE: Record<ResumoPeriodicidade, string> = {
  diaria: 'Resumo do dia',
  semanal: 'Resumo semanal',
  mensal: 'Resumo mensal',
};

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

/** Cor do gráfico de vendas. */
const COR_VENDAS = '#0891b2';

/**
 * Onde está o detalhe de cada item, pelo caminho do menu. **Texto, não link**
 * (decisão do usuário, 03/12/2026: "no e-mail não vamos enviar links").
 * O vendedor vai às telas dele; supervisor/gerente/diretoria, às gerenciais.
 */
const ONDE: Record<ResumoItem, { vendedor: string; equipe: string }> = {
  metas: {
    vendedor: 'Comercial > Dashboard',
    equipe: 'Gerencial > Dashboard Gerencial',
  },
  evolucao: {
    vendedor: 'Comercial > Evolução de Vendas',
    equipe: 'Comercial > Evolução de Vendas',
  },
  cobertura: {
    vendedor: 'Comercial > Posição de Cliente',
    equipe: 'Gerencial > Acompanhamento da Equipe',
  },
  oportunidades: {
    vendedor: 'Comercial > Oportunidades da Carteira',
    equipe: 'Comercial > Oportunidades da Carteira',
  },
  risco: {
    vendedor: 'Comercial > Oportunidades da Carteira',
    equipe: 'Comercial > Oportunidades da Carteira',
  },
  comodato: {
    vendedor: 'Comercial > Oportunidades da Carteira',
    equipe: 'Comercial > Oportunidades da Carteira',
  },
  leads: { vendedor: 'Comercial > Leads', equipe: 'CRM > Relatórios de Leads' },
  orcamentos: {
    vendedor: 'CRM > Orçamentos',
    equipe: 'Gerencial > Acompanhamento da Equipe',
  },
  atendimento: {
    vendedor: 'Comercial > Meus Atendimentos',
    equipe: 'Gerencial > Acompanhamento da Equipe',
  },
  agenda: { vendedor: 'CRM > Agenda', equipe: 'CRM > Agenda' },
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

/** "R$ 63,5 mil", para caber no cartão. */
const moedaCurta = (v: number) =>
  v >= 1_000_000
    ? `R$ ${(v / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`
    : v >= 1_000
      ? `R$ ${(v / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`
      : `R$ ${Math.round(v).toLocaleString('pt-BR')}`;
/** Nas tabelas, com o R$ no título: cabe no celular. */
const semCifrao = (v: number) => moedaCurta(v).replace('R$ ', '');
const num = (v: unknown) =>
  v === null || v === undefined ? '—' : Number(v).toLocaleString('pt-BR');
const pctTxt = (v: unknown) =>
  v === null || v === undefined ? '—' : `${num(v)}%`;
const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const clientes = (q: number) => `${num(q)} ${q === 1 ? 'cliente' : 'clientes'}`;

/** "14 a 20/12", ou só o dia quando a semana tem um. */
const periodoSemana = (s: SemanaDoMes) =>
  `${s.de === s.ate ? '' : `${s.de.slice(8, 10)} a `}${s.ate.slice(8, 10)}/${s.ate.slice(5, 7)}`;

/** Mês anterior/seguinte de (ano, mês 1–12). */
const somaMes = (ano: number, mes: number, delta: number) => {
  const i = ano * 12 + (mes - 1) + delta;
  return { ano: Math.floor(i / 12), mes: (i % 12) + 1 };
};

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
  /** "Semana", "Dia" ou "Mês". */
  nomeCurto: string;
  /** Acumulado do mês (dia 1 até o fim do período); nulo no mensal. */
  mes: { de: Date; dias: number } | null;
}

/**
 * O que cada envio cobre: diária = do último dia útil (`desde`) até ontem — na
 * segunda, de sexta a domingo (07/12/2026); semanal = os 7 dias anteriores;
 * mensal = o mês anterior fechado. Metas: o mês de ontem (na diária, o do
 * último dia útil, para o fechamento do mês não se perder no fim de semana; no
 * mensal, o mês anterior, fechado).
 */
export function periodoDoResumo(
  p: ResumoPeriodicidade,
  agora: Date,
  desde?: string,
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
  const primeiro =
    p === 'diaria'
      ? (desde ?? ontem)
      : diaLocal(new Date(ate.getTime() - 7 * DIA));
  const de = inicioDia(primeiro);
  const dias = Math.round((ate.getTime() - de.getTime()) / DIA);
  const diaMeta = p === 'diaria' ? primeiro : ontem;
  const [a, m] = diaMeta.split('-').map(Number);
  const diasNoMes = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const inicioMes = inicioDia(`${diaMeta.slice(0, 7)}-01`);
  const diasMes = Math.round((ate.getTime() - inicioMes.getTime()) / DIA);
  return {
    rotulo:
      primeiro === ontem ? br(ontem) : `${br(primeiro, false)} a ${br(ontem)}`,
    de,
    ate,
    dias,
    metaMes: m,
    metaAno: a,
    fracaoMes: Math.min(1, diasMes / diasNoMes),
    nomeCurto: p === 'diaria' ? 'Dia' : 'Semana',
    mes: { de: inicioMes, dias: diasMes },
  };
}

interface Contexto {
  empresaId: string;
  user: AuthenticatedUser;
  equipe: boolean;
  /** Quem recebe como vendedor: só os números dele, nunca os da empresa. */
  vendedorId: string | null;
  /** Vendedores do recorte de quem recebe — os mesmos das telas. */
  vendedorIds: string[];
  /** Quem recebe vê a empresa inteira (sem recorte): as vendas não filtram vendedor, como no Dashboard Gerencial. */
  semRecorte: boolean;
  periodo: PeriodoResumo;
  coberturaDias: number;
  agora: Date;
  /** Histórico da carteira, lido uma vez para chance de compra e risco. */
  historico?: Promise<HistoricoCliente[]>;
}

/** O que cada item devolve: o cartão e, se for o caso, um gráfico compacto. */
interface Resultado {
  cartao: Cartao;
  grafico?: string;
}

/** Cartão de pendência: zero é "Em dia". */
const pendencia = (c: Omit<Cartao, 'tom' | 'selo'>, qtd: number): Cartao => {
  const tom = tomPendencias(qtd);
  return { ...c, tom, selo: SELO_PENDENCIA[tom] };
};

/**
 * Monta o resumo de uma pessoa: **resumo e estatísticas em cartões e
 * gráficos, não relatório** (decisões do usuário, 03/12/2026: "enviar conteúdo
 * gigante não atende"; "cards, gráficos"; "no e-mail não vamos enviar links").
 * Um cartão por item — número principal, situação e uma linha de estatística
 * —, um gráfico compacto de vendas, e o caminho do menu onde está o detalhe.
 *
 * Os números são os mesmos das telas, no recorte da pessoa: a carteira do
 * vendedor, a equipe do supervisor/gerente, a empresa para a diretoria.
 * Nenhum dado pessoal de cliente (LGPD).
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
    /** Dia que define o período coberto (envio adiado por dia não útil). */
    referencia = agora,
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
    const desde =
      envio.periodicidade === 'diaria'
        ? await this.prisma.withTenant(empresaId, async (tx) =>
            (await carregarAgendaEnvio(tx, empresaId)).anterior(
              diaLocal(referencia),
            ),
          )
        : undefined;
    const periodo = periodoDoResumo(envio.periodicidade, referencia, desde);

    // O recorte é o mesmo das telas (Dashboard Gerencial, Oportunidades da
    // Carteira): todo vendedor que quem recebe alcança. Até 09/12/2026 saíam
    // os inativos, desligados e de vínculo "sistema" (Escritório, Peças...),
    // e a venda do e-mail ficava abaixo da do Dashboard — R$ 487,2 mil contra
    // R$ 578 mil em 11/2026 (relato do usuário).
    const { vendedorIds, semRecorte } = await this.prisma.withTenant(
      empresaId,
      async (tx) => {
        // Vendedor: só o cadastro dele (usuário, 17/12/2026). A hierarquia
        // traria também os inativos que ainda apontam para ele.
        if (!equipe)
          return {
            vendedorIds: dest.vendedorId ? [dest.vendedorId] : [],
            semRecorte: false,
          };
        const escopo = await resolverEscopoDoUsuario(tx, empresaId, {
          usuarioId: dest.usuarioId,
          isAdmin: dest.publico === 'diretoria',
        });
        const vs = await tx.vendedor.findMany({
          where: {
            empresaId,
            deletedAt: null,
            ...(escopo ? { id: { in: escopo } } : {}),
          },
          select: { id: true },
        });
        return {
          vendedorIds: vs.map((v) => v.id),
          semRecorte: escopo === null,
        };
      },
    );

    const c: Contexto = {
      empresaId,
      user,
      equipe,
      vendedorId: equipe ? null : dest.vendedorId,
      vendedorIds,
      semRecorte,
      periodo,
      coberturaDias,
      agora,
    };
    const lista: Cartao[] = [];
    const graficos: string[] = [];
    // A ordem do catálogo, não a do parâmetro gravado.
    for (const item of RESUMO_ITENS.filter((i) => envio.itens.includes(i))) {
      if (!vendedorIds.length) break;
      const onde = ONDE[item][equipe ? 'equipe' : 'vendedor'];
      try {
        const r = await comRepeticao(() => this.item(item, c));
        lista.push({ ...r.cartao, onde });
        if (r.grafico) graficos.push(r.grafico);
      } catch (e) {
        // Um indicador que falha não derruba o resto. O detalhe técnico vai
        // para o log, não para o e-mail.
        this.logger.warn(
          `Resumo de ${dest.nome}, item ${item}: ${(e as Error).message}`,
        );
        lista.push({
          rotulo: TITULO_ITEM[item],
          valor: '—',
          tom: 'neutro',
          detalhe: 'Não foi possível calcular agora.',
          onde,
        });
      }
    }

    const titulo = tituloDoPublico(dest.publico);
    const corpo = `
      <div style="font-size:22px;font-weight:800;color:${COR.texto};line-height:1.3">Olá, ${esc(primeiroNome(dest.nome))}!</div>
      <div style="font-size:14px;color:${COR.suave};margin-top:4px">
        ${esc(titulo.subtitulo)} · <strong style="color:${COR.texto}">${esc(periodo.rotulo)}</strong>
      </div>
      ${lista.length ? cartoes(lista) : `<div style="font-size:14px;margin-top:16px">Nenhum item escolhido para este resumo.</div>`}
      ${graficos.join('\n')}
      <div style="font-size:11px;color:${COR.suave};text-align:center;margin-top:18px;line-height:1.5">
        Resumo automático. O detalhe de cada número está no sistema, no caminho indicado em cada quadro.
      </div>`;
    return {
      assunto: `[RESUMO] ${titulo.assunto} — ${periodo.rotulo}`,
      ...(await this.envelope(
        empresaId,
        corpo,
        NOME_PERIODICIDADE[envio.periodicidade],
      )),
    };
  }

  /**
   * Cabeçalho e rodapé da empresa em volta do corpo, com o logo embutido.
   * Nenhum link no e-mail (decisão do usuário, 03/12/2026) — nem o do rodapé
   * padrão da plataforma: fica o texto, sai o <a>.
   */
  async envelope(
    empresaId: string,
    corpo: string,
    badge: string,
  ): Promise<{ html: string; anexos: AnexoEmail[] }> {
    const empresa = await buscarEmpresaDoEmail(this.prisma, empresaId);
    const logo = await carregarLogoEmail(empresa.logoUrl);
    const corCabecalho = await this.parametros.obterTexto(
      empresaId,
      'EMAIL_COR_CABECALHO',
    );
    const comLinks = layoutEmail(empresa, corpo, {
      corCabecalho: corCabecalho || empresa.bannerCor || '#0f172a',
      badgeTitulo: badge,
      temLogo: !!logo,
      painel: true,
    });
    return {
      html: comLinks.replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, '$1'),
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

  /**
   * Felicitação de aniversário (04/12/2026): todo usuário ativo com a data de
   * nascimento (06/12/2026), a do cadastro de Vendedores ou a do usuário. `{nome}` na mensagem vira o primeiro
   * nome; vazia, vai a mensagem padrão.
   */
  async montarAniversario(
    empresaId: string,
    dest: Aniversariante,
    mensagem: string,
  ): Promise<{ assunto: string; html: string; anexos: AnexoEmail[] }> {
    const empresa = await buscarEmpresaDoEmail(this.prisma, empresaId);
    const nome = primeiroNome(dest.nome);
    const texto = (
      mensagem.trim() ||
      `Hoje o dia é seu! Toda a equipe da ${empresa.nomeFantasia} deseja a você um aniversário cheio de alegria, saúde e conquistas.\n\nObrigado por fazer parte do nosso time. Parabéns!`
    ).replaceAll('{nome}', nome);
    const paragrafos = texto
      .split(/\n{2,}/)
      .map(
        (p) =>
          `<p style="font-size:15px;color:${COR.texto};line-height:1.6;margin:12px 0 0">${esc(p).replace(/\n/g, '<br>')}</p>`,
      )
      .join('');
    const corpo = `
      <div style="text-align:center;padding:8px 0 4px">
        <div style="font-size:48px;line-height:1">🎉</div>
        <div style="font-size:26px;font-weight:800;color:${COR.texto};line-height:1.3;margin-top:8px">Feliz aniversário, ${esc(nome)}!</div>
      </div>
      <div style="max-width:480px;margin:0 auto;text-align:center">${paragrafos}</div>`;
    return {
      assunto: `Feliz aniversário, ${nome}!`,
      ...(await this.envelope(empresaId, corpo, 'Feliz aniversário')),
    };
  }

  /**
   * Acompanhamento das metas (04/12/2026): no meio do mês e nos últimos dias
   * úteis. O vendedor vê a meta dele; supervisor e gerente, a equipe — o total
   * e a linha de cada vendedor. O mês vai dividido em semanas, com a execução
   * e a projeção de cada uma (`resumo-email-semanas.ts`). Só números internos, nenhum dado de cliente.
   */
  async montarMetas(
    empresaId: string,
    dest: Destinatario,
    agora = new Date(),
    // As partes que o perfil recebe (usuário, 17/12/2026); ausente = todas.
    itens: readonly MetasItem[] = METAS_ITENS,
  ): Promise<{ assunto: string; html: string; anexos: AnexoEmail[] }> {
    const tem = (i: MetasItem) => itens.includes(i);
    const hoje = diaLocal(agora);
    const [ano, mes] = hoje.split('-').map(Number);
    const equipe = dest.publico !== 'vendedor';
    const user = {
      id: dest.usuarioId,
      nome: dest.nome,
      isAdmin: dest.publico === 'diretoria',
      permissoes: [],
    } as unknown as AuthenticatedUser;
    const util = await this.prisma.withTenant(empresaId, (tx) =>
      carregarCalendarioUtil(tx, empresaId),
    );
    const diaUtil = (d: string) => util.util(d);
    const restam = diasUteisRestantes(hoje, diaUtil);
    const uteisMes = diasDoMes(hoje).filter(diaUtil);
    const passados = uteisMes.filter((d) => d < hoje).length;
    // Ritmo esperado: a fração dos dias úteis do mês que já passou.
    const ritmo = uteisMes.length
      ? Math.round((passados / uteisMes.length) * 1000) / 10
      : 0;

    const consulta = {
      mes,
      ano,
      ...(equipe || !dest.vendedorId ? {} : { vendedorId: dest.vendedorId }),
    };
    const d = await comRepeticao(() =>
      this.objetivos.dashboardGerencial(empresaId, user, consulta),
    );
    const vendas = await comRepeticao(() =>
      this.objetivos.vendasPorDia(empresaId, user, consulta),
    );
    const { realizado, objetivo } = d.resumo;
    const temMeta = objetivo > 0;
    const perc = temMeta ? Math.round((realizado / objetivo) * 1000) / 10 : 0;
    const falta = Math.max(0, objetivo - realizado);
    const porDia = restam > 0 ? falta / restam : falta;
    const tom = tomMeta(perc, ritmo, temMeta);
    const nomeMes = new Date(Date.UTC(ano, mes - 1, 15)).toLocaleDateString(
      'pt-BR',
      { month: 'long', year: 'numeric', timeZone: 'UTC' },
    );

    // O mês em semanas (pedido do usuário, 15/12/2026).
    const semanasMes = semanasDoMes(diasDoMes(hoje), diaUtil);
    const porDiaDe = (l: typeof vendas) => {
      const m = new Map<string, number>();
      for (const v of l) m.set(v.dia, (m.get(v.dia) ?? 0) + v.valor);
      return m;
    };
    const { semanas, projecao } = metasPorSemana(
      semanasMes,
      hoje,
      objetivo,
      porDiaDe(vendas),
    );
    const atual = semanas.findIndex((s) => s.situacao === 'andamento');
    const percDe = (valor: number, meta: number) =>
      meta > 0 ? Math.round((valor / meta) * 1000) / 10 : 0;

    const lista: Cartao[] = [];
    if (tem('meta'))
      lista.push({
        rotulo: equipe ? 'Meta da equipe' : 'Sua meta',
        valor: temMeta ? pctTxt(perc) : '—',
        tom,
        progresso: temMeta ? perc : undefined,
        detalhe: temMeta
          ? `${moedaCurta(realizado)} de ${moedaCurta(objetivo)} · esperado ${num(ritmo)}%`
          : 'sem meta cadastrada no mês',
      });
    if (tem('falta'))
      lista.push({
        rotulo: 'Falta vender',
        valor: temMeta ? (falta > 0 ? moedaCurta(falta) : 'Meta batida') : '—',
        tom: !temMeta ? 'neutro' : falta > 0 ? tom : 'bom',
        selo: temMeta && falta <= 0 ? 'Parabéns' : undefined,
        detalhe:
          temMeta && falta > 0
            ? restam > 0
              ? `${moedaCurta(porDia)} por dia útil · ${restam} ${restam === 1 ? 'dia útil' : 'dias úteis'} até o fim do mês`
              : 'último dia do mês'
            : undefined,
      });
    if (tem('semana') && atual >= 0) {
      const s = semanas[atual];
      const p = percDe(s.realizado, s.meta);
      // O esperado até ontem, só dentro da semana.
      const ritmoSemana =
        (s.uteis.filter((x) => x < hoje).length / Math.max(1, s.uteis.length)) *
        100;
      // Na segunda de manhã ainda não há ritmo a cobrar.
      const t = tomMeta(p, ritmoSemana, temMeta && ritmoSemana > 0);
      lista.push({
        rotulo: `${atual + 1}ª semana, ${periodoSemana(s)}`,
        valor: moedaCurta(s.realizado),
        tom: t,
        progresso: temMeta ? p : undefined,
        detalhe: temMeta
          ? `${pctTxt(p)} da meta de ${moedaCurta(s.meta)}`
          : undefined,
      });
    }
    if (tem('projecao'))
      lista.push({
        rotulo: 'Projeção do mês',
        valor: projecao === null ? '—' : moedaCurta(projecao),
        tom:
          projecao === null
            ? 'neutro'
            : tomMeta(percDe(projecao, objetivo), 100, temMeta),
        selo:
          projecao !== null && temMeta && projecao >= objetivo
            ? 'Bate a meta'
            : undefined,
        detalhe:
          projecao === null
            ? 'cedo para projetar'
            : temMeta
              ? `${pctTxt(percDe(projecao, objetivo))} da meta, pela média por dia útil`
              : 'pela média por dia útil',
      });

    const graficoSemanas = !tem('grafico')
      ? ''
      : graficoPares(
          'Execução por semana',
          semanas.map((s, i) => ({
            rotulo: `${i + 1}ª`,
            esperado: s.meta,
            coluna: {
              rotulo: '',
              valor: Math.max(0, s.realizado),
              projetado: Math.max(
                0,
                (s.projecao ?? 0) - Math.max(0, s.realizado),
              ),
              texto: moedaCurta(
                s.situacao === 'futura' ? (s.projecao ?? 0) : s.realizado,
              ),
              destaque: i === atual,
            },
          })),
          COR_VENDAS,
          { esperado: 'Meta', valor: 'Realizado', projetado: 'Projeção' },
        );
    const tabelaSemanas = !tem('semanas')
      ? ''
      : quadro(
          'Semana a semana, em R$',
          tabelaSimples(
            ['Semana', 'Meta', 'Realizado', '%', 'Projeção'],
            semanas.map((s, i) => {
              const p = percDe(s.realizado, s.meta);
              const projetado =
                s.projecao === null
                  ? '—'
                  : `${esc(semCifrao(s.projecao))}${temMeta ? `<br><span style="font-size:11px;color:${COR.suave}">${esc(pctTxt(Math.round(percDe(s.projecao, s.meta))))}</span>` : ''}`;
              return [
                `<span style="white-space:nowrap${i === atual ? ';font-weight:700' : ''}">${i + 1}ª <span style="font-size:11px;color:${COR.suave}">${periodoSemana(s)}</span></span>`,
                temMeta ? esc(semCifrao(s.meta)) : '—',
                s.situacao === 'futura' ? '—' : esc(semCifrao(s.realizado)),
                !temMeta || s.situacao === 'futura'
                  ? '—'
                  : s.situacao === 'encerrada'
                    ? chip(tomMeta(p, 100, true), pctTxt(p))
                    : esc(pctTxt(p)),
                // Semana encerrada não tem o que projetar: a coluna diria o mesmo.
                s.situacao === 'encerrada' ? '' : projetado,
              ];
            }),
          ),
          'Meta do mês repartida pelos dias úteis de cada semana. Projeção pela média vendida por dia útil até ontem.',
        );

    // A equipe: só quem tem meta ou venda no mês, do mais atrasado ao mais
    // adiantado. Vendedor inativo ou desligado não aparece (usuário,
    // 17/12/2026); a venda dele segue nos cartões, que são o total da equipe e
    // batem com o Dashboard Gerencial.
    const ativos = equipe
      ? new Set(
          (
            await this.prisma.withTenant(empresaId, (tx) =>
              tx.vendedor.findMany({
                where: {
                  empresaId,
                  deletedAt: null,
                  ativo: true,
                  desligado: false,
                },
                select: { id: true },
              }),
            )
          ).map((v) => v.id),
        )
      : new Set<string>();
    const linhas = equipe
      ? d.linhas
          .filter((l) => ativos.has(l.vendedorId))
          .filter((l) => l.objetivo > 0 || l.realizado > 0)
          .sort((a, b) => a.percRealizado - b.percRealizado)
      : [];
    const semanasDe = new Map(
      linhas.map((l) => [
        l.vendedorId,
        metasPorSemana(
          semanasMes,
          hoje,
          l.objetivo,
          porDiaDe(vendas.filter((v) => v.vendedorId === l.vendedorId)),
        ),
      ]),
    );
    const tabelaVendedores =
      tem('vendedores') && linhas.length
        ? quadro(
            'Por vendedor no mês, em R$',
            tabelaSimples(
              ['Vendedor', 'Meta', 'Realizado', '%', 'Projeção'],
              linhas.map((l) => {
                const p = semanasDe.get(l.vendedorId)?.projecao ?? null;
                return [
                  esc(l.nome),
                  l.objetivo > 0 ? esc(semCifrao(l.objetivo)) : '—',
                  esc(semCifrao(l.realizado)),
                  l.objetivo > 0
                    ? chip(
                        tomMeta(l.percRealizado, ritmo, true),
                        pctTxt(Math.round(l.percRealizado * 10) / 10),
                      )
                    : '—',
                  p === null
                    ? '—'
                    : l.objetivo > 0
                      ? esc(pctTxt(Math.round(percDe(p, l.objetivo))))
                      : esc(semCifrao(p)),
                ];
              }),
            ),
          )
        : '';
    const comMeta = linhas.filter((l) => l.objetivo > 0);
    const tabelaVendedorSemana =
      tem('vendedorSemana') && comMeta.length
        ? quadro(
            'Por vendedor e semana, % da meta da semana',
            tabelaSimples(
              ['Vendedor', ...semanas.map((_, i) => `${i + 1}ª`)],
              comMeta.map((l) => [
                esc(l.nome),
                ...(semanasDe.get(l.vendedorId)?.semanas ?? []).map((s) => {
                  const p = Math.round(
                    percDe(
                      s.situacao === 'futura' ? (s.projecao ?? 0) : s.realizado,
                      s.meta,
                    ),
                  );
                  if (s.situacao === 'encerrada')
                    return chip(tomMeta(p, 100, true), pctTxt(p));
                  if (s.situacao === 'andamento')
                    return `<strong>${esc(pctTxt(p))}</strong>`;
                  return s.projecao === null
                    ? '—'
                    : `<span style="color:${COR.suave}">~${esc(pctTxt(p))}</span>`;
                }),
              ]),
            ),
            'Em negrito, a semana em andamento. Com ~, a projeção das próximas.',
          )
        : '';

    const corpo = `
      <div style="font-size:22px;font-weight:800;color:${COR.texto};line-height:1.3">Olá, ${esc(primeiroNome(dest.nome))}!</div>
      <div style="font-size:14px;color:${COR.suave};margin-top:4px">
        ${equipe ? 'Metas da sua equipe' : 'Sua meta'} · <strong style="color:${COR.texto}">${esc(nomeMes)}</strong>
      </div>
      ${lista.length ? cartoes(lista) : ''}
      ${ladoALado([graficoSemanas, tabelaSemanas])}
      ${ladoALado([tabelaVendedores, tabelaVendedorSemana])}
      <div style="font-size:11px;color:${COR.suave};text-align:center;margin-top:18px;line-height:1.5">
        Acompanhamento automático das metas. O detalhe está no sistema, em
        <strong style="color:${COR.texto}">${equipe ? 'Gerencial > Dashboard Gerencial' : 'Comercial > Dashboard'}</strong>.
      </div>`;
    return {
      assunto: `[METAS] ${equipe ? 'Metas da equipe' : 'Sua meta'} — ${temMeta ? `${pctTxt(perc)} em ` : ''}${nomeMes}`,
      ...(await this.envelope(empresaId, corpo, 'Acompanhamento de metas')),
    };
  }

  private async item(item: ResumoItem, c: Contexto): Promise<Resultado> {
    switch (item) {
      case 'metas':
        return { cartao: await this.metas(c) };
      case 'evolucao':
        return this.evolucao(c);
      case 'cobertura':
        return { cartao: await this.cobertura(c) };
      case 'oportunidades':
        return { cartao: await this.oportunidades(c) };
      case 'risco':
        return { cartao: await this.risco(c) };
      case 'comodato':
        return { cartao: await this.comodato(c) };
      case 'leads':
        return { cartao: await this.leads(c) };
      case 'orcamentos':
        return { cartao: await this.orcamentos(c) };
      case 'atendimento':
        return { cartao: await this.atendimento(c) };
      case 'agenda':
        return { cartao: await this.agenda(c) };
    }
  }

  /** O total de quem recebe: a linha dele (vendedor) ou o total da equipe. */
  private total(
    r: { linhas: Record<string, unknown>[]; total: Record<string, unknown> },
    c: Contexto,
  ) {
    if (c.equipe) return r.total;
    return r.linhas.find((l) => l.vendedorId === c.vendedorId) ?? {};
  }

  private async metas(c: Contexto): Promise<Cartao> {
    const q = {
      mes: c.periodo.metaMes,
      ano: c.periodo.metaAno,
      ...(c.vendedorId ? { vendedorId: c.vendedorId } : {}),
    };
    const ritmo = Math.round(c.periodo.fracaoMes * 1000) / 10;
    const t = await this.objetivos.dashboard(c.empresaId, c.user, q);
    const temMeta = t.objetivoValor > 0;
    return {
      rotulo: TITULO_ITEM.metas,
      valor: temMeta ? pctTxt(t.percRealizado) : '—',
      tom: tomMeta(t.percRealizado, ritmo, temMeta),
      progresso: temMeta ? t.percRealizado : undefined,
      detalhe: temMeta
        ? `${moedaCurta(t.realizadoValor)} de ${moedaCurta(t.objetivoValor)}${c.periodo.fracaoMes < 1 ? ` · mês em ${num(ritmo)}%` : ''}`
        : 'sem meta cadastrada no mês',
    };
  }

  /** Cartão da venda do mês e o gráfico dos últimos 6 meses. */
  private async evolucao(c: Contexto): Promise<Resultado> {
    const ref = { ano: c.periodo.metaAno, mes: c.periodo.metaMes };
    const ant = somaMes(ref.ano, ref.mes, -1);
    const ini = somaMes(ref.ano, ref.mes, -5);
    const linhas = await this.prisma.withTenant(c.empresaId, (tx) =>
      vendasPorMes(
        tx,
        c.empresaId,
        c.semRecorte ? null : c.vendedorIds,
        new Date(Date.UTC(ini.ano, ini.mes - 1, 1)),
      ),
    );
    const valor = (ano: number, mes: number) =>
      linhas
        .filter((l) => l.ano === ano && l.mes === mes)
        .reduce((s, l) => s + l.valor, 0);
    const atual = valor(ref.ano, ref.mes);
    const anterior = valor(ant.ano, ant.mes);
    const parcial = c.periodo.fracaoMes < 1;
    // No começo do mês a projeção engana (R$ 6 mil em 2 dias viram R$ 100
    // mil): só projeta e compara a partir de 20% do mês.
    const projeta = parcial && c.periodo.fracaoMes >= 0.2;
    const cedo = parcial && !projeta;
    const projecao = projeta ? atual / c.periodo.fracaoMes : atual;
    const variacao =
      !cedo && anterior > 0
        ? Math.round(((projecao - anterior) / anterior) * 1000) / 10
        : null;
    const tom: Tom =
      variacao === null
        ? 'neutro'
        : variacao >= 0
          ? 'bom'
          : variacao >= -10
            ? 'atencao'
            : 'ruim';
    const sinal =
      variacao === null
        ? ''
        : `${variacao > 0 ? '+' : ''}${num(variacao)}% vs ${MESES[ant.mes - 1]}`;
    const meses = [-5, -4, -3, -2, -1, 0].map((d) =>
      somaMes(ref.ano, ref.mes, d),
    );
    const grafico = graficoColunas(
      'Vendas — últimos 6 meses',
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
                valor: 0,
                projetado: projecao,
                texto: moedaCurta(projecao),
              },
            ]
          : []),
      ],
      COR_VENDAS,
      parcial ? '* mês em andamento, até ontem.' : undefined,
    );
    return {
      grafico,
      cartao: {
        rotulo: projeta
          ? 'Projeção do mês'
          : parcial
            ? 'Vendas até ontem'
            : TITULO_ITEM.evolucao,
        valor: moedaCurta(projecao),
        tom,
        selo:
          variacao === null
            ? undefined
            : variacao >= 0
              ? 'Crescendo'
              : 'Caindo',
        detalhe: cedo
          ? `${MESES[ant.mes - 1]}: ${moedaCurta(anterior)} · cedo para projetar`
          : projeta
            ? `${moedaCurta(atual)} até ontem · ${sinal}`
            : sinal || `${MESES[ant.mes - 1]}: ${moedaCurta(anterior)}`,
      },
    };
  }

  private async cobertura(c: Contexto): Promise<Cartao> {
    const t = this.total(
      await this.acompanhamento.carteira(c.empresaId, c.user, c.coberturaDias),
      c,
    );
    const pct =
      t.pctCobertura === undefined ? null : (t.pctCobertura as number | null);
    return {
      rotulo: TITULO_ITEM.cobertura,
      valor: pctTxt(pct),
      tom: tomCobertura(pct),
      progresso: pct ?? 0,
      detalhe: `${num(t.cobertos)} de ${num(t.clientes)} clientes em ${c.coberturaDias} dias · ${num(t.contatados)} atendidos`,
    };
  }

  private historico(c: Contexto) {
    c.historico ??= this.prisma.withTenant(
      c.empresaId,
      (tx) =>
        historicoDaCarteira(tx, c.empresaId, c.vendedorIds, c.coberturaDias),
      { timeout: 60_000 },
    );
    return c.historico;
  }

  private async sinais(c: Contexto) {
    const s = [...sinaisPorVendedor(await this.historico(c), c.agora).values()];
    return s.reduce(
      (a, x) => ({
        oportunidades: a.oportunidades + x.oportunidades,
        potencial: a.potencial + x.potencial,
        risco: a.risco + x.risco,
        valorRisco: a.valorRisco + x.valorRisco,
      }),
      { oportunidades: 0, potencial: 0, risco: 0, valorRisco: 0 },
    );
  }

  private async oportunidades(c: Contexto): Promise<Cartao> {
    const s = await this.sinais(c);
    return {
      rotulo: TITULO_ITEM.oportunidades,
      valor: clientes(s.oportunidades),
      tom: s.oportunidades ? 'atencao' : 'neutro',
      selo: s.oportunidades ? 'Procurar' : undefined,
      detalhe: `potencial ${moedaCurta(s.potencial)} · na hora de comprar, sem atendimento`,
    };
  }

  private async risco(c: Contexto): Promise<Cartao> {
    const s = await this.sinais(c);
    return pendencia(
      {
        rotulo: TITULO_ITEM.risco,
        valor: clientes(s.risco),
        detalhe: `compravam ${moedaCurta(s.valorRisco)} por mês`,
      },
      s.risco,
    );
  }

  private async comodato(c: Contexto): Promise<Cartao> {
    // Só as contagens: o detalhe com nomes de clientes não vai por e-mail (LGPD).
    const t = this.total(
      await this.acompanhamento.comodato(c.empresaId, c.user),
      c,
    );
    const sem = n(t.semCompra);
    return pendencia(
      {
        rotulo: TITULO_ITEM.comodato,
        valor: clientes(sem),
        detalhe: `de ${num(t.comComodato)} com comodato · 30 dias sem compra`,
      },
      sem,
    );
  }

  private async leads(c: Contexto): Promise<Cartao> {
    const abertos = { in: ['novo' as const, 'em_atendimento' as const] };
    const de = c.periodo.mes?.de ?? c.periodo.de;
    const base = { empresaId: c.empresaId, vendedorId: { in: c.vendedorIds } };
    const [ab, atrasados, convertidos] = await this.prisma.withTenant(
      c.empresaId,
      (tx) =>
        Promise.all([
          tx.lead.count({ where: { ...base, situacao: abertos } }),
          tx.lead.count({
            where: {
              ...base,
              situacao: abertos,
              proximoPassoEm: { lt: c.agora },
            },
          }),
          tx.lead.count({
            where: { ...base, convertidoEm: { gte: de, lt: c.periodo.ate } },
          }),
        ]),
    );
    return pendencia(
      {
        rotulo: TITULO_ITEM.leads,
        valor: num(atrasados),
        detalhe: `${num(ab)} abertos · ${num(convertidos)} viraram cliente no mês`,
      },
      atrasados,
    );
  }

  private async orcamentos(c: Contexto): Promise<Cartao> {
    const dias = c.periodo.mes?.dias ?? c.periodo.dias;
    const t = this.total(
      await this.acompanhamento.orcamentos(c.empresaId, c.user, dias),
      c,
    );
    return {
      rotulo: TITULO_ITEM.orcamentos,
      valor: moedaCurta(n(t.valorAprovado)),
      tom: 'neutro',
      detalhe: `no mês · ${num(t.aprovado)} de ${num(t.total)} · conversão ${pctTxt(t.pctConversao)}`,
    };
  }

  private async atendimento(c: Contexto): Promise<Cartao> {
    const t = this.total(
      await this.acompanhamento.atendimento(
        c.empresaId,
        c.user,
        c.periodo.dias,
      ),
      c,
    );
    const media =
      t.mediaMin === undefined ? null : (t.mediaMin as number | null);
    return {
      rotulo: TITULO_ITEM.atendimento,
      valor: media === null ? '—' : `${num(media)} min`,
      tom: tomResposta(media),
      selo: media !== null && media <= 15 ? 'Rápido' : undefined,
      detalhe: `${num(t.conversas)} conversas · ${num(t.semResposta)} sem resposta`,
    };
  }

  private async agenda(c: Contexto): Promise<Cartao> {
    const base = {
      empresaId: c.empresaId,
      vendedorId: { in: c.vendedorIds },
      deletedAt: null,
      ativo: true,
      concluida: false,
      automatica: false,
    };
    const [atrasadas, proximas] = await this.prisma.withTenant(
      c.empresaId,
      (tx) =>
        Promise.all([
          tx.atividade.count({
            where: { ...base, dataVencimento: { lt: c.agora } },
          }),
          tx.atividade.count({
            where: {
              ...base,
              dataVencimento: {
                gte: c.agora,
                lt: new Date(c.agora.getTime() + 7 * DIA),
              },
            },
          }),
        ]),
    );
    return pendencia(
      {
        rotulo: TITULO_ITEM.agenda,
        valor: num(atrasadas),
        detalhe: `${num(proximas)} nos próximos 7 dias`,
      },
      atrasadas,
    );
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
