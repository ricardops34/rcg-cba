import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { AnexoEmail } from '../../common/mail/mail.service';
import { filtroDoGrupo } from '../central-notas/central-notas.service';
import {
  PARAMETRO_CTE,
  PARAMETRO_NFE,
} from '../central-notas/envio-erp-automatico.service';
import { desenhoDoDocumento } from '../central-notas/impresso';
import { zipar, zipDosXml } from '../central-notas/zip-xml';
import { ParametrosService } from '../parametros/parametros.service';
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

/**
 * O que o resumo de hoje cobre: do último dia de envio até ontem — na terça, a
 * segunda; na segunda, de sexta a domingo. `ate` é exclusivo.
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
  xml: { conteudo: string } | null;
}

/**
 * Resumo da Central de Notas
 * (docs/planos/2026-12-15-resumo-email-central.md): as NF-e e os CT-e que o
 * ERP confirmou ter recebido no dia anterior, com os DANFEs/DACTEs e os XML
 * anexados. O corpo leva número, série, valor, chave e o fornecedor (pedido do
 * usuário, 15/12/2026; ver `nomeDoEmitente`).
 */
@Injectable()
export class ResumoEmailCentralService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly montagem: ResumoEmailMontagemService,
    private readonly parametros: ParametrosService,
  ) {}

  private periodo(empresaId: string, agora: Date) {
    return this.prisma.withTenant(empresaId, async (tx) =>
      periodoDaCentral(agora, await carregarAgendaEnvio(tx, empresaId)),
    );
  }

  private filtro(empresaId: string, p: { desde: Date; ate: Date }) {
    return {
      empresaId,
      deletedAt: null,
      modelo: { in: ['55', '57'] },
      envioErp: 'gravado',
      envioErpEm: { gte: p.desde, lt: p.ate },
    };
  }

  /** Sem documento no período não há e-mail a mandar. */
  async temDocumentos(empresaId: string, agora: Date) {
    const p = await this.periodo(empresaId, agora);
    const n = await this.prisma.withTenant(empresaId, (tx) =>
      tx.documentoRecebido.count({ where: this.filtro(empresaId, p) }),
    );
    return n > 0;
  }

  async montar(
    empresaId: string,
    agora = new Date(),
  ): Promise<{ assunto: string; html: string; anexos: AnexoEmail[] }> {
    const p = await this.periodo(empresaId, agora);
    const docs: Documento[] = await this.prisma.withTenant(empresaId, (tx) =>
      tx.documentoRecebido.findMany({
        where: this.filtro(empresaId, p),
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
          xml: { select: { conteudo: true } },
        },
        orderBy: [{ modelo: 'asc' }, { numero: 'asc' }, { id: 'asc' }],
      }),
    );
    const nfe = docs.filter((d) => d.modelo === '55');
    const cte = docs.filter((d) => d.modelo === '57');
    const { anexos, avisos } = await this.anexos(docs, p.sufixo);

    const cartao = (rotulo: string, l: Documento[]): Cartao => ({
      rotulo,
      valor: String(l.length),
      tom: 'neutro',
      selo: moeda(l.reduce((s, d) => s + d.valorTotal, 0)),
    });
    // Cartão só do tipo com o envio ao ERP ligado (pedido do usuário,
    // 15/12/2026) — ou que teve documento, enviado à mão pela tela. A NFS-e
    // entra quando a Central passar a recebê-la (fase 6).
    const ligado = (parametro: string) =>
      this.parametros.obterBoolean(empresaId, parametro, false);
    const tipos: Cartao[] = [];
    if (nfe.length || (await ligado(PARAMETRO_NFE)))
      tipos.push(cartao('NF-e', nfe));
    if (cte.length || (await ligado(PARAMETRO_CTE)))
      tipos.push(cartao('CT-e', cte));
    const corpo = `
      <div style="font-size:22px;font-weight:800;color:${COR.texto};line-height:1.3">Documentos enviados ao ERP</div>
      <div style="font-size:14px;color:${COR.suave};margin-top:4px">
        Central de Notas · <strong style="color:${COR.texto}">${esc(p.texto)}</strong>
      </div>
      ${
        docs.length
          ? `${cartoes(tipos)}
             ${ladoALado([tabela('NF-e', nfe), tabela('CT-e', cte)])}`
          : `<p style="font-size:14px;color:${COR.texto};margin-top:16px">Nenhum documento enviado ao ERP no período.</p>`
      }
      ${avisos
        .map(
          (a) =>
            `<div style="margin-top:12px;font-size:12px;color:${COR.texto};background:#fef3c7;border-radius:8px;padding:10px 12px">${esc(a)}</div>`,
        )
        .join('')}
      <div style="font-size:11px;color:${COR.suave};text-align:center;margin-top:18px;line-height:1.5">
        Resumo automático dos documentos que o ERP confirmou ter recebido. O detalhe está no sistema, em
        <strong style="color:${COR.texto}">Administrativo &gt; Central de Notas</strong>.
      </div>`;
    const envelope = await this.montagem.envelope(
      empresaId,
      corpo,
      'Central de Notas',
    );
    return {
      assunto: `[CENTRAL DE NOTAS] ${plural(docs.length, 'documento enviado', 'documentos enviados')} ao ERP — ${p.texto}`,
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
   * Um zip com um PDF por documento (usuário, 16/12/2026; antes era um PDF só)
   * e outro com os XML. O que não couber
   * no e-mail fica de fora, e o corpo avisa: mensagem grande demais seria
   * recusada inteira pelo servidor.
   */
  private async anexos(
    docs: Documento[],
    sufixo: string,
  ): Promise<{ anexos: AnexoEmail[]; avisos: string[] }> {
    const anexos: AnexoEmail[] = [];
    const avisos: string[] = [];
    const naTela = 'Baixe pela Central de Notas.';

    const xmls = docs.flatMap((d) =>
      d.xml ? [{ nome: `${d.chave}.xml`, conteudo: d.xml.conteudo }] : [],
    );
    if (xmls.length < docs.length)
      avisos.push(
        `${plural(docs.length - xmls.length, 'documento está', 'documentos estão')} sem XML na Central.`,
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
        `São mais de ${LIMITE_IMPRESSOS} documentos: os DANFEs e DACTEs não foram anexados. ${naTela}`,
      );
      return { anexos, avisos };
    }
    // Só NF-e e CT-e entram aqui: os nomes de município são da NFS-e.
    const pdfs: { nome: string; conteudo: Buffer }[] = [];
    const usados = new Map<string, number>();
    for (const d of docs) {
      try {
        const desenho = desenhoDoDocumento(d, new Map());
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
        `${plural(xmls.length - pdfs.length, 'documento ficou', 'documentos ficaram')} sem o DANFE ou DACTE, porque o XML não pôde ser lido.`,
      );
    if (!pdfs.length) return { anexos, avisos };
    const zipPdfs = await zipar(pdfs);
    if (zipPdfs.length <= livre)
      anexos.unshift({
        nome: `danfe_dacte_${sufixo}.zip`,
        conteudo: zipPdfs,
        mime: 'application/zip',
      });
    else
      avisos.push(
        `Os DANFEs e DACTEs passaram do tamanho de um e-mail. ${naTela}`,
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
  const tipo = d.modelo === '55' ? 'NF' : 'CT-e';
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
    <tr><td colspan="3" style="padding:0 14px 6px;font-size:11px;color:${COR.suave};word-break:break-all">${d.dtEmissao ? `${dataBr(d.dtEmissao.toISOString().slice(0, 10))} · ` : ''}${esc(d.chave)}</td></tr>`,
      )
      .join('')}
  </table>`;
}
