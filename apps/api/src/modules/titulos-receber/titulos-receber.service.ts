import { carregarCalendarioUtil } from '../../common/horario/calendario-util';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService, Prisma } from '../../common/prisma/prisma.service';
import { ContasBancariasService } from '../contas-bancarias/contas-bancarias.service';
import {
  ParametrosService,
  PARAMETRO_BOLETO_PRAZO_MAXIMO_REEMISSAO,
} from '../parametros/parametros.service';
import { BoletoInvalidoError } from './boleto-codigo';
import { montarBoletoPdf } from './boleto-pdf';
import { registrarAtividadeDocumento } from '../../common/atividades/registrar-atividade-documento';
import {
  calcularEncargos,
  diasEmAtraso,
  foraDoPrazoDeReemissao,
  podeEmitirBoleto,
  PRAZO_MAXIMO_REEMISSAO_DIAS,
  type EncargosCalculados,
} from './boleto-atualizacao';
import {
  escopoDeLeituraDoDocumento,
  resolverEscopoVendedores,
  vendedoresDoFiltro,
} from '../../common/escopo/escopo-vendedores';
import {
  autorDoEvento,
  recorteDoSolicitante,
  type QuemPede,
} from '../../common/escopo/quem-pede';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import type { TituloReceberQuery } from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  calcularStatusTituloReceber,
  inicioDoDia,
} from './titulo-receber-status';

const SORT_FIELDS = new Set(['numero', 'emissao', 'vencimento', 'valor', 'saldo', 'dtBaixa', 'createdAt']);

const CLIENTE_SELECT = {
  select: { id: true, codigoErp: true, razaoSocial: true, nomeFantasia: true },
};
const VENDEDOR_SELECT = { select: { id: true, nome: true, nomeReduzido: true } };

