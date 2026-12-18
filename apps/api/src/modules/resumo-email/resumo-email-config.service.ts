import { Injectable } from '@nestjs/common';
import {
  METAS_ITENS,
  RESUMO_ITENS,
  type MetasItem,
  type CentralEmailConfig,
  type CentralEmailTipo,
  type FretesEmailConfig,
  type MetasEmailConfig,
  type ResumoEmailConfig,
  type ResumoItem,
  type ResumoPeriodicidade,
  type ResumoDestino,
  type ResumoPublico,
  type UsuarioHorario,
} from '@plataforma/contracts';
import {
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import {
  SELECT_ANIVERSARIO,
  mesDiaDe,
} from '../../common/usuarios/aniversario';
import { carregarCalendarioUtil } from '../../common/horario/calendario-util';
import { carregarHorarioEmpresa } from '../../common/horario/horario-empresa';
import { ParametrosService } from '../parametros/parametros.service';
import {
  HORARIO_TIMEZONE,
  momentoLocal,
} from '../../common/horario/horario-trabalho';
import { semanasDoMes } from './resumo-email-semanas';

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
  // Migration 20261218160000_resumo_email_por_perfil (17/12/2026): cada tipo
  // de perfil da equipe com a sua configuração (antes, RESUMO_EQUIPE_*).
  supPeriodicidade: 'RESUMO_SUPERVISOR_PERIODICIDADE',
  supDia: 'RESUMO_SUPERVISOR_DIA',
  supItens: 'RESUMO_SUPERVISOR_ITENS',
  gerPeriodicidade: 'RESUMO_GERENTE_PERIODICIDADE',
  gerDia: 'RESUMO_GERENTE_DIA',
  gerItens: 'RESUMO_GERENTE_ITENS',
  dirPeriodicidade: 'RESUMO_DIRETORIA_PERIODICIDADE',
  dirDia: 'RESUMO_DIRETORIA_DIA',
  dirItens: 'RESUMO_DIRETORIA_ITENS',
  hora: 'RESUMO_HORA',
  coberturaDias: 'RESUMO_COBERTURA_DIAS',
  // Migration 20261204210000_emails_aniversario_metas (04/12/2026).
  anivAtivo: 'RESUMO_ANIV_ATIVO',
  anivHora: 'RESUMO_ANIV_HORA',
  anivMensagem: 'RESUMO_ANIV_MENSAGEM',
  metasAtivo: 'RESUMO_METAS_ATIVO',
  metasHora: 'RESUMO_METAS_HORA',
  metasDiaMeio: 'RESUMO_METAS_DIA_MEIO',
  metasDiasFinais: 'RESUMO_METAS_DIAS_FINAIS',
  // Migration 20261218170000_metas_email_por_perfil (17/12/2026): quem recebe
  // e quais partes, por tipo de perfil.
  metasVendAtivo: 'RESUMO_METAS_VENDEDOR_ATIVO',
  metasVendItens: 'RESUMO_METAS_VENDEDOR_ITENS',
  metasSupAtivo: 'RESUMO_METAS_SUPERVISOR_ATIVO',
  metasSupItens: 'RESUMO_METAS_SUPERVISOR_ITENS',
  metasGerAtivo: 'RESUMO_METAS_GERENTE_ATIVO',
  metasGerItens: 'RESUMO_METAS_GERENTE_ITENS',
  metasDirAtivo: 'RESUMO_METAS_DIRETORIA_ATIVO',
  metasDirItens: 'RESUMO_METAS_DIRETORIA_ITENS',
  // Migration 20261215180000_resumo_email_central (15/12/2026).
  centralAtivo: 'RESUMO_CENTRAL_ATIVO',
  centralMensal: 'RESUMO_CENTRAL_MENSAL_ATIVO',
  centralHora: 'RESUMO_CENTRAL_HORA',
  centralUsuarios: 'RESUMO_CENTRAL_USUARIOS',
  // Migration 20261217120000_central_email_por_tipo (16/12/2026).
  centralNfe: 'RESUMO_CENTRAL_USUARIOS_NFE',
  centralCte: 'RESUMO_CENTRAL_USUARIOS_CTE',
  centralNfse: 'RESUMO_CENTRAL_USUARIOS_NFSE',
  // Migration 20261217230000_documento_cancelado_aviso (17/12/2026).
  canceladasAtivo: 'RESUMO_CENTRAL_CANCELADAS_ATIVO',
  canceladasUsuarios: 'RESUMO_CENTRAL_USUARIOS_CANCELADAS',
  // Migration 20261215240000_resumo_email_fretes (15/12/2026).
  fretesAtivo: 'RESUMO_FRETES_ATIVO',
  fretesHora: 'RESUMO_FRETES_HORA',
  fretesUsuarios: 'RESUMO_FRETES_USUARIOS',
  // Migration 20261217150000_resumo_email_historico_leitura (16/12/2026). Só se
  // altera em Administração > Parâmetros, como o EMAIL_ABERTURA_EQUIPE.
  historicoMeses: 'RESUMO_HISTORICO_MESES',
} as const;

