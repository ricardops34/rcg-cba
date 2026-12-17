import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  CENTRAL_EMAIL_TIPO_LABEL,
  type CentralEmailTipo,
} from '@plataforma/contracts';
import {
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import { registrarNotificacao } from '../notificacoes/registrar-notificacao';
import type { AnexoEmail } from '../../common/mail/mail.service';
import { filtroDoGrupo } from '../central-notas/central-notas.service';
import {
  CANCELADO_CLASSIFICADO,
  CANCELADO_NO_ERP,
  providenciaNoErp,
} from '../central-notas/cancelado-no-erp';
import {
  desenhoDoDocumento,
  municipiosDosImpressos,
} from '../central-notas/impresso';
import { zipar, zipDosXml } from '../central-notas/zip-xml';
import { juntarNumPdf } from '../notas-saida/danfe-pdf';
import {
  carregarAgendaEnvio,
  diaLocal,
  offsetLocal,
  type AgendaEnvio,
} from './resumo-email-config.service';
import { ResumoEmailMontagemService } from './resumo-email-montagem.service';
import {
  COR,
  cartoes,
  esc,
  ladoALado,
  type Cartao,
} from './resumo-email-visual';

/** Na codificação do e-mail o anexo cresce um terço: 15 MB viram uns 20. */
const LIMITE_ANEXOS = 15 * 1024 * 1024;
/** O mesmo limite da impressão em lote da tela: montar o PDF ocupa a API. */
const LIMITE_IMPRESSOS = 200;

const moeda = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBr = (ymd: string) => ymd.split('-').reverse().join('/');
const plural = (n: number, um: string, varios: string) =>
  `${n} ${n === 1 ? um : varios}`;

/** Por tipo: os modelos que entram, o impresso e a concordância. */
const DOCUMENTO: Record<
  CentralEmailTipo,
  { modelos: string[]; impresso: string; recebido: [string, string] }
> = {
  nfe: {
    modelos: ['55'],
    impresso: 'DANFE',
    recebido: ['recebida', 'recebidas'],
  },
  cte: {
    modelos: ['57', '67'],
    impresso: 'DACTE',
    recebido: ['recebido', 'recebidos'],
  },
  nfse: {
    modelos: ['NFSE'],
    impresso: 'DANFSe',
    recebido: ['recebida', 'recebidas'],
  },
};

/**
 * Emitido antes disto não é novidade: é carga de histórico (do ERP ou por
 * upload), que chega de uma vez e não pode virar e-mail.
 */
const DIAS_DE_EMISSAO = 90;

/**
 * O que o resumo de hoje cobre: do último dia de envio até ontem — na terça, a
 * segunda; na segunda, de sexta a domingo; depois do feriado, do último dia útil
 * em diante. `ate` é exclusivo.
 */
export function periodoDaCentral(agora: Date, agenda: AgendaEnvio) {
  const hoje = diaLocal(agora);
  const ontem = new Date(Date.parse(`${hoje}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10);
  const primeiro = agenda.anterior(hoje) ?? ontem;
  const meiaNoite = (dia: string) =>
    new Date(`${dia}T00:00:00${offsetLocal(new Date(`${dia}T12:00:00Z`))}`);
  return {
    desde: meiaNoite(primeiro),
    ate: meiaNoite(hoje),
    texto:
      primeiro === ontem
        ? dataBr(ontem)
        : `${dataBr(primeiro)} a ${dataBr(ontem)}`,
    sufixo: primeiro === ontem ? ontem : `${primeiro}_a_${ontem}`,
  };
}

const MODELO = { 55: 'NF-e', 57: 'CT-e', 67: 'CT-e OS', NFSE: 'NFS-e' };

const nomeDoModelo = (modelo: string) =>
  (MODELO as Record<string, string>)[modelo] ?? 'Documento';

/** O que o aviso de cancelamento mostra de cada documento. */
const SELECT_CANCELADA = {
  id: true,
  chave: true,
  modelo: true,
  numero: true,
  serie: true,
  dtEmissao: true,
  valorTotal: true,
  emitenteNome: true,
  emitenteDocumento: true,
  fornecedorId: true,
  clienteId: true,
  situacaoSefaz: true,
  notaEntrada: { select: { classificacao: true } },
} as const;

/** Linhas do e-mail mensal: o resto fica na tela, e o corpo avisa. */
const LIMITE_LINHAS = 200;

/** O mês anterior ao dia do envio, em datas civis (`ate` exclusivo). */
export function mesAnterior(agora: Date) {
  const [ano, mes] = diaLocal(agora).split('-').map(Number);
  const desde = new Date(Date.UTC(ano, mes - 2, 1));
  return {
    desde,
    ate: new Date(Date.UTC(ano, mes - 1, 1)),
    texto: desde.toLocaleDateString('pt-BR', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }),
  };
}

/** O que falta lançar de um mês de emissão (AAAA-MM). */
interface MesPendente {
  mes: string;
  quantidade: number;
  valor: number;
}

interface Documento {
  chave: string;
  modelo: string;
  numero: string | null;
  serie: string | null;
  valorTotal: number;
  emitenteNome: string | null;
  emitenteDocumento: string | null;
  /** Só no resumo diário, para o nome do PDF. */
  fornecedor?: { nomeFantasia: string | null } | null;
  fornecedorId: string | null;
  clienteId: string | null;
  situacaoSefaz: string | null;
  envioErp?: string | null;
  notaEntradaId?: string | null;
  xml: { conteudo: string } | null;
}

/**
 * Resumo da Central de Notas
 * (docs/planos/2026-12-15-resumo-email-central.md): o que a Central recebeu
 * desde o último dia útil, um e-mail por tipo de documento, com os impressos e
 * os XML anexados. O corpo leva número, série, valor, chave e o fornecedor (pedido do
 * usuário, 15/12/2026; ver `nomeDoEmitente`).
 */
@Injectable()
export class ResumoEmailCentralService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly montagem: ResumoEmailMontagemService,
  ) {}

  private periodo(empresaId: string, agora: Date) {
    return this.prisma.withTenant(empresaId, async (tx) =>
      periodoDaCentral(agora, await carregarAgendaEnvio(tx, empresaId)),
    );
  }

  /**
   * Recebido = o XML completo chegou. A NF-e da SEFAZ chega primeiro como
   * resumo; contar por ele mandaria a nota sem o DANFE, e só uma vez.
   */
  private filtro(
    empresaId: string,
    tipo: CentralEmailTipo,
    p: { desde: Date; ate: Date },
  ): Prisma.DocumentoRecebidoWhereInput {
    return {
      empresaId,
      deletedAt: null,
      situacao: { not: 'ignorado' },
      modelo: { in: DOCUMENTO[tipo].modelos },
      xml: { is: { recebidoEm: { gte: p.desde, lt: p.ate } } },
      OR: [
        { dtEmissao: null },
        {
          dtEmissao: {
            gte: new Date(p.desde.getTime() - DIAS_DE_EMISSAO * 86_400_000),
          },
        },
      ],
    };
  }

  /** Sem documento no período não há e-mail a mandar. */
  async temDocumentos(empresaId: string, tipo: CentralEmailTipo, agora: Date) {
    const p = await this.periodo(empresaId, agora);
    const n = await this.prisma.withTenant(empresaId, (tx) =>
      tx.documentoRecebido.count({ where: this.filtro(empresaId, tipo, p) }),
    );
    return n > 0;
  }

  async montar(
    empresaId: string,
    tipo: CentralEmailTipo,
    agora = new Date(),
  ): Promise<{ assunto: string; html: string; anexos: AnexoEmail[] }> {
    const p = await this.periodo(empresaId, agora);
    const docs: Documento[] = await this.prisma.withTenant(empresaId, (tx) =>
      tx.documentoRecebido.findMany({
        where: this.filtro(empresaId, tipo, p),
        select: {
          chave: true,
          modelo: true,
          emitenteNome: true,
          emitenteDocumento: true,
          fornecedor: { select: { nomeFantasia: true } },
          fornecedorId: true,
          clienteId: true,
          numero: true,
          serie: true,
          valorTotal: true,
          situacaoSefaz: true,
          envioErp: true,
          notaEntradaId: true,
          xml: { select: { conteudo: true } },
        },
        orderBy: [{ numero: 'asc' }, { id: 'asc' }],
      }),
    );
    const nome = CENTRAL_EMAIL_TIPO_LABEL[tipo];
    const { impresso, recebido } = DOCUMENTO[tipo];
    const { anexos, avisos } = await this.anexos(docs, impresso, p.sufixo);

    const cartao = (rotulo: string, l: Documento[]): Cartao => ({
      rotulo,
      valor: String(l.length),
      tom: 'neutro',
      selo: moeda(l.reduce((s, d) => s + d.valorTotal, 0)),
    });
    const mostradas = docs.slice(0, LIMITE_LINHAS);
    const corpo = `
      <div style="font-size:22px;font-weight:800;color:${COR.texto};line-height:1.3">${nome} ${recebido[1]}</div>
      <div style="font-size:14px;color:${COR.suave};margin-top:4px">
        Central de Notas · <strong style="color:${COR.texto}">${esc(p.texto)}</strong>
      </div>
      ${
        docs.length
          ? `${cartoes([
              cartao(recebido[1][0].toUpperCase() + recebido[1].slice(1), docs),
              // Com a nota no ERP, ou com o XML já enviado a ele.
              cartao(
                'Já no ERP',
                docs.filter((d) => d.envioErp === 'gravado' || d.notaEntradaId),
              ),
            ])}
             ${tabela(nome, mostradas)}
             ${
               docs.length > mostradas.length
                 ? `<div style="margin-top:12px;font-size:12px;color:${COR.texto}">E mais ${docs.length - mostradas.length} na Central de Notas.</div>`
                 : ''
             }`
          : `<p style="font-size:14px;color:${COR.texto};margin-top:16px">Não há ${nome} no período.</p>`
      }
      ${avisos
        .map(
          (a) =>
            `<div style="margin-top:12px;font-size:12px;color:${COR.texto};background:#fef3c7;border-radius:8px;padding:10px 12px">${esc(a)}</div>`,
        )
        .join('')}
      <div style="font-size:11px;color:${COR.suave};text-align:center;margin-top:18px;line-height:1.5">
        Resumo automático do que foi recebido desde o último dia útil. O detalhe está no sistema, em
        <strong style="color:${COR.texto}">Administrativo &gt; Central de Notas</strong>.
      </div>`;
    const envelope = await this.montagem.envelope(
      empresaId,
      corpo,
      'Central de Notas',
    );
    return {
      assunto: `[CENTRAL DE NOTAS] ${docs.length} ${nome} ${recebido[docs.length === 1 ? 0 : 1]} — ${p.texto}`,
      html: envelope.html,
      anexos: [...envelope.anexos, ...anexos],
    };
  }

  /**
   * Os documentos que seguem sem nota lançada no ERP (pré-nota ainda não é): o
   * mesmo "Não lançado" da tela, então cancelado e ignorado ficam de fora.
   */
  private filtroMensal(
    empresaId: string,
    dtEmissao: Prisma.DateTimeNullableFilter,
  ): Prisma.DocumentoRecebidoWhereInput {
    return {
      empresaId,
      deletedAt: null,
      dtEmissao,
      ...filtroDoGrupo('nao_lancado'),
    };
  }

  /** Quanto falta lançar de antes do mês do e-mail, por mês de emissão. */
  private async mesesAnteriores(
    empresaId: string,
    antesDe: Date,
  ): Promise<MesPendente[]> {
    const dias = await this.prisma.withTenant(empresaId, (tx) =>
      tx.documentoRecebido.groupBy({
        by: ['dtEmissao'],
        where: this.filtroMensal(empresaId, { lt: antesDe }),
        _count: true,
        _sum: { valorTotal: true },
      }),
    );
    const meses = new Map<string, MesPendente>();
    for (const d of dias) {
      const mes = d.dtEmissao!.toISOString().slice(0, 7);
      const m = meses.get(mes) ?? { mes, quantidade: 0, valor: 0 };
      m.quantidade += d._count;
      m.valor += d._sum.valorTotal ?? 0;
      meses.set(mes, m);
    }
    return [...meses.values()].sort((a, b) => b.mes.localeCompare(a.mes));
  }

  /** Tudo lançado, no mês e antes dele, não gera e-mail. */
  async temPendentesDoMes(empresaId: string, agora: Date) {
    const n = await this.prisma.withTenant(empresaId, (tx) =>
      tx.documentoRecebido.count({
        where: this.filtroMensal(empresaId, { lt: mesAnterior(agora).ate }),
      }),
    );
    return n > 0;
  }

  /**
   * E-mail do primeiro dia útil (pedido do usuário, 15/12/2026). Sem anexos: é
   * a lista do que falta lançar, e o documento se abre na Central.
   */
  async montarMensal(
    empresaId: string,
    agora = new Date(),
  ): Promise<{ assunto: string; html: string; anexos: AnexoEmail[] }> {
    const { texto, desde, ate } = mesAnterior(agora);
    const antigos = await this.mesesAnteriores(empresaId, desde);
    const qtdAntigos = antigos.reduce((s, m) => s + m.quantidade, 0);
    const docs = await this.prisma.withTenant(empresaId, (tx) =>
      tx.documentoRecebido.findMany({
        where: this.filtroMensal(empresaId, { gte: desde, lt: ate }),
        select: {
          chave: true,
          modelo: true,
          emitenteNome: true,
          emitenteDocumento: true,
          fornecedorId: true,
          clienteId: true,
          numero: true,
          serie: true,
          dtEmissao: true,
          valorTotal: true,
          envioErp: true,
          notaEntradaId: true,
        },
        orderBy: [
          { modelo: 'asc' },
          { dtEmissao: 'asc' },
          { numero: 'asc' },
          { id: 'asc' },
        ],
      }),
    );
    const total = (l: typeof docs) =>
      moeda(l.reduce((s, d) => s + d.valorTotal, 0));
    const cartao = (rotulo: string, l: typeof docs): Cartao => ({
      rotulo,
      valor: String(l.length),
      tom: 'neutro',
      selo: total(l),
    });
    // Pré-nota já está lá, tenha ou não ido por aqui.
    const noErp = docs.filter(
      (d) => d.envioErp === 'gravado' || d.notaEntradaId,
    );
    const mostradas = docs.slice(0, LIMITE_LINHAS);
    const corpo = `
      <div style="font-size:22px;font-weight:800;color:${COR.texto};line-height:1.3">Documentos sem lançamento no ERP</div>
      <div style="font-size:14px;color:${COR.suave};margin-top:4px">
        Central de Notas · emitidos em <strong style="color:${COR.texto}">${esc(texto)}</strong>
      </div>
      ${
        docs.length || qtdAntigos
          ? cartoes([
              cartao('Sem lançamento no mês', docs),
              cartao('Já enviados ao ERP, a lançar', noErp),
              {
                rotulo: 'De meses anteriores',
                valor: String(qtdAntigos),
                tom: qtdAntigos ? 'ruim' : 'neutro',
                selo: moeda(antigos.reduce((s, m) => s + m.valor, 0)),
              },
            ])
          : ''
      }
      ${tabelaMeses(antigos)}
      ${
        docs.length
          ? `${ladoALado(
              Object.entries(MODELO).map(([modelo, nome]) =>
                tabela(
                  nome,
                  mostradas.filter((d) => d.modelo === modelo),
                ),
              ),
            )}
             ${
               docs.length > mostradas.length
                 ? `<div style="margin-top:12px;font-size:12px;color:${COR.texto}">E mais ${docs.length - mostradas.length} na Central de Notas.</div>`
                 : ''
             }`
          : `<p style="font-size:14px;color:${COR.texto};margin-top:16px">Todos os documentos do mês estão lançados.</p>`
      }
      <div style="font-size:11px;color:${COR.suave};text-align:center;margin-top:18px;line-height:1.5">
        Cancelados e ignorados não entram. O detalhe está no sistema, em
        <strong style="color:${COR.texto}">Administrativo &gt; Central de Notas</strong>, filtro Não lançado.
      </div>`;
    const envelope = await this.montagem.envelope(
      empresaId,
      corpo,
      'Central de Notas',
    );
    return {
      assunto: `[CENTRAL DE NOTAS] ${plural(docs.length, 'documento', 'documentos')} de ${texto} sem lançamento no ERP${qtdAntigos ? ` e ${qtdAntigos} de meses anteriores` : ''}`,
      html: envelope.html,
      anexos: envelope.anexos,
    };
  }

  /**
   * Documentos cancelados que já foram ao ERP e ainda não tiveram aviso: marca
   * como avisados, põe no sino de `usuarioIds` e devolve os ids, para o e-mail.
   * Pelo estado, e não pelo evento da SEFAZ: pega também a nota lançada no ERP
   * depois do cancelamento.
   */
  async avisarCanceladas(
    tx: TenantTx,
    empresaId: string,
    usuarioIds: string[],
    agora: Date,
  ): Promise<string[]> {
    const novos = await tx.documentoRecebido.findMany({
      where: { empresaId, canceladoAvisoEm: null, ...CANCELADO_NO_ERP },
      select: { id: true },
      take: LIMITE_LINHAS,
    });
    if (!novos.length) return [];
    // A condição de novo na gravação: duas instâncias da API avisam uma vez só.
    const marcados = await tx.documentoRecebido.updateManyAndReturn({
      where: { id: { in: novos.map((n) => n.id) }, canceladoAvisoEm: null },
      data: { canceladoAvisoEm: agora },
      select: { id: true },
    });
    const ids = marcados.map((m) => m.id);
    const docs = await tx.documentoRecebido.findMany({
      where: { id: { in: ids } },
      select: SELECT_CANCELADA,
    });
    for (const d of docs)
      for (const usuarioId of usuarioIds)
        await registrarNotificacao(tx, {
          empresaId,
          usuarioId,
          tipo: 'documento_cancelado_erp',
          titulo: `${nomeDoModelo(d.modelo)} ${d.numero ?? ''} ${d.situacaoSefaz} na SEFAZ`,
          descricao: `${nomeDoEmitente(d)}, ${moeda(d.valorTotal)}. ${providenciaNoErp(d)}`,
          rota: `/cadastros/central-notas?documento=${d.id}`,
          referenciaId: d.id,
        });
    return ids;
  }

  /** O sino para de insistir no que saiu do ERP (nota excluída) ou voltou a valer. */
  async encerrarAvisos(tx: TenantTx, empresaId: string) {
    const abertas = await tx.notificacao.findMany({
      where: { empresaId, tipo: 'documento_cancelado_erp', lidaEm: null },
      select: { referenciaId: true },
      distinct: ['referenciaId'],
    });
    const ids = abertas.flatMap((a) =>
      a.referenciaId ? [a.referenciaId] : [],
    );
    if (!ids.length) return;
    const valem = await tx.documentoRecebido.findMany({
      where: { id: { in: ids }, empresaId, ...CANCELADO_NO_ERP },
      select: { id: true },
    });
    const ainda = new Set(valem.map((v) => v.id));
    const resolvidas = ids.filter((id) => !ainda.has(id));
    if (resolvidas.length)
      await tx.notificacao.updateMany({
        where: {
          empresaId,
          tipo: 'documento_cancelado_erp',
          referenciaId: { in: resolvidas },
          lidaEm: null,
        },
        data: { lidaEm: new Date() },
      });
  }

  /**
   * E-mail das canceladas. Com `ids`, o aviso das que acabaram de ser
   * descobertas; sem, o lembrete do dia: as que seguem classificadas.
   * `avisadasAntesDe` tira do lembrete o que já teve o aviso hoje.
   */
  async montarCanceladas(
    empresaId: string,
    opcoes: { ids?: string[]; avisadasAntesDe?: Date } = {},
  ): Promise<{
    assunto: string;
    html: string;
    anexos: AnexoEmail[];
    quantidade: number;
  }> {
    const { ids, avisadasAntesDe } = opcoes;
    const docs = await this.prisma.withTenant(empresaId, (tx) =>
      tx.documentoRecebido.findMany({
        where: {
          empresaId,
          ...(ids
            ? { id: { in: ids } }
            : {
                ...CANCELADO_CLASSIFICADO,
                ...(avisadasAntesDe
                  ? { canceladoAvisoEm: { lt: avisadasAntesDe } }
                  : {}),
              }),
        },
        select: SELECT_CANCELADA,
        orderBy: [{ modelo: 'asc' }, { dtEmissao: 'asc' }, { id: 'asc' }],
      }),
    );
    const total = moeda(docs.reduce((s, d) => s + d.valorTotal, 0));
    const titulo = ids
      ? 'Documentos cancelados já enviados ao ERP'
      : 'Documentos cancelados que seguem classificados no ERP';
    const mostradas = docs
      .slice(0, LIMITE_LINHAS)
      .map((d) => ({ ...d, providencia: providenciaNoErp(d) }));
    const corpo = `
      <div style="font-size:22px;font-weight:800;color:${COR.texto};line-height:1.3">${titulo}</div>
      <div style="font-size:14px;color:${COR.suave};margin-top:4px">Central de Notas · cancelados na SEFAZ</div>
      ${
        docs.length
          ? `${cartoes([
              {
                rotulo: ids ? 'Cancelados' : 'A estornar ou excluir',
                valor: String(docs.length),
                tom: 'ruim',
                selo: total,
              },
            ])}
            ${Object.entries(MODELO)
              .map(([modelo, nome]) =>
                tabela(
                  nome,
                  mostradas.filter((d) => d.modelo === modelo),
                ),
              )
              .join('')}
            ${
              docs.length > mostradas.length
                ? `<div style="margin-top:12px;font-size:12px;color:${COR.texto}">E mais ${docs.length - mostradas.length} na Central de Notas.</div>`
                : ''
            }`
          : `<p style="font-size:14px;color:${COR.texto};margin-top:16px">Nenhum documento cancelado está classificado no ERP.</p>`
      }
      <div style="font-size:11px;color:${COR.suave};text-align:center;margin-top:18px;line-height:1.5">
        O que estiver classificado volta neste e-mail a cada dia útil, até o estorno ou a exclusão no ERP.
        O detalhe está no sistema, em
        <strong style="color:${COR.texto}">Administrativo &gt; Central de Notas</strong>, pendência Cancelado e lançado.
      </div>`;
    const envelope = await this.montagem.envelope(
      empresaId,
      corpo,
      'Central de Notas',
    );
    const n = docs.length;
    return {
      assunto: `[CENTRAL DE NOTAS] ${
        ids
          ? `${plural(n, 'documento cancelado já enviado', 'documentos cancelados já enviados')} ao ERP`
          : `${plural(n, 'documento cancelado segue classificado', 'documentos cancelados seguem classificados')} no ERP`
      }`,
      html: envelope.html,
      anexos: envelope.anexos,
      quantidade: n,
    };
  }

  /**
   * Um zip com um PDF por documento (usuário, 16/12/2026; antes era um PDF só)
   * e outro com os XML. O que não couber
   * no e-mail fica de fora, e o corpo avisa: mensagem grande demais seria
   * recusada inteira pelo servidor.
   */
  private async anexos(
    docs: Documento[],
    impresso: string,
    sufixo: string,
  ): Promise<{ anexos: AnexoEmail[]; avisos: string[] }> {
    const anexos: AnexoEmail[] = [];
    const avisos: string[] = [];
    const naTela = 'Baixe pela Central de Notas.';

    const xmls = docs.flatMap((d) =>
      d.xml ? [{ nome: `${d.chave}.xml`, conteudo: d.xml.conteudo }] : [],
    );
    if (!xmls.length) return { anexos, avisos };
    const zip = await zipDosXml(xmls);
    let livre = LIMITE_ANEXOS;
    if (zip.length <= livre) {
      livre -= zip.length;
      anexos.push({
        nome: `xml_${sufixo}.zip`,
        conteudo: zip,
        mime: 'application/zip',
      });
    } else avisos.push(`Os XML passaram do tamanho de um e-mail. ${naTela}`);

    if (xmls.length > LIMITE_IMPRESSOS) {
      avisos.push(
        `São mais de ${LIMITE_IMPRESSOS} documentos: os ${impresso}s não foram anexados. ${naTela}`,
      );
      return { anexos, avisos };
    }
    const municipios = await municipiosDosImpressos(this.prisma, docs);
    const pdfs: { nome: string; conteudo: Buffer }[] = [];
    const usados = new Map<string, number>();
    for (const d of docs) {
      try {
        const desenho = desenhoDoDocumento(d, municipios);
        if (!desenho) continue;
        const conteudo = await juntarNumPdf([desenho]);
        // Outro fornecedor pode ter o mesmo número e o mesmo primeiro nome.
        const base = nomeDoPdf(d);
        const vez = (usados.get(base) ?? 0) + 1;
        usados.set(base, vez);
        pdfs.push({
          nome: `${base}${vez > 1 ? ` (${vez})` : ''}.pdf`,
          conteudo,
        });
      } catch {
        // XML ilegível: entra na contagem do aviso.
      }
      // Desenhar é síncrono: devolve a vez para a API não parar.
      await new Promise((r) => setImmediate(r));
    }
    if (pdfs.length < xmls.length)
      avisos.push(
        `${plural(xmls.length - pdfs.length, 'documento ficou', 'documentos ficaram')} sem o ${impresso}, porque o XML não pôde ser lido.`,
      );
    if (!pdfs.length) return { anexos, avisos };
    const zipPdfs = await zipar(pdfs);
    if (zipPdfs.length <= livre)
      anexos.unshift({
        nome: `${impresso.toLowerCase()}_${sufixo}.zip`,
        conteudo: zipPdfs,
        mime: 'application/zip',
      });
    else
      avisos.push(
        `Os ${impresso}s passaram do tamanho de um e-mail. ${naTela}`,
      );
    return { anexos, avisos };
  }
}

/**
 * O fornecedor como sai no e-mail. Nome de cliente (nota de devolução) e de
 * pessoa física não vão por e-mail (LGPD, regra do usuário): fica a indicação.
 */
export function nomeDoEmitente(
  d: Pick<
    Documento,
    'emitenteNome' | 'emitenteDocumento' | 'fornecedorId' | 'clienteId'
  >,
) {
  if (d.clienteId && !d.fornecedorId) return 'Devolução de cliente';
  if (d.emitenteDocumento?.length === 11) return 'Pessoa física';
  return d.emitenteNome ?? '—';
}

/**
 * "NF - 000001236 - Unilever" (usuário, 16/12/2026): o número com 9 dígitos e o
 * primeiro nome da fantasia do cadastro ou, sem ela, da razão social. Iniciais
 * no começo vão junto ("J R Distribuidora"). O nome do arquivo segue a mesma
 * regra do corpo: cliente e pessoa física não aparecem.
 */
export function nomeDoPdf(
  d: Pick<
    Documento,
    | 'modelo'
    | 'numero'
    | 'chave'
    | 'emitenteNome'
    | 'emitenteDocumento'
    | 'fornecedor'
    | 'fornecedorId'
    | 'clienteId'
  >,
) {
  const tipo =
    d.modelo === '55' ? 'NF' : d.modelo === 'NFSE' ? 'NFS-e' : 'CT-e';
  const numero = (d.numero ?? d.chave.slice(25, 34)).padStart(9, '0');
  const exibido = nomeDoEmitente(d);
  let nome = exibido;
  if (exibido === d.emitenteNome) {
    const palavras = (d.fornecedor?.nomeFantasia?.trim() || exibido)
      .replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ')
      .trim()
      .split(/\s+/);
    const fim = palavras.findIndex((p) => p.length > 2);
    nome = palavras
      .slice(0, fim < 0 ? palavras.length : fim + 1)
      .map((p) =>
        p.length > 3 ? p[0].toUpperCase() + p.slice(1).toLowerCase() : p,
      )
      .join(' ');
  }
  return `${tipo} - ${numero} - ${nome.slice(0, 60)}`;
}

/** Linhas de mês no e-mail; os mais antigos somam numa só. */
const LIMITE_MESES = 12;

/** Os meses anteriores só em totais: a lista dos documentos fica na tela. */
function tabelaMeses(meses: MesPendente[]) {
  if (!meses.length) return '';
  const linhas = meses.slice(0, LIMITE_MESES).map((m) => ({
    nome: m.mes.split('-').reverse().join('/'),
    ...m,
  }));
  const resto = meses.slice(LIMITE_MESES);
  if (resto.length)
    linhas.push({
      nome: 'Antes disso',
      mes: '',
      quantidade: resto.reduce((s, m) => s + m.quantidade, 0),
      valor: resto.reduce((s, m) => s + m.valor, 0),
    });
  const borda = `border-top:1px solid ${COR.borda}`;
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:12px;border:1px solid ${COR.borda};border-radius:10px;border-collapse:separate;font-size:13px;color:${COR.texto}">
    <tr><td colspan="3" style="padding:12px 14px 6px;font-size:11px;text-transform:uppercase;letter-spacing:0.5px;color:${COR.suave};font-weight:700">Não lançados de meses anteriores</td></tr>
    <tr style="color:${COR.suave}">
      <td style="padding:4px 14px">Emissão</td>
      <td align="right" style="padding:4px 8px">Documentos</td>
      <td align="right" style="padding:4px 14px">Valor</td>
    </tr>
    ${linhas
      .map(
        (m) => `<tr>
      <td style="padding:6px 14px;${borda}"><strong>${m.nome}</strong></td>
      <td align="right" style="padding:6px 8px;${borda}">${m.quantidade}</td>
      <td align="right" style="padding:6px 14px;white-space:nowrap;${borda}">${esc(moeda(m.valor))}</td>
    </tr>`,
      )
      .join('')}
  </table>`;
}

/**
 * Número, série e valor; embaixo, o fornecedor e a chave (e a emissão, no
 * mensal): cabe no celular.
 */
function tabela(
  titulo: string,
  docs: (Omit<Documento, 'modelo' | 'situacaoSefaz' | 'xml'> & {
    dtEmissao?: Date | null;
    /** O que fazer no ERP, nas canceladas. */
    providencia?: string;
  })[],
) {
  if (!docs.length) return '';
  const borda = `border-top:1px solid ${COR.borda}`;
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:12px;border:1px solid ${COR.borda};border-radius:10px;border-collapse:separate;font-size:13px;color:${COR.texto}">
    <tr><td colspan="3" style="padding:12px 14px 6px;font-size:11px;text-transform:uppercase;letter-spacing:0.5px;color:${COR.suave};font-weight:700">${titulo}</td></tr>
    <tr style="color:${COR.suave}">
      <td style="padding:4px 14px">Número</td>
      <td style="padding:4px 8px">Série</td>
      <td align="right" style="padding:4px 14px">Valor</td>
    </tr>
    ${docs
      .map(
        (d) => `<tr>
      <td style="padding:6px 14px 0;${borda}"><strong>${esc(d.numero ?? '—')}</strong></td>
      <td style="padding:6px 8px 0;${borda}">${esc(d.serie ?? '—')}</td>
      <td align="right" style="padding:6px 14px 0;white-space:nowrap;${borda}">${esc(moeda(d.valorTotal))}</td>
    </tr><tr><td colspan="3" style="padding:2px 14px 0">${esc(nomeDoEmitente(d))}</td></tr>
    <tr><td colspan="3" style="padding:0 14px 6px;font-size:11px;color:${COR.suave};word-break:break-all">${d.dtEmissao ? `${dataBr(d.dtEmissao.toISOString().slice(0, 10))} · ` : ''}${esc(d.chave)}</td></tr>${
      d.providencia
        ? `
    <tr><td colspan="3" style="padding:0 14px 8px;font-size:12px;font-weight:700">${esc(d.providencia)}</td></tr>`
        : ''
    }`,
      )
      .join('')}
  </table>`;
}