// Consulta read-only com o mesmo escopo hierárquico de Clientes.
@Injectable()
export class TitulosReceberService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contas: ContasBancariasService,
    private readonly parametros: ParametrosService,
  ) {}

  findAll(
    empresaId: string,
    user: AuthenticatedUser,
    query: TituloReceberQuery,
    opcoes: { ignorarEscopo?: boolean } = {},
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      // `ignorarEscopo`: só o atendimento de WhatsApp fora da carteira usa
      // isto (`Vendedor.atendeOutrasCarteiras`) — `escopo === null` já é o
      // "sem restrição" que o resto do método entende.
      const escopo = opcoes.ignorarEscopo
        ? null
        : await resolverEscopoVendedores(tx, empresaId, user);
      // Mesmo corte usado por calcularStatusTituloReceber — se o filtro do
      // banco e o cálculo do badge divergirem, a lista mostra "aberto" numa
      // busca por "vencido".
      const hoje = inicioDoDia();
      const calendario = await carregarCalendarioUtil(tx, empresaId);
      const corte = calendario.corteVencidos(hoje);
      const condicoesStatus: Prisma.TituloReceberWhereInput[] = [];
      if (query.status === 'baixado') {
        condicoesStatus.push({ dtBaixa: { not: null } });
      } else if (query.status === 'em_aberto') {
        condicoesStatus.push({ dtBaixa: null });
      } else if (query.status === 'aberto') {
        condicoesStatus.push(
          { dtBaixa: null },
          { OR: [{ vencimento: null }, { vencimento: { gte: corte } }] },
        );
      } else if (query.status === 'vencido') {
        condicoesStatus.push({ dtBaixa: null }, { vencimento: { lt: corte } });
      }
      const where = {
        empresaId,
        deletedAt: null,
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.clienteId ? { clienteId: query.clienteId } : {}),
        // Título do time ou de cliente da carteira (o que é do cliente segue
        // o acesso ao cliente), mais o status.
        AND: [
          ...escopoDeLeituraDoDocumento(escopo, vendedoresDoFiltro(query)),
          ...condicoesStatus,
        ],
        ...(query.search
          ? {
              OR: [
                { numero: { contains: query.search, mode: 'insensitive' as const } },
                {
                  cliente: {
                    razaoSocial: { contains: query.search, mode: 'insensitive' as const },
                  },
                },
              ],
            }
          : {}),
      };
      const sortField = query.sortBy && SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'vencimento';
      const sortOrder = query.sortBy ? query.sortOrder : 'desc';
      const [data, total] = await Promise.all([
        tx.tituloReceber.findMany({
          where,
          include: { cliente: CLIENTE_SELECT, vendedor: VENDEDOR_SELECT },
          ...paginationToSkipTake(query),
          orderBy: { [sortField]: sortOrder },
        }),
        tx.tituloReceber.count({ where }),
      ]);
      // A flag de boleto depende de existir conta de cobrança resolvível, e
      // a padrão é uma consulta só para a página inteira — não uma por linha.
      const temContaPadrao = !!(await tx.contaBancaria.findFirst({
        where: { empresaId, deletedAt: null, ativo: true, padrao: true },
        select: { id: true },
      }));
      const prazoMaximoReemissao = await this.parametros.obterNumero(
        empresaId,
        PARAMETRO_BOLETO_PRAZO_MAXIMO_REEMISSAO,
        60,
        tx,
      );
      const comStatus = data.map((titulo) => ({
        ...titulo,
        vencimentoEfetivo: calendario.vencimento(titulo.vencimento),
        status: calcularStatusTituloReceber({ ...titulo, vencimento: calendario.vencimento(titulo.vencimento) }, hoje),
        temBoleto: podeEmitirBoleto({ ...titulo, vencimento: calendario.vencimento(titulo.vencimento) }, temContaPadrao, hoje, prazoMaximoReemissao),
      }));
      return buildPaginatedResult(comStatus, total, query);
    });
  }

  async findOne(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    opcoes: { ignorarEscopo?: boolean } = {},
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = opcoes.ignorarEscopo
        ? null
        : await resolverEscopoVendedores(tx, empresaId, user);
      const titulo = await tx.tituloReceber.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          AND: escopoDeLeituraDoDocumento(escopo),
        },
        include: {
          cliente: CLIENTE_SELECT,
          vendedor: VENDEDOR_SELECT,
          // Só no detalhe: na listagem seriam N linhas por título.
          baixas: { orderBy: { data: 'asc' } },
        },
      });
      if (!titulo) throw new NotFoundException('Título não encontrado');
      const temContaPadrao = !!(await tx.contaBancaria.findFirst({
        where: { empresaId, deletedAt: null, ativo: true, padrao: true },
        select: { id: true },
      }));
      const prazoMaximoReemissao = await this.parametros.obterNumero(
        empresaId,
        PARAMETRO_BOLETO_PRAZO_MAXIMO_REEMISSAO,
        60,
        tx,
      );
      const calendario = await carregarCalendarioUtil(tx, empresaId);
      return {
        ...titulo,
        vencimentoEfetivo: calendario.vencimento(titulo.vencimento),
        status: calcularStatusTituloReceber({ ...titulo, vencimento: calendario.vencimento(titulo.vencimento) }, inicioDoDia()),
        temBoleto: podeEmitirBoleto({ ...titulo, vencimento: calendario.vencimento(titulo.vencimento) }, temContaPadrao, inicioDoDia(), prazoMaximoReemissao),
      };
    });
  }

  /**
   * 2ª via do boleto em PDF (ver `docs/planos/segunda-via-danfe-boleto.md`).
   *
   * Reimpressão de cobrança já registrada: o nosso número vem do ERP e o
   * convênio vem do cadastro de contas bancárias. Se faltar qualquer um dos
   * dois, responde 409 explicando o que falta — em vez de imprimir um boleto
   * com dado inventado, que o cliente só descobre inválido no caixa.
   *
   * O valor impresso é o **saldo** do título, não o valor original: título
   * parcialmente baixado tem em aberto o que sobrou, e é isso que se cobra.
   *
   * A emissão entra no **histórico de atendimento do cliente** como atividade
   * concluída. `registrarEvento: false` desliga isso para quem vai registrar
   * um evento mais específico — é o caso do envio pela conversa de WhatsApp,
   * que grava "boleto enviado" e não "boleto gerado" (mesma convenção do PDF
   * de orçamento).
   */
  async gerarBoleto(
    empresaId: string,
    quem: QuemPede,
    id: string,
    opcoes: { registrarEvento?: boolean; atualizado?: boolean } = {},
  ) {
    const titulo = await this.prisma.withTenant(empresaId, async (tx) => {
      // O recorte muda com quem pede: o usuário alcança a carteira dele; o
      // cliente no WhatsApp alcança só os títulos dele. As regras abaixo
      // (baixado, janela de reemissão, encargos) valem igual nos dois.
      const recorte = await recorteDoSolicitante(tx, empresaId, quem);
      const encontrado = await tx.tituloReceber.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(recorte.escopoVendedores
            ? { vendedorId: { in: recorte.escopoVendedores } }
            : {}),
          ...(recorte.clienteId ? { clienteId: recorte.clienteId } : {}),
        },
        include: { cliente: true, contaBancaria: true },
      });
      if (!encontrado) throw new NotFoundException('Título não encontrado');
      const calendario = await carregarCalendarioUtil(tx, empresaId);
      return { ...encontrado, vencimentoEfetivo: calendario.vencimento(encontrado.vencimento) };
    });

    const prazoMaximoReemissao = await this.parametros.obterNumero(
      empresaId,
      PARAMETRO_BOLETO_PRAZO_MAXIMO_REEMISSAO,
      60,
    );

    // Janela de reemissão: passados os dias configurados do vencimento a cobrança já está
    // em outro rito (negativação, protesto, acordo), e um boleto emitido aqui atropelaria isso.
    if (foraDoPrazoDeReemissao(titulo.vencimentoEfetivo, new Date(), prazoMaximoReemissao)) {
      throw new ConflictException(
        `O título ${titulo.numero} está vencido há mais de ${prazoMaximoReemissao} dias — ` +
          'a 2ª via não pode mais ser emitida pela plataforma. Fale com o financeiro.',
      );
    }

    const conta =
      titulo.contaBancaria ?? (await this.contas.contaPadrao(empresaId));
    if (!conta) {
      throw new ConflictException(
        'Nenhuma conta bancária cadastrada como padrão. Cadastre o convênio de ' +
          'cobrança em Administração › Contas Bancárias para emitir boletos.',
      );
    }

    // A empresa emitente não é tabela de tenant (não tem empresaId); é lida
    // fora da transação, como no PDF do orçamento.
    const empresa = await this.prisma.empresa.findFirst({
      where: { id: empresaId, deletedAt: null },
    });

    const saldo = Number(titulo.saldo) > 0 ? Number(titulo.saldo) : Number(titulo.valor);
    const emAtraso = diasEmAtraso(titulo.vencimentoEfetivo) > 0;
    const usarAtualizado = opcoes.atualizado !== false && emAtraso;
    const encargos = usarAtualizado
      ? calcularEncargos({
          saldo,
          vencimento: titulo.vencimentoEfetivo,
          multaValor: titulo.multaValor,
          jurosValorDia: titulo.jurosValorDia,
        })
      : {
          valor: saldo,
          saldo,
          multa: 0,
          juros: 0,
          diasAtraso: 0,
          atualizadoAte: inicioDoDia(),
        };
    const valor = encargos.valor;
    const dataVencimentoBoleto = usarAtualizado ? encargos.atualizadoAte : titulo.vencimento;
    const marcaDagua = titulo.dtBaixa ? 'TÍTULO BAIXADO' : null;

    // Número como sai impresso na ficha e no histórico do cliente — uma
    // definição só, para os dois não divergirem.
    const numeroDocumento = [titulo.numero, titulo.parcela]
      .filter(Boolean)
      .join('/');

    try {
      // Precedência em todo campo abaixo: **título, depois conta, depois
      // empresa**. Quem registrou o boleto no banco foi o ERP, e o papel na mão
      // do cliente foi impresso com os dados dele. A conta de cobrança segue
      // valendo para título antigo, que não traz o desenho completo.
      const boleto = await montarBoletoPdf({
        banco: {
          codigo: titulo.banco ?? conta.banco,
          nome:
            titulo.bancoCodigoCompensacao ??
            titulo.bancoNome ??
            nomeBanco(titulo.banco ?? conta.banco),
          logoUrl: conta.logoUrl,
        },
        beneficiario: {
          nome:
            titulo.beneficiarioNome ?? conta.beneficiarioNome ?? empresa?.razaoSocial ?? '',
          documento:
            titulo.beneficiarioDocumento ??
            conta.beneficiarioDocumento ??
            empresa?.cnpj ??
            null,
          endereco:
            titulo.beneficiarioEndereco ||
            conta.beneficiarioEndereco ||
            [empresa?.endereco, empresa?.bairro, empresa?.municipio, empresa?.uf]
              .filter(Boolean)
              .join(', ') ||
            null,
          agenciaConta: formatarAgenciaConta(titulo, conta),
        },
        pagador: {
          codigo: codigoClienteErp(
            titulo.cliente?.chave,
            titulo.cliente?.codigoErp,
          ),
          nome: titulo.cliente?.razaoSocial ?? 'Cliente não identificado',
          documento: titulo.cliente?.cnpjCpf ?? null,
          endereco: titulo.cliente?.endereco ?? null,
          bairro: titulo.cliente?.bairro ?? null,
          municipio: titulo.cliente?.municipio ?? null,
          uf: titulo.cliente?.uf ?? null,
          cep: titulo.cliente?.cep ?? null,
        },
        titulo: {
          numeroDocumento,
          vencimento: dataVencimentoBoleto,
          emissao: titulo.emissao,
          valor,
          carteira: titulo.carteira ?? conta.carteira,
          especieDocumento: titulo.especieDocumento ?? conta.especieDocumento,
          aceite: titulo.aceite ?? conta.aceite,
          impressoPor: quem.tipo === 'usuario' ? quem.user.nome : 'Plataforma',
        },
        localPagamento: titulo.localPagamento ?? conta.localPagamento,
        instrucoes: montarInstrucoes(titulo, conta, usarAtualizado),
        demonstrativo: conta.demonstrativo,
        marcaDagua,
        codigo: {
          banco: titulo.banco ?? conta.banco,
          agencia: titulo.agencia ?? conta.agencia,
          conta: titulo.conta ?? conta.conta,
          carteira: titulo.carteira ?? conta.carteira,
          nossoNumero: titulo.nossoNumero ?? '',
          vencimento: dataVencimentoBoleto,
          valor,
          codigoBarrasErp: usarAtualizado ? null : titulo.codigoBarras,
          linhaDigitavelErp: usarAtualizado ? null : titulo.linhaDigitavel,
        },
      });

      // Registrado **depois** de o PDF existir: se a montagem falhasse, o
      // histórico do cliente ficaria com um "boleto gerado" que ninguém
      // recebeu.
      if (opcoes.registrarEvento !== false) {
        await this.prisma.withTenant(empresaId, (tx) =>
          registrarAtividadeDocumento(tx, {
            empresaId,
            autor: autorDoEvento(quem),
            evento: 'boleto_gerado',
            clienteId: titulo.clienteId,
            vendedorId: titulo.vendedorId,
            numero: numeroDocumento,
            descricao: this.descreverBoleto(titulo.vencimento, encargos),
          }),
        );
      }

      return {
        ...boleto,
        nomeArquivo: `boleto-${titulo.numero}${titulo.parcela ?? ''}.pdf`,
        numero: titulo.numero,
        numeroDocumento,
        clienteId: titulo.clienteId,
        vendedorId: titulo.vendedorId,
        vencimento: titulo.vencimento,
        valor,
        encargos,
      };
    } catch (erro) {
      if (erro instanceof BoletoInvalidoError) {
        throw new ConflictException(
          `Não foi possível emitir o boleto do título ${titulo.numero}: ${erro.message}`,
        );
      }
      throw erro;
    }
  }

  /**
   * A linha que resume o boleto no histórico do cliente.
   *
   * Traz a composição quando há atraso: quem lê o histórico meses depois
   * precisa saber por que aquele boleto saiu com valor diferente do título.
   */
  descreverBoleto(vencimento: Date | null, encargos: EncargosCalculados) {
    const partes = [
      `Venc. ${vencimento ? vencimento.toLocaleDateString('pt-BR') : 'sem data'}`,
      real(encargos.valor),
    ];
    if (encargos.diasAtraso > 0) {
      partes.push(
        `valor atualizado — ${encargos.diasAtraso} dia(s) de atraso ` +
          `(original ${real(encargos.saldo)}, multa ${real(encargos.multa)}, ` +
          `juros ${real(encargos.juros)})`,
      );
    }
    return partes.join(' · ');
  }
}