/** Descrições dos três parâmetros do envio de um tipo de perfil da equipe. */
function descricoesDoEnvio(
  quem: string,
  periodicidade: string,
  dia: string,
  itensP: string,
) {
  return {
    [periodicidade]: {
      tipo: 'texto' as const,
      tamanho: 10,
      descricao: `Resumo por e-mail ${quem}: diaria, semanal ou mensal`,
    },
    [dia]: {
      tipo: 'numero' as const,
      tamanho: null,
      descricao: `Resumo por e-mail ${quem}: dia da semana (1 = segunda ... 5 = sexta) ou do mês (1 a 28)`,
    },
    [itensP]: {
      tipo: 'texto' as const,
      tamanho: 200,
      descricao: `Resumo por e-mail ${quem}: itens (metas, evolucao, cobertura, oportunidades, risco, comodato, leads, orcamentos, atendimento, agenda)`,
    },
  };
}

/** Descrições do liga/desliga e dos itens do e-mail de metas de um perfil. */
function descricoesMetas(quem: string, ativo: string, itensP: string) {
  return {
    [ativo]: {
      tipo: 'booleano' as const,
      tamanho: null,
      descricao: `E-mail de acompanhamento das metas: envia ${quem}`,
    },
    [itensP]: {
      tipo: 'texto' as const,
      tamanho: 200,
      descricao: `E-mail de acompanhamento das metas ${quem}: itens (meta, falta, semana, projecao, grafico, semanas, vendedores, vendedorSemana)`,
    },
  };
}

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
      'Envia o resumo comercial por e-mail (Administração > E-mail, Envios automáticos)',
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
      'Resumo por e-mail do vendedor: dia da semana (1 = segunda ... 5 = sexta) ou do mês (1 a 28)',
  },
  [P.vendItens]: {
    tipo: 'texto',
    tamanho: 200,
    descricao:
      'Resumo por e-mail do vendedor: itens (metas, evolucao, cobertura, oportunidades, risco, comodato, leads, orcamentos, atendimento, agenda)',
  },
  ...descricoesDoEnvio(
    'do supervisor',
    P.supPeriodicidade,
    P.supDia,
    P.supItens,
  ),
  ...descricoesDoEnvio('do gerente', P.gerPeriodicidade, P.gerDia, P.gerItens),
  ...descricoesDoEnvio(
    'da diretoria',
    P.dirPeriodicidade,
    P.dirDia,
    P.dirItens,
  ),
  [P.hora]: {
    tipo: 'texto',
    tamanho: 5,
    descricao: 'Resumo por e-mail: hora do envio (HH:MM)',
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
  ...descricoesMetas('do vendedor', P.metasVendAtivo, P.metasVendItens),
  ...descricoesMetas('do supervisor', P.metasSupAtivo, P.metasSupItens),
  ...descricoesMetas('do gerente', P.metasGerAtivo, P.metasGerItens),
  ...descricoesMetas('da diretoria', P.metasDirAtivo, P.metasDirItens),
  [P.metasDiasFinais]: {
    tipo: 'numero',
    tamanho: null,
    descricao:
      'E-mail de acompanhamento das metas: envio diário nos N últimos dias úteis do mês',
  },
  [P.centralAtivo]: {
    tipo: 'booleano',
    tamanho: null,
    descricao:
      'E-mail da Central de Notas: NF-e, CT-e e NFS-e recebidos desde o último dia útil, um e-mail por tipo, com o impresso e o XML',
  },
  [P.centralMensal]: {
    tipo: 'booleano',
    tamanho: null,
    descricao:
      'E-mail da Central de Notas: no primeiro dia útil do mês, os documentos do mês anterior sem lançamento no ERP',
  },
  [P.centralHora]: {
    tipo: 'texto',
    tamanho: 5,
    descricao: 'E-mail da Central de Notas: hora do envio (HH:MM)',
  },
  [P.centralUsuarios]: {
    tipo: 'texto',
    tamanho: null,
    descricao:
      'E-mail mensal da Central de Notas (sem lançamento no ERP): quem recebe (escolha em Administração > E-mail, Envios automáticos)',
  },
  [P.centralNfe]: {
    tipo: 'texto',
    tamanho: null,
    descricao:
      'E-mail da Central de Notas: quem recebe o das NF-e (escolha em Administração > E-mail, Envios automáticos)',
  },
  [P.centralCte]: {
    tipo: 'texto',
    tamanho: null,
    descricao:
      'E-mail da Central de Notas: quem recebe o dos CT-e (escolha em Administração > E-mail, Envios automáticos)',
  },
  [P.centralNfse]: {
    tipo: 'texto',
    tamanho: null,
    descricao:
      'E-mail da Central de Notas: quem recebe o das NFS-e (escolha em Administração > E-mail, Envios automáticos)',
  },
  [P.canceladasAtivo]: {
    tipo: 'booleano',
    tamanho: null,
    descricao:
      'Central de Notas: avisa no sino e por e-mail o documento cancelado na SEFAZ que já foi ao ERP, e repete por dia útil enquanto estiver classificado',
  },
  [P.canceladasUsuarios]: {
    tipo: 'texto',
    tamanho: null,
    descricao:
      'Central de Notas: quem é avisado do documento cancelado já enviado ao ERP (escolha em Administração > E-mail, Envios automáticos)',
  },
  [P.fretesAtivo]: {
    tipo: 'booleano',
    tamanho: null,
    descricao:
      'E-mail de fretes: notas em atraso ou com ocorrência na transportadora',
  },
  [P.fretesHora]: {
    tipo: 'texto',
    tamanho: 5,
    descricao: 'E-mail de fretes: hora do envio (HH:MM)',
  },
  [P.fretesUsuarios]: {
    tipo: 'texto',
    tamanho: null,
    descricao:
      'E-mail de fretes: quem recebe (escolha em Administração > E-mail, Envios automáticos)',
  },
};

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
/** Só o que é id: o parâmetro também pode ser editado à mão. */
const lerIds = (v: string | null | undefined) =>
  (v ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter((x) => UUID.test(x));
const HORA_OK = /^([01]\d|2[0-3]):[0-5]\d$/;
const horaOu = (v: string | null, padrao: string) =>
  v && HORA_OK.test(v) ? v : padrao;

/** Dia do envio: no semanal, sábado e domingo (valor antigo) viram segunda. */
const diaDoEnvio = (p: ResumoPeriodicidade, dia: number) =>
  p === 'semanal' && dia > 5 ? 1 : Math.min(28, Math.max(1, dia));

const periodicidade = (v: string | null, padrao: ResumoPeriodicidade) =>
  v === 'diaria' || v === 'semanal' || v === 'mensal' ? v : padrao;
/** Itens do e-mail de metas gravados no parâmetro; ausente = todos. */
const itensMetas = (v: string | null): MetasItem[] =>
  v == null
    ? [...METAS_ITENS]
    : v
        .split(',')
        .map((x) => x.trim())
        .filter((x): x is MetasItem =>
          (METAS_ITENS as readonly string[]).includes(x),
        );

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
 * toda semana, no primeiro dia útil dela (pedido do usuário, 15/12/2026) — menos
 * a primeira do mês, que ainda não tem venda para mostrar —, o `diaMeio` (ou o dia útil seguinte, se cair em fim de semana ou feriado) e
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
  const semanas = semanasDoMes(diasDoMes(dia), diaUtil).slice(1);
  return new Set([
    ...semanas.map((s) => s.uteis[0]),
    ...(meio ? [meio] : []),
    ...uteis.slice(-diasFinais),
  ]);
}

