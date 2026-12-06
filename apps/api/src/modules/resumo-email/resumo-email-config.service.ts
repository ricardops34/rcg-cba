import { Injectable } from '@nestjs/common';
import {
  RESUMO_ITENS,
  type MetasEmailConfig,
  type ResumoEmailConfig,
  type ResumoItem,
  type ResumoPeriodicidade,
  type ResumoDestino,
  type ResumoPublico,
} from '@plataforma/contracts';
import {
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import { ParametrosService } from '../parametros/parametros.service';
import {
  HORARIO_TIMEZONE,
  momentoLocal,
} from '../../common/horario/horario-trabalho';

/** Nomes dos parâmetros (espelham a migration 20261204100000_resumo_email). */
export const P = {
  ativo: 'RESUMO_EMAIL_ATIVO',
  vendedor: 'RESUMO_VENDEDOR_ATIVO',
  supervisor: 'RESUMO_SUPERVISOR_ATIVO',
  gerente: 'RESUMO_GERENTE_ATIVO',
  diretoria: 'RESUMO_DIRETORIA_ATIVO',
  vendPeriodicidade: 'RESUMO_VENDEDOR_PERIODICIDADE',
  vendDia: 'RESUMO_VENDEDOR_DIA',
  vendItens: 'RESUMO_VENDEDOR_ITENS',
  eqPeriodicidade: 'RESUMO_EQUIPE_PERIODICIDADE',
  eqDia: 'RESUMO_EQUIPE_DIA',
  eqItens: 'RESUMO_EQUIPE_ITENS',
  hora: 'RESUMO_HORA',
  soDiasUteis: 'RESUMO_SO_DIAS_UTEIS',
  coberturaDias: 'RESUMO_COBERTURA_DIAS',
  // Migration 20261204210000_emails_aniversario_metas (04/12/2026).
  anivAtivo: 'RESUMO_ANIV_ATIVO',
  anivHora: 'RESUMO_ANIV_HORA',
  anivMensagem: 'RESUMO_ANIV_MENSAGEM',
  metasAtivo: 'RESUMO_METAS_ATIVO',
  metasHora: 'RESUMO_METAS_HORA',
  metasDiaMeio: 'RESUMO_METAS_DIA_MEIO',
  metasDiasFinais: 'RESUMO_METAS_DIAS_FINAIS',
} as const;

const DESCRICAO: Record<
  string,
  {
    tipo: 'texto' | 'numero' | 'booleano';
    tamanho: number | null;
    descricao: string;
  }
> = {
  [P.ativo]: {
    tipo: 'booleano',
    tamanho: null,
    descricao:
      'Envia o resumo comercial por e-mail (Administração > Resumo por e-mail)',
  },
  [P.vendedor]: {
    tipo: 'booleano',
    tamanho: null,
    descricao: 'Resumo por e-mail: envia ao vendedor o resumo da carteira dele',
  },
  [P.supervisor]: {
    tipo: 'booleano',
    tamanho: null,
    descricao: 'Resumo por e-mail: envia ao supervisor o resumo da equipe',
  },
  [P.gerente]: {
    tipo: 'booleano',
    tamanho: null,
    descricao: 'Resumo por e-mail: envia ao gerente o resumo da equipe',
  },
  [P.diretoria]: {
    tipo: 'booleano',
    tamanho: null,
    descricao:
      'Resumo por e-mail: envia o resumo da empresa a quem tem carteira completa e não é vendedor (diretoria)',
  },
  [P.vendPeriodicidade]: {
    tipo: 'texto',
    tamanho: 10,
    descricao: 'Resumo por e-mail do vendedor: diaria, semanal ou mensal',
  },
  [P.vendDia]: {
    tipo: 'numero',
    tamanho: null,
    descricao:
      'Resumo por e-mail do vendedor: dia da semana (1 = segunda ... 7 = domingo) ou do mês (1 a 28)',
  },
  [P.vendItens]: {
    tipo: 'texto',
    tamanho: 200,
    descricao:
      'Resumo por e-mail do vendedor: itens (metas, evolucao, cobertura, oportunidades, risco, comodato, leads, orcamentos, atendimento, agenda)',
  },
  [P.eqPeriodicidade]: {
    tipo: 'texto',
    tamanho: 10,
    descricao:
      'Resumo por e-mail da equipe (supervisor, gerente, diretoria): diaria, semanal ou mensal',
  },
  [P.eqDia]: {
    tipo: 'numero',
    tamanho: null,
    descricao:
      'Resumo por e-mail da equipe: dia da semana (1 = segunda ... 7 = domingo) ou do mês (1 a 28)',
  },
  [P.eqItens]: {
    tipo: 'texto',
    tamanho: 200,
    descricao:
      'Resumo por e-mail da equipe: itens (metas, evolucao, cobertura, oportunidades, risco, comodato, leads, orcamentos, atendimento, agenda)',
  },
  [P.hora]: {
    tipo: 'texto',
    tamanho: 5,
    descricao: 'Resumo por e-mail: hora do envio (HH:MM)',
  },
  [P.soDiasUteis]: {
    tipo: 'booleano',
    tamanho: null,
    descricao: 'Resumo por e-mail diário: não envia em fim de semana e feriado',
  },
  [P.coberturaDias]: {
    tipo: 'numero',
    tamanho: null,
    descricao: 'Resumo por e-mail: janela da cobertura de carteira, em dias',
  },
  [P.anivAtivo]: {
    tipo: 'booleano',
    tamanho: null,
    descricao:
      'E-mail de feliz aniversário a vendedor, supervisor e gerente (data do cadastro de Vendedores)',
  },
  [P.anivHora]: {
    tipo: 'texto',
    tamanho: 5,
    descricao: 'E-mail de aniversário: hora do envio no dia (HH:MM)',
  },
  [P.anivMensagem]: {
    tipo: 'texto',
    tamanho: 1000,
    descricao: 'E-mail de aniversário: mensagem (vazio usa a padrão)',
  },
  [P.metasAtivo]: {
    tipo: 'booleano',
    tamanho: null,
    descricao:
      'E-mail de acompanhamento das metas: vendedor (a dele) e supervisão (a equipe)',
  },
  [P.metasHora]: {
    tipo: 'texto',
    tamanho: 5,
    descricao: 'E-mail de acompanhamento das metas: hora do envio (HH:MM)',
  },
  [P.metasDiaMeio]: {
    tipo: 'numero',
    tamanho: null,
    descricao:
      'E-mail de acompanhamento das metas: dia do envio do meio do mês (vai no dia útil seguinte se cair em fim de semana ou feriado)',
  },
  [P.metasDiasFinais]: {
    tipo: 'numero',
    tamanho: null,
    descricao:
      'E-mail de acompanhamento das metas: envio diário nos N últimos dias úteis do mês',
  },
};

const HORA_OK = /^([01]\d|2[0-3]):[0-5]\d$/;
const horaOu = (v: string | null, padrao: string) =>
  v && HORA_OK.test(v) ? v : padrao;

const periodicidade = (v: string | null, padrao: ResumoPeriodicidade) =>
  v === 'diaria' || v === 'semanal' || v === 'mensal' ? v : padrao;
const itens = (v: string | null, padrao: ResumoItem[]) =>
  v == null
    ? padrao
    : v
        .split(',')
        .map((x) => x.trim())
        .filter((x): x is ResumoItem =>
          (RESUMO_ITENS as readonly string[]).includes(x),
        );

/** Quem recebe e o que é dele: a pessoa, o público e o vendedor (se houver). */
export interface Destinatario {
  publico: ResumoPublico;
  usuarioId: string;
  nome: string;
  email: string | null;
  vendedorId: string | null;
  /** "MM-DD" do cadastro de Vendedores; sem ela, a do usuário. null sem data. */
  aniversario: string | null;
}

/**
 * Quem recebe a felicitação de aniversário: um destinatário do resumo ou,
 * `publico: 'usuario'`, outro usuário ativo da empresa (06/12/2026).
 */
export type Aniversariante = Omit<Destinatario, 'publico'> & {
  publico: ResumoDestino;
};

/** É destinatário do resumo (e das metas), não só do aniversário? */
export const ehDestinatario = (d: Aniversariante): d is Destinatario =>
  d.publico !== 'usuario';

/** "MM-DD" de uma data de nascimento (gravada à meia-noite UTC). */
const mesDia = (d: Date | null | undefined) =>
  d ? d.toISOString().slice(5, 10) : null;

/** Deslocamento do fuso da operação num instante ("-04:00"). */
export function offsetLocal(d: Date) {
  return (
    new Intl.DateTimeFormat('en-US', {
      timeZone: HORARIO_TIMEZONE,
      timeZoneName: 'longOffset',
    })
      .formatToParts(d)
      .find((x) => x.type === 'timeZoneName')
      ?.value.replace('GMT', '') || 'Z'
  );
}

/** Dia local "AAAA-MM-DD" de um instante. */
export const diaLocal = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: HORARIO_TIMEZONE }).format(d);