/** Nome impresso no cabeçalho da ficha. Só os bancos com gerador implementado. */
function nomeBanco(codigo: string): string {
  return codigo === '237' ? 'BRADESCO' : codigo;
}

/**
 * Agência e conta formatadas no padrão do ERP (ex.: 2201-2/00145750).
 */
function formatarAgenciaConta(
  titulo: {
    agencia: string | null;
    agenciaDv: string | null;
    conta: string | null;
    contaDv: string | null;
  },
  conta: {
    agencia: string;
    agenciaDv: string | null;
    conta: string;
    contaDv: string | null;
  },
) {
  const origem =
    titulo.agencia && titulo.conta
      ? {
          agencia: titulo.agencia,
          agenciaDv: titulo.agenciaDv,
          conta: titulo.conta,
          contaDv: titulo.contaDv,
        }
      : conta;

  const agenciaStr = (origem.agencia ?? '').trim();
  const agenciaDvStr = (origem.agenciaDv ?? '').trim();
  const contaStr = (origem.conta ?? '').trim();
  const contaDvStr = (origem.contaDv ?? '').trim();

  const agencia = agenciaDvStr ? `${agenciaStr}-${agenciaDvStr}` : agenciaStr;

  // No ERP Bradesco, Agência/Código Beneficiário é impresso como 2201-2/00145750
  // (conta com 7 dígitos + DV = 8 dígitos sem espaço)
  const contaDigitos = contaStr.replace(/\D/g, '');
  let contaFormatada = contaStr;
  if (contaDvStr) {
    const comDv = `${contaDigitos}${contaDvStr}`;
    contaFormatada = comDv.length < 8 ? comDv.padStart(8, '0') : comDv;
  } else if (contaDigitos.length < 8) {
    contaFormatada = contaDigitos.padStart(8, '0');
  }

  return `${agencia}/${contaFormatada}`;
}