/** Folga antes do fechamento, para dar tempo de enviar a todos. */
const FOLGA_MIN = 60;

/**
 * Nada sai retroativo (usuário, 16/12/2026): quem perdeu a hora — e-mail ligado
 * depois dela, sistema fora do ar — espera o próximo envio previsto. A folga é
 * só para a varredura, que passa de tempos em tempos, e para uma reinicialização.
 */
export const JANELA_MIN = 30;

/** `hora` está entre `marcada` e a folga dela? */
export const dentroDaJanela = (hora: string, marcada: string) =>
  hora >= marcada && hora < menosMinutos(marcada, -JANELA_MIN);

/**
 * O que liga, agenda ou escolhe quem recebe cada e-mail. Mudou depois da hora
 * de hoje, o primeiro envio é o próximo (usuário, 16/12/2026). Itens e texto
 * ficam de fora: mudá-los não é ligar o envio.
 */
const AGENDAMENTO = {
  resumo: [
    P.ativo,
    P.vendedor,
    P.supervisor,
    P.gerente,
    P.diretoria,
    P.vendPeriodicidade,
    P.vendDia,
    P.supPeriodicidade,
    P.supDia,
    P.gerPeriodicidade,
    P.gerDia,
    P.dirPeriodicidade,
    P.dirDia,
    P.hora,
  ],
  aniversario: [P.anivAtivo, P.anivHora],
  metas: [
    P.metasAtivo,
    P.metasHora,
    P.metasDiaMeio,
    P.metasDiasFinais,
    P.metasVendAtivo,
    P.metasSupAtivo,
    P.metasGerAtivo,
    P.metasDirAtivo,
  ],
  central_nfe: [P.centralAtivo, P.centralHora, P.centralNfe],
  central_cte: [P.centralAtivo, P.centralHora, P.centralCte],
  central_nfse: [P.centralAtivo, P.centralHora, P.centralNfse],
  central_mensal: [P.centralMensal, P.centralHora, P.centralUsuarios],
  central_cancelada: [P.canceladasAtivo, P.centralHora, P.canceladasUsuarios],
  fretes: [P.fretesAtivo, P.fretesHora, P.fretesUsuarios],
} satisfies Record<string, string[]>;