/** Dias "AAAA-MM-DD" do mês de um dia, do 1º ao último. */
export function diasDoMes(dia: string): string[] {
  const [a, m] = dia.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return Array.from(
    { length: ultimo },
    (_, i) => `${dia.slice(0, 8)}${String(i + 1).padStart(2, '0')}`,
  );
}

/**
 * Dias do mês em que vai o acompanhamento das metas (decisão de 04/12/2026):
 * o `diaMeio` (ou o dia útil seguinte, se cair em fim de semana ou feriado) e
 * os `diasFinais` últimos dias úteis.
 */
export function diasDasMetas(
  dia: string,
  diaMeio: number,
  diasFinais: number,
  diaUtil: (dia: string) => boolean,
): Set<string> {
  const uteis = diasDoMes(dia).filter(diaUtil);
  const meio = uteis.find((d) => Number(d.slice(8, 10)) >= diaMeio);
  return new Set([...(meio ? [meio] : []), ...uteis.slice(-diasFinais)]);
}

/** Dias úteis de `dia` (inclusive) até o fim do mês. */
export function diasUteisRestantes(
  dia: string,
  diaUtil: (dia: string) => boolean,
): number {
  return diasDoMes(dia).filter((d) => d >= dia && diaUtil(d)).length;
}

/** É aniversário hoje? 29/02 é lembrado em 28/02 nos anos não bissextos. */
export function ehAniversario(aniversario: string | null, dia: string) {
  if (!aniversario) return false;
  const mmdd = dia.slice(5, 10);
  if (aniversario === mmdd) return true;
  if (aniversario !== '02-29' || mmdd !== '02-28') return false;
  const ano = Number(dia.slice(0, 4));
  return !(ano % 4 === 0 && (ano % 100 !== 0 || ano % 400 === 0));
}