/**
 * Código-loja do cliente como o ERP imprime no boleto (`004199-01`).
 *
 * A chave de integração é `filial-código-loja` — com a filial vazia quando o
 * cadastro é compartilhado (`  -004199-01`). Sem chave nesse formato, vale o
 * `codigoErp`, que é o código e a loja juntos.
 */
function codigoClienteErp(
  chave: string | null | undefined,
  codigoErp: string | null | undefined,
): string | null {
  const partes = (chave ?? '').split('-').map((p) => p.trim());
  if (partes.length >= 3 && partes[1] && partes[2]) {
    return `${partes[1]}-${partes[2]}`;
  }
  return codigoErp?.trim() || null;
}

/**
 * Linha de encargo que a própria plataforma monta (juros ao dia e multa).
 *
 * O ERP manda as mesmas duas linhas nas instruções do título (`BJInstrBol`,
 * no BJPLA003), sem acento — somadas às daqui, saíam duplicadas no boleto.
 */
function ehLinhaDeEncargo(linha: string): boolean {
  const semAcento = linha
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();
  return (
    semAcento.startsWith('importancia por dia de atraso') ||
    semAcento.startsWith('apos vencimento cobrar multa')
  );
}

/**
 * Instruções ao caixa, na ordem do boleto do ERP: as linhas de encargo, as
 * demais instruções do título e da conta (sem repetir os encargos), o
 * protesto, e por fim a marca de 2ª via.
 */