/** Alguma mudança é posterior à hora marcada (HH:MM) do dia de `agora`? */
export const mudouDepoisDaHora = (
  agora: Date,
  marcada: string,
  mudancas: Date[],
) => {
  const prevista = new Date(
    `${diaLocal(agora)}T${marcada}:00${offsetLocal(agora)}`,
  );
  return mudancas.some((m) => m > prevista);
};

const menosMinutos = (hora: string, min: number) => {
  const [h, m] = hora.split(':').map(Number);
  const t = Math.max(0, h * 60 + m - min);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

/**
 * Quando o resumo e as metas podem sair (07/12/2026): só em dia útil e dentro
 * do horário de atendimento da empresa. Dia útil em que a empresa não abre
 * também não é dia de envio.
 */
export class AgendaEnvio {
  constructor(
    private readonly util: (dia: string) => boolean,
    private readonly horarios: UsuarioHorario[],
  ) {}

  private faixas(dia: string) {
    const semana = new Date(`${dia}T00:00:00Z`).getUTCDay();
    return this.horarios
      .filter((h) => h.diaSemana === semana)
      .sort((a, b) => a.horaInicio.localeCompare(b.horaInicio));
  }

  readonly diaDeEnvio = (dia: string) =>
    this.util(dia) && this.faixas(dia).length > 0;

  /** O dia de envio anterior a `dia` (na segunda, a sexta). */
  anterior(dia: string) {
    const d = new Date(`${dia}T00:00:00Z`);
    for (let i = 0; i < 60; i++) {
      d.setUTCDate(d.getUTCDate() - 1);
      const ymd = d.toISOString().slice(0, 10);
      if (this.diaDeEnvio(ymd)) return ymd;
    }
    return undefined;
  }

  /** A empresa está atendendo neste instante, num dia útil? */
  aberta(agora: Date) {
    const dia = diaLocal(agora);
    const { hora } = momentoLocal(agora);
    return (
      this.util(dia) &&
      this.faixas(dia).some((f) => hora >= f.horaInicio && hora < f.horaFim)
    );
  }

  /**
   * A hora configurada, ajustada ao dia: antes de abrir ou no intervalo, vai
   * para a abertura seguinte; perto ou depois de fechar, para uma hora antes
   * do fechamento.
   */
  horaDoDia(dia: string, hora: string) {
    const faixas = this.faixas(dia);
    const ultima = faixas[faixas.length - 1];
    if (!ultima) return hora;
    const f = faixas.find((x) => hora < x.horaFim) ?? ultima;
    const ajustada = hora > f.horaInicio ? hora : f.horaInicio;
    if (f !== ultima) return ajustada;
    const limite = menosMinutos(f.horaFim, FOLGA_MIN);
    if (ajustada <= limite) return ajustada;
    return limite > f.horaInicio ? limite : f.horaInicio;
  }

  /** Está na hora de um envio marcado para `hora`? Depois dela, não mais. */
  naHora(agora: Date, hora: string) {
    return (
      this.aberta(agora) &&
      dentroDaJanela(
        momentoLocal(agora).hora,
        this.horaDoDia(diaLocal(agora), hora),
      )
    );
  }
}

/** Dias úteis (feriados da empresa) e horário de atendimento da empresa. */
export async function carregarAgendaEnvio(tx: TenantTx, empresaId: string) {
  const calendario = await carregarCalendarioUtil(tx, empresaId);
  return new AgendaEnvio(
    (dia) => calendario.util(dia),
    await carregarHorarioEmpresa(tx, empresaId),
  );
}

/**
 * O dia a que o resumo se refere, pela chave do período. O semanal e o mensal
 * adiados por feriado ou fim de semana cobrem o mesmo período que cobririam no
 * dia certo: o mensal de 28/02 enviado em 01/03 ainda é o de janeiro.
 */
export function referenciaDoPeriodo(periodo: string, agora: Date): Date {
  const dia = periodo.startsWith('S')
    ? periodo.slice(1)
    : periodo.startsWith('M')
      ? `${periodo.slice(1)}-01`
      : null;
  return dia ? new Date(`${dia}T12:00:00${offsetLocal(agora)}`) : agora;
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
    const vendPeriodicidade = periodicidade(
      await t(P.vendPeriodicidade),
      'semanal',
    );
    const ITENS_EQUIPE: ResumoItem[] = [
      'metas',
      'cobertura',
      'leads',
      'orcamentos',
      'atendimento',
    ];
    const envio = async (per: string, dia: string, its: string) => {
      const p = periodicidade(await t(per), 'semanal');
      return {
        periodicidade: p,
        dia: diaDoEnvio(p, await n(dia, 1)),
        itens: itens(await t(its), ITENS_EQUIPE),
      };
    };
    return {
      ativo: await b(P.ativo, false),
      publicos: {
        vendedor: await b(P.vendedor, true),
        supervisor: await b(P.supervisor, true),
        gerente: await b(P.gerente, true),
        diretoria: await b(P.diretoria, false),
      },
      vendedor: {
        periodicidade: vendPeriodicidade,
        dia: diaDoEnvio(vendPeriodicidade, await n(P.vendDia, 1)),
        itens: itens(await t(P.vendItens), [
          'metas',
          'cobertura',
          'leads',
          'orcamentos',
          'agenda',
        ]),
      },
      supervisor: await envio(P.supPeriodicidade, P.supDia, P.supItens),
      gerente: await envio(P.gerPeriodicidade, P.gerDia, P.gerItens),
      diretoria: await envio(P.dirPeriodicidade, P.dirDia, P.dirItens),
      hora: horaOu(await t(P.hora), '08:00'),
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
        // A diretoria não recebia antes de 17/12/2026: nasce desligada.
        perfis: {
          vendedor: {
            ativo: await b(P.metasVendAtivo, true),
            itens: itensMetas(await t(P.metasVendItens)),
          },
          supervisor: {
            ativo: await b(P.metasSupAtivo, true),
            itens: itensMetas(await t(P.metasSupItens)),
          },
          gerente: {
            ativo: await b(P.metasGerAtivo, true),
            itens: itensMetas(await t(P.metasGerItens)),
          },
          diretoria: {
            ativo: await b(P.metasDirAtivo, false),
            itens: itensMetas(await t(P.metasDirItens)),
          },
        },
      },
      central: {
        ativo: await b(P.centralAtivo, false),
        mensal: await b(P.centralMensal, false),
        hora: horaOu(await t(P.centralHora), '08:00'),
        porTipo: {
          nfe: lerIds(await t(P.centralNfe)),
          cte: lerIds(await t(P.centralCte)),
          nfse: lerIds(await t(P.centralNfse)),
        },
        usuarioIds: lerIds(await t(P.centralUsuarios)),
        canceladas: {
          ativo: await b(P.canceladasAtivo, true),
          usuarioIds: lerIds(await t(P.canceladasUsuarios)),
        },
      },
      fretes: {
        ativo: await b(P.fretesAtivo, false),
        hora: horaOu(await t(P.fretesHora), '08:00'),
        usuarioIds: lerIds(await t(P.fretesUsuarios)),
      },
    };
  }

  /** 1 a 60; o parâmetro também se edita à mão, e 0 apagaria tudo. */
  async mesesDeHistorico(empresaId: string) {
    const n = await this.parametros.obterNumero(empresaId, P.historicoMeses, 6);
    return Math.min(60, Math.max(1, Math.trunc(n)));
  }

  /**
   * Diz se o e-mail já estava ligado, com a agenda e as pessoas de agora, na
   * hora marcada de hoje. O envio de e-mails da empresa (EMAIL_ATIVO) conta.
   */
  async ligadoATempo(empresaId: string, agora: Date) {
    const linhas = await this.prisma.withTenant(empresaId, (tx) =>
      tx.parametroEmpresa.findMany({
        where: {
          empresaId,
          parametro: {
            in: ['EMAIL_ATIVO', ...Object.values(AGENDAMENTO).flat()],
          },
        },
        select: { parametro: true, updatedAt: true },
      }),
    );
    return (email: keyof typeof AGENDAMENTO, marcada: string) =>
      !mudouDepoisDaHora(
        agora,
        marcada,
        linhas
          .filter(
            (l) =>
              l.parametro === 'EMAIL_ATIVO' ||
              (AGENDAMENTO[email] as string[]).includes(l.parametro),
          )
          .map((l) => l.updatedAt),
      );
  }

  /**
   * Grava os parâmetros (cria a linha que faltar, como a migration). Só o que
   * mudou: a data da alteração decide se o envio de hoje sai (`ligadoATempo`).
   */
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
      [P.supPeriodicidade]: c.supervisor.periodicidade,
      [P.supDia]: String(c.supervisor.dia),
      [P.supItens]: c.supervisor.itens.join(','),
      [P.gerPeriodicidade]: c.gerente.periodicidade,
      [P.gerDia]: String(c.gerente.dia),
      [P.gerItens]: c.gerente.itens.join(','),
      [P.dirPeriodicidade]: c.diretoria.periodicidade,
      [P.dirDia]: String(c.diretoria.dia),
      [P.dirItens]: c.diretoria.itens.join(','),
      [P.hora]: c.hora,
      [P.coberturaDias]: String(c.coberturaDias),
      [P.anivAtivo]: String(c.aniversario.ativo),
      [P.anivHora]: c.aniversario.hora,
      [P.anivMensagem]: c.aniversario.mensagem.trim(),
      [P.metasAtivo]: String(c.metas.ativo),
      [P.metasHora]: c.metas.hora,
      [P.metasDiaMeio]: String(c.metas.diaMeio),
      [P.metasDiasFinais]: String(c.metas.diasFinais),
      [P.metasVendAtivo]: String(c.metas.perfis.vendedor.ativo),
      [P.metasVendItens]: c.metas.perfis.vendedor.itens.join(','),
      [P.metasSupAtivo]: String(c.metas.perfis.supervisor.ativo),
      [P.metasSupItens]: c.metas.perfis.supervisor.itens.join(','),
      [P.metasGerAtivo]: String(c.metas.perfis.gerente.ativo),
      [P.metasGerItens]: c.metas.perfis.gerente.itens.join(','),
      [P.metasDirAtivo]: String(c.metas.perfis.diretoria.ativo),
      [P.metasDirItens]: c.metas.perfis.diretoria.itens.join(','),
      [P.centralAtivo]: String(c.central.ativo),
      [P.centralMensal]: String(c.central.mensal),
      [P.centralHora]: c.central.hora,
      [P.centralUsuarios]: [...new Set(c.central.usuarioIds)].join(','),
      [P.centralNfe]: [...new Set(c.central.porTipo.nfe)].join(','),
      [P.centralCte]: [...new Set(c.central.porTipo.cte)].join(','),
      [P.centralNfse]: [...new Set(c.central.porTipo.nfse)].join(','),
      [P.canceladasAtivo]: String(c.central.canceladas.ativo),
      [P.canceladasUsuarios]: [
        ...new Set(c.central.canceladas.usuarioIds),
      ].join(','),
      [P.fretesAtivo]: String(c.fretes.ativo),
      [P.fretesHora]: c.fretes.hora,
      [P.fretesUsuarios]: [...new Set(c.fretes.usuarioIds)].join(','),
    };
    await this.prisma.withTenant(empresaId, async (tx) => {
      const gravados = new Map(
        (
          await tx.parametroEmpresa.findMany({
            where: { empresaId, parametro: { in: Object.keys(valores) } },
            select: { parametro: true, conteudo: true },
          })
        ).map((g) => [g.parametro, g.conteudo]),
      );
      for (const [parametro, conteudo] of Object.entries(valores)) {
        if (gravados.get(parametro) === conteudo) continue;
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
   * - supervisor/gerente pelo **tipo do perfil** do usuário; sem esses tipos, quem tem
   *   equipe abaixo é supervisor, e quem tem supervisores abaixo, gerente;
   * - vendedor: cadastro de vendedor sem ninguém abaixo, ou perfil do tipo
   *   Vendedor, mesmo com gente abaixo (usuário, 17/12/2026);
   * - diretoria: carteira completa (ou administrador da empresa) sem cadastro
   *   de vendedor;
   * - perfil do tipo Administrativo fica de fora (usuário, 16/12/2026): é
   *   retaguarda, e entraria na diretoria pela carteira completa;
   * - perfil do tipo Vendedor sem cadastro de vendedor não recebe nada
   *   (usuário, 17/12/2026): pela carteira completa, levaria o faturamento
   *   total da empresa.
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
        nomeReduzido: true,
        email: true,
        superiorId: true,
        usuarioId: true,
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
        aniversariante: SELECT_ANIVERSARIO,
        perfil: { select: { tipo: true } },
      },
    });
    const porUsuario = new Map(usuarios.map((u) => [u.id, u]));

    const lista: Destinatario[] = [];
    for (const v of vendedores) {
      const u = porUsuario.get(v.usuarioId!);
      const tipo = u?.perfil.tipo;
      if (!u || tipo === 'administrativo') continue;
      const abaixo = filhos.get(v.id) ?? [];
      const publico: ResumoPublico =
        tipo === 'gerente'
          ? 'gerente'
          : tipo === 'supervisor'
            ? 'supervisor'
            : abaixo.length && tipo !== 'vendedor'
              ? abaixo.some((f) => filhos.has(f))
                ? 'gerente'
                : 'supervisor'
              : 'vendedor';
      lista.push({
        publico,
        usuarioId: u.id,
        // Vendedor aparece sempre pelo nome reduzido (usuário, 16/12/2026).
        nome: v.nomeReduzido?.trim() || v.nome,
        email: v.email?.trim() || u.email?.trim() || null,
        vendedorId: v.id,
        aniversario: mesDiaDe(u.aniversariante),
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
            // Vendedor nunca entra na diretoria: receberia o total da empresa.
            tipo: { notIn: ['administrativo', 'vendedor'] },
            OR: [{ carteiraCompleta: true }, { sistemaBase: true }],
          },
        },
      },
      select: {
        usuario: {
          select: {
            id: true,
            nome: true,
            email: true,
            aniversariante: SELECT_ANIVERSARIO,
          },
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
          aniversario: mesDiaDe(d.usuario.aniversariante),
        });
    return lista.sort((a, b) => a.nome.localeCompare(b.nome));
  }

  /**
   * Quem recebe a felicitação de aniversário (decisão de 06/12/2026): todo
   * usuário ativo da empresa com o aniversário informado, **uma vez por pessoa**.
   * Quem já recebe o resumo vai com o público de lá; os demais, como `usuario`.
   * Fora o perfil de suporte da plataforma, que não é gente da empresa, e quem
   * está em Aniversariantes sem usuário do sistema: esse aparece só no cartão da
   * tela inicial (decisão de 15/12/2026).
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
          aniversariante: { isNot: null },
          perfil: { administraPlataforma: false },
        },
      },
      select: {
        usuario: {
          select: {
            id: true,
            nome: true,
            email: true,
            aniversariante: SELECT_ANIVERSARIO,
          },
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
          aniversario: mesDiaDe(u.aniversariante),
        });
    return [...porPessoa.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  }

  /**
   * Quem pode receber os e-mails da Central de Notas e de fretes: todo usuário ativo da
   * empresa, fora o suporte da plataforma. É também a barreira do envio: quem
   * foi escolhido e depois saiu da empresa deixa de receber.
   */
  async usuariosDaEmpresa(
    tx: TenantTx,
    empresaId: string,
  ): Promise<Aniversariante[]> {
    const vinculos = await tx.usuarioEmpresa.findMany({
      where: {
        empresaId,
        ativo: true,
        deletedAt: null,
        usuario: {
          ativo: true,
          deletedAt: null,
          perfil: { administraPlataforma: false },
        },
      },
      select: { usuario: { select: { id: true, nome: true, email: true } } },
    });
    return vinculos
      .map(({ usuario: u }) => ({
        publico: 'usuario' as const,
        usuarioId: u.id,
        nome: u.nome,
        email: u.email?.trim() || null,
        vendedorId: null,
        aniversario: null,
      }))
      .sort((a, b) => a.nome.localeCompare(b.nome));
  }

  /** Chave do e-mail da Central que vence agora (`CXnfe2026-12-15`), ou null. */
  centralDevido(
    central: CentralEmailConfig,
    tipo: CentralEmailTipo,
    agora: Date,
    agenda: AgendaEnvio,
  ) {
    return agenda.naHora(agora, central.hora)
      ? `CX${tipo}${diaLocal(agora)}`
      : null;
  }

  /** Chave do lembrete das canceladas que vence agora (`CCD2026-12-17`), ou null. */
  canceladasDevido(
    central: CentralEmailConfig,
    agora: Date,
    agenda: AgendaEnvio,
  ) {
    return agenda.naHora(agora, central.hora) ? `CCD${diaLocal(agora)}` : null;
  }

  /** Chave do e-mail de fretes que vence agora (`FR2026-12-15`), ou null. */
  fretesDevido(fretes: FretesEmailConfig, agora: Date, agenda: AgendaEnvio) {
    return agenda.naHora(agora, fretes.hora) ? `FR${diaLocal(agora)}` : null;
  }

  /**
   * Chave do e-mail mensal da Central que vence agora (`CM2026-12`, o mês do
   * envio), ou null. Dia 1 não útil vai no dia útil seguinte: o primeiro do mês.
   */
  centralMensalDevido(
    central: CentralEmailConfig,
    agora: Date,
    agenda: AgendaEnvio,
  ) {
    const periodo = this.periodoDevido(
      { periodicidade: 'mensal', dia: 1 },
      central.hora,
      agora,
      agenda,
    );
    return periodo && `C${periodo}`;
  }

  /**
   * O período que vence agora para uma periodicidade, ou `null` se hoje não é
   * dia de envio, não é a hora (ela já passou, inclusive) ou a empresa está fechada. O
   * semanal e o mensal que caem em dia não útil vão no dia útil seguinte, com
   * a chave do dia original. A chave é o que impede mandar duas vezes.
   */
  periodoDevido(
    envio: { periodicidade: ResumoPeriodicidade; dia: number },
    hora: string,
    agora: Date,
    agenda: AgendaEnvio,
  ): string | null {
    if (!agenda.naHora(agora, hora)) return null;
    const hoje = diaLocal(agora);
    if (envio.periodicidade === 'diaria') return hoje;
    // Hoje e os dias não úteis logo antes, que ficaram para hoje.
    let dia = hoje;
    do {
      const data = new Date(`${dia}T00:00:00Z`);
      if (envio.periodicidade === 'semanal') {
        if ((data.getUTCDay() || 7) === envio.dia) return `S${dia}`;
      } else if (data.getUTCDate() === envio.dia) return `M${dia.slice(0, 7)}`;
      dia = new Date(data.getTime() - 86_400_000).toISOString().slice(0, 10);
    } while (!agenda.diaDeEnvio(dia));
    return null;
  }

  /** Próximo envio previsto (texto para a tela), procurando nos próximos 62 dias. */
  proximo(
    envio: { periodicidade: ResumoPeriodicidade; dia: number },
    hora: string,
    agora: Date,
    agenda: AgendaEnvio,
  ): string | null {
    for (let i = 0; i < 62; i++) {
      const d = new Date(agora.getTime() + i * 86_400_000);
      const dia = diaLocal(d);
      const quando = new Date(
        `${dia}T${agenda.horaDoDia(dia, hora)}:00${offsetLocal(d)}`,
      );
      if (quando < agora) continue;
      if (this.periodoDevido(envio, hora, quando, agenda))
        return quando.toISOString();
    }
    return null;
  }

  /** Chave do acompanhamento das metas que vence agora (`MT2026-12-15`), ou null. */
  metasDevido(
    metas: MetasEmailConfig,
    agora: Date,
    agenda: AgendaEnvio,
  ): string | null {
    if (!agenda.naHora(agora, metas.hora)) return null;
    const hoje = diaLocal(agora);
    return diasDasMetas(
      hoje,
      metas.diaMeio,
      metas.diasFinais,
      agenda.diaDeEnvio,
    ).has(hoje)
      ? `MT${hoje}`
      : null;
  }

  /** Próximo acompanhamento das metas (texto para a tela), nos próximos 62 dias. */
  proximoMetas(
    metas: MetasEmailConfig,
    agora: Date,
    agenda: AgendaEnvio,
  ): string | null {
    for (let i = 0; i < 62; i++) {
      const d = new Date(agora.getTime() + i * 86_400_000);
      const dia = diaLocal(d);
      const quando = new Date(
        `${dia}T${agenda.horaDoDia(dia, metas.hora)}:00${offsetLocal(d)}`,
      );
      if (quando < agora) continue;
      if (this.metasDevido(metas, quando, agenda)) return quando.toISOString();
    }
    return null;
  }
}