/**
 * Configuração do resumo por e-mail: parâmetros da empresa, lidos e gravados
 * por esta tela (e visíveis também em Administração > Parâmetros).
 */
@Injectable()
export class ResumoEmailConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  async ler(empresaId: string): Promise<ResumoEmailConfig> {
    const b = (p: string, d: boolean) =>
      this.parametros.obterBoolean(empresaId, p, d);
    const t = (p: string) => this.parametros.obterTexto(empresaId, p);
    const n = (p: string, d: number) =>
      this.parametros.obterNumero(empresaId, p, d);
    const hora = (await t(P.hora)) ?? '07:00';
    return {
      ativo: await b(P.ativo, false),
      publicos: {
        vendedor: await b(P.vendedor, true),
        supervisor: await b(P.supervisor, true),
        gerente: await b(P.gerente, true),
        diretoria: await b(P.diretoria, false),
      },
      vendedor: {
        periodicidade: periodicidade(await t(P.vendPeriodicidade), 'semanal'),
        dia: Math.min(28, Math.max(1, await n(P.vendDia, 1))),
        itens: itens(await t(P.vendItens), [
          'metas',
          'cobertura',
          'leads',
          'orcamentos',
          'agenda',
        ]),
      },
      equipe: {
        periodicidade: periodicidade(await t(P.eqPeriodicidade), 'semanal'),
        dia: Math.min(28, Math.max(1, await n(P.eqDia, 1))),
        itens: itens(await t(P.eqItens), [
          'metas',
          'cobertura',
          'leads',
          'orcamentos',
          'atendimento',
        ]),
      },
      hora: /^([01]\d|2[0-3]):[0-5]\d$/.test(hora) ? hora : '07:00',
      soDiasUteis: await b(P.soDiasUteis, true),
      coberturaDias: Math.min(365, Math.max(7, await n(P.coberturaDias, 30))),
      aniversario: {
        ativo: await b(P.anivAtivo, false),
        hora: horaOu(await t(P.anivHora), '08:00'),
        mensagem: ((await t(P.anivMensagem)) ?? '').slice(0, 1000),
      },
      metas: {
        ativo: await b(P.metasAtivo, false),
        hora: horaOu(await t(P.metasHora), '08:00'),
        diaMeio: Math.min(28, Math.max(1, await n(P.metasDiaMeio, 15))),
        diasFinais: Math.min(10, Math.max(1, await n(P.metasDiasFinais, 5))),
      },
    };
  }

  /** Grava os parâmetros (cria a linha que faltar, como a migration). */
  async salvar(empresaId: string, c: ResumoEmailConfig, usuarioId: string) {
    const valores: Record<string, string> = {
      [P.ativo]: String(c.ativo),
      [P.vendedor]: String(c.publicos.vendedor),
      [P.supervisor]: String(c.publicos.supervisor),
      [P.gerente]: String(c.publicos.gerente),
      [P.diretoria]: String(c.publicos.diretoria),
      [P.vendPeriodicidade]: c.vendedor.periodicidade,
      [P.vendDia]: String(c.vendedor.dia),
      [P.vendItens]: c.vendedor.itens.join(','),
      [P.eqPeriodicidade]: c.equipe.periodicidade,
      [P.eqDia]: String(c.equipe.dia),
      [P.eqItens]: c.equipe.itens.join(','),
      [P.hora]: c.hora,
      [P.soDiasUteis]: String(c.soDiasUteis),
      [P.coberturaDias]: String(c.coberturaDias),
      [P.anivAtivo]: String(c.aniversario.ativo),
      [P.anivHora]: c.aniversario.hora,
      [P.anivMensagem]: c.aniversario.mensagem.trim(),
      [P.metasAtivo]: String(c.metas.ativo),
      [P.metasHora]: c.metas.hora,
      [P.metasDiaMeio]: String(c.metas.diaMeio),
      [P.metasDiasFinais]: String(c.metas.diasFinais),
    };
    await this.prisma.withTenant(empresaId, async (tx) => {
      for (const [parametro, conteudo] of Object.entries(valores)) {
        const d = DESCRICAO[parametro];
        await tx.parametroEmpresa.upsert({
          where: { empresaId_parametro: { empresaId, parametro } },
          create: {
            empresaId,
            parametro,
            tipo: d.tipo,
            tamanho: d.tamanho,
            conteudo,
            descricao: d.descricao,
            ativo: true,
            createdBy: usuarioId,
          },
          update: { conteudo, updatedBy: usuarioId },
        });
      }
    });
    return this.ler(empresaId);
  }

  /**
   * Quem recebe, por público (decisão do usuário, 03/12/2026):
   *
   * - supervisor/gerente pelo **perfil** do usuário; sem esses perfis, quem tem
   *   equipe abaixo é supervisor, e quem tem supervisores abaixo, gerente;
   * - vendedor: cadastro de vendedor sem ninguém abaixo;
   * - diretoria: carteira completa (ou administrador da empresa) sem cadastro
   *   de vendedor.
   *
   * E-mail: o do cadastro de vendedor; vazio, o do usuário (03/12/2026).
   */
  async destinatarios(
    tx: TenantTx,
    empresaId: string,
  ): Promise<Destinatario[]> {
    const vendedores = await tx.vendedor.findMany({
      where: {
        empresaId,
        deletedAt: null,
        ativo: true,
        desligado: false,
        usuarioId: { not: null },
        // Vínculo vazio é a maioria: `NOT sistema` sozinho os descartaria (NULL).
        OR: [{ vinculo: null }, { vinculo: { not: 'sistema' } }],
      },
      select: {
        id: true,
        nome: true,
        email: true,
        superiorId: true,
        usuarioId: true,
        dataNascimento: true,
      },
    });
    const todos = await tx.vendedor.findMany({
      where: { empresaId, deletedAt: null, ativo: true },
      select: { id: true, superiorId: true },
    });
    const filhos = new Map<string, string[]>();
    for (const v of todos)
      if (v.superiorId)
        filhos.set(v.superiorId, [...(filhos.get(v.superiorId) ?? []), v.id]);

    const usuarios = await tx.usuario.findMany({
      where: { id: { in: vendedores.map((v) => v.usuarioId!) }, ativo: true },
      select: {
        id: true,
        nome: true,
        email: true,
        dataNascimento: true,
        perfil: { select: { nome: true } },
      },
    });
    const porUsuario = new Map(usuarios.map((u) => [u.id, u]));

    const lista: Destinatario[] = [];
    for (const v of vendedores) {
      const u = porUsuario.get(v.usuarioId!);
      if (!u) continue;
      const abaixo = filhos.get(v.id) ?? [];
      const perfil = u.perfil?.nome?.toLowerCase() ?? '';
      const publico: ResumoPublico = perfil.includes('gerente')
        ? 'gerente'
        : perfil.includes('supervisor')
          ? 'supervisor'
          : abaixo.length
            ? abaixo.some((f) => filhos.has(f))
              ? 'gerente'
              : 'supervisor'
            : 'vendedor';
      lista.push({
        publico,
        usuarioId: u.id,
        nome: v.nome,
        email: v.email?.trim() || u.email?.trim() || null,
        vendedorId: v.id,
        // @db.Date chega à meia-noite UTC: mês e dia pelo UTC.
        aniversario: mesDia(v.dataNascimento) ?? mesDia(u.dataNascimento),
      });
    }

    const comVendedor = new Set(lista.map((d) => d.usuarioId));
    const diretoria = await tx.usuarioEmpresa.findMany({
      where: {
        empresaId,
        ativo: true,
        usuario: {
          ativo: true,
          perfil: {
            administraPlataforma: false,
            OR: [{ carteiraCompleta: true }, { sistemaBase: true }],
          },
        },
      },
      select: {
        usuario: {
          select: { id: true, nome: true, email: true, dataNascimento: true },
        },
      },
    });
    for (const d of diretoria)
      if (!comVendedor.has(d.usuario.id))
        lista.push({
          publico: 'diretoria',
          usuarioId: d.usuario.id,
          nome: d.usuario.nome,
          email: d.usuario.email?.trim() || null,
          vendedorId: null,
          aniversario: mesDia(d.usuario.dataNascimento),
        });
    return lista.sort((a, b) => a.nome.localeCompare(b.nome));
  }

  /**
   * Quem recebe a felicitação de aniversário (decisão de 06/12/2026): todo
   * usuário ativo da empresa com a data de nascimento informada, **uma vez por
   * pessoa**. Quem já recebe o resumo vai com o público de lá (e a data do
   * cadastro de Vendedores, se houver); os demais, como `usuario`. Fora o
   * perfil de suporte da plataforma, que não é gente da empresa.
   */
  async aniversariantes(
    tx: TenantTx,
    empresaId: string,
    destinatarios?: Destinatario[],
  ): Promise<Aniversariante[]> {
    const lista = destinatarios ?? (await this.destinatarios(tx, empresaId));
    const porPessoa = new Map<string, Aniversariante>();
    for (const d of lista)
      if (d.aniversario && !porPessoa.has(d.usuarioId))
        porPessoa.set(d.usuarioId, d);
    const vinculos = await tx.usuarioEmpresa.findMany({
      where: {
        empresaId,
        ativo: true,
        deletedAt: null,
        usuario: {
          ativo: true,
          deletedAt: null,
          dataNascimento: { not: null },
          perfil: { administraPlataforma: false },
        },
      },
      select: {
        usuario: {
          select: { id: true, nome: true, email: true, dataNascimento: true },
        },
      },
    });
    const jaNaLista = new Set(lista.map((d) => d.usuarioId));
    for (const { usuario: u } of vinculos)
      if (!jaNaLista.has(u.id) && !porPessoa.has(u.id))
        porPessoa.set(u.id, {
          publico: 'usuario',
          usuarioId: u.id,
          nome: u.nome,
          email: u.email?.trim() || null,
          vendedorId: null,
          aniversario: mesDia(u.dataNascimento),
        });
    return [...porPessoa.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  }

  /**
   * O período que vence agora para uma periodicidade, ou `null` se hoje não é
   * dia de envio (ou ainda não deu a hora). A chave do período é o que impede
   * mandar duas vezes.
   */
  periodoDevido(
    envio: { periodicidade: ResumoPeriodicidade; dia: number },
    hora: string,
    agora: Date,
    diaUtil: (dia: string) => boolean,
    soDiasUteis: boolean,
  ): string | null {
    const local = momentoLocal(agora);
    if (local.hora < hora) return null;
    const hoje = diaLocal(agora);
    if (envio.periodicidade === 'diaria')
      return !soDiasUteis || diaUtil(hoje) ? hoje : null;
    if (envio.periodicidade === 'semanal') {
      const diaSemana = local.diaSemana === 0 ? 7 : local.diaSemana;
      return diaSemana === envio.dia ? `S${hoje}` : null;
    }
    return Number(hoje.slice(8, 10)) === envio.dia
      ? `M${hoje.slice(0, 7)}`
      : null;
  }

  /** Próximo envio previsto (texto para a tela), procurando nos próximos 62 dias. */
  proximo(
    envio: { periodicidade: ResumoPeriodicidade; dia: number },
    hora: string,
    agora: Date,
    diaUtil: (dia: string) => boolean,
    soDiasUteis: boolean,
  ): string | null {
    const [hh, mm] = hora.split(':').map(Number);
    for (let i = 0; i < 62; i++) {
      const d = new Date(agora.getTime() + i * 86_400_000);
      const dia = diaLocal(d);
      const quando = new Date(
        `${dia}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00${offsetLocal(d)}`,
      );
      if (quando < agora) continue;
      if (this.periodoDevido(envio, hora, quando, diaUtil, soDiasUteis))
        return quando.toISOString();
    }
    return null;
  }

  /** Chave do acompanhamento das metas que vence agora (`MT2026-12-15`), ou null. */
  metasDevido(
    metas: MetasEmailConfig,
    agora: Date,
    diaUtil: (dia: string) => boolean,
  ): string | null {
    if (momentoLocal(agora).hora < metas.hora) return null;
    const hoje = diaLocal(agora);
    return diasDasMetas(hoje, metas.diaMeio, metas.diasFinais, diaUtil).has(
      hoje,
    )
      ? `MT${hoje}`
      : null;
  }

  /** Próximo acompanhamento das metas (texto para a tela), nos próximos 62 dias. */
  proximoMetas(
    metas: MetasEmailConfig,
    agora: Date,
    diaUtil: (dia: string) => boolean,
  ): string | null {
    for (let i = 0; i < 62; i++) {
      const d = new Date(agora.getTime() + i * 86_400_000);
      const quando = new Date(
        `${diaLocal(d)}T${metas.hora}:00${offsetLocal(d)}`,
      );
      if (quando < agora) continue;
      if (this.metasDevido(metas, quando, diaUtil)) return quando.toISOString();
    }
    return null;
  }
}