export function montarInstrucoes(
  titulo: {
    instrucoes: string | null;
    multaValor: number | null;
    jurosValorDia: number | null;
  },
  conta: {
    instrucoes: string | null;
    diasProtesto: number | null;
  },
  usarAtualizado?: boolean,
): string[] {
  const linhas: string[] = [];

  // 1. Instruções de encargo (formato do ERP Bradesco). Só o que o ERP mandou
  // no título: o percentual da conta não entra (ver calcularEncargos).
  const jurosDia = titulo.jurosValorDia ?? 0;
  const multaVal = titulo.multaValor ?? 0;

  if (jurosDia > 0) {
    linhas.push(`Importancia por Dia de Atraso de ${moedaFormato(jurosDia)}`);
  }
  if (multaVal > 0) {
    linhas.push(`Após Vencimento Cobrar Multa de ${moedaFormato(multaVal)}`);
  }

  // 2. Demais instruções do título e da conta — o desconto, por exemplo. As de
  // encargo já saíram acima, calculadas aqui.
  const extras = [
    ...(titulo.instrucoes ?? '').split(/\r?\n/),
    ...(conta.instrucoes ?? '').split(/\r?\n/),
  ].filter((l) => !ehLinhaDeEncargo(l));
  linhas.push(...extras);

  if (conta.diasProtesto) {
    linhas.push(
      `Protestar após ${conta.diasProtesto} dias corridos do vencimento.`,
    );
  }

  // 3. A marca de 2ª via, e o aviso quando o valor foi atualizado
  linhas.push(' - - - 2º Via - - -');

  if (usarAtualizado) {
    linhas.push('Boleto atualizado para pagamento apenas nesta data.');
  }

  return linhas.filter((l) => l.trim().length > 0);
}

function moedaFormato(valor: number): string {
  return `R$ ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const real = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
