import { createHash, randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  TIPOS_AVISO_TRANSPORTADORA,
  type AvisoRecebido,
  type FaturaFrete,
  type TipoAvisoTransportadora,
  type TransportadoraIntegracaoConfig,
} from '@plataforma/contracts';
import { armazenamento } from '../../common/armazenamento/armazenamento';
import {
  Prisma,
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import {
  CentralNotasService,
  decodificarXml,
} from '../central-notas/central-notas.service';
import { lerDocumentoFiscal } from '../central-notas/documento-xml';
import { NfeXmlInvalidoError } from '../notas-saida/nfe-xml';
import { raizCnpj } from '../rastreio/entrega';
import { mesclarEventos } from '../rastreio/eventos';
import { dadosDosEventos, travarEventos } from '../rastreio/rastreio.service';
import { lerIntegracao } from '../rastreio/transportadora-acesso';
import {
  itensDoEnvio,
  lerCtes,
  lerFaturas,
  lerOcorrencia,
  type FaturaLida,
  type OcorrenciaLida,
} from './ssw-avisos';

export const hashDoToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_ITENS = 100;
/** Sem a chave, o número da nota se repete com o tempo: só as recentes. */
const DIAS_PELO_NUMERO = 120;

const LIGADO: Record<
  TipoAvisoTransportadora,
  keyof TransportadoraIntegracaoConfig
> = {
  ocorrencias: 'receberOcorrencias',
  cte: 'receberCte',
  faturas: 'receberFaturas',
};

const ehTipo = (t: string): t is TipoAvisoTransportadora =>
  (TIPOS_AVISO_TRANSPORTADORA as readonly string[]).includes(t);

type Transportadora = { id: string; empresaId: string; cnpjCpf: string | null };
type Nota = {
  id: string;
  origem: 'venda' | 'compra';
  entregaCanhoto: string | null;
  entregaSituacao: string | null;
};
/** O que deu cada item do envio. `ref` é o número da nota ou da fatura. */
type Item = { ok: boolean; mensagem: string; ref?: string; pedido?: string };
export type RespostaAviso = { status: number; corpo: unknown };

/**
 * O que as transportadoras mandam sozinhas. Quem chama é o sistema delas, sem
 * login: o endereço leva um token por transportadora, e o token leva a empresa,
 * porque a RLS precisa dela para ler qualquer coisa.
 */
@Injectable()
export class AvisosService {
  private readonly logger = new Logger(AvisosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly central: CentralNotasService,
  ) {}

  /** Não lança: o erro iria para o log de erros com o token no endereço. */
  async receber(
    token: string,
    tipo: string,
    corpo: unknown,
  ): Promise<RespostaAviso> {
    if (!ehTipo(tipo)) return { status: 404, corpo: [] };
    let t: Transportadora | null = null;
    try {
      t = await this.transportadora(token, tipo);
      if (!t) {
        return this.resposta(tipo, 404, [
          { ok: false, mensagem: 'ENDERECO NAO ENCONTRADO OU DESATIVADO' },
        ]);
      }
      const itens = await this.processar(t, tipo, corpo);
      const falhas = itens.filter((i) => !i.ok);
      await this.registrar(t, tipo, {
        em: new Date().toISOString(),
        ok: !falhas.length,
        mensagem: (falhas[0] ?? itens[0]).mensagem.slice(0, 300),
      });
      // 400 faz a transportadora mandar de novo; o que já entrou não duplica.
      return this.resposta(tipo, falhas.length ? 400 : 200, itens);
    } catch (e) {
      this.logger.error(
        `Aviso de transportadora (${tipo}, ${t?.id ?? 'não identificada'}) falhou: ${e instanceof Error ? e.message : 'erro desconhecido'}`,
      );
      return this.resposta(tipo, 500, [
        { ok: false, mensagem: 'ERRO INTERNO, TENTE NOVAMENTE' },
      ]);
    }
  }

  private async transportadora(
    token: string,
    tipo: TipoAvisoTransportadora,
  ): Promise<Transportadora | null> {
    const empresaId = token.split('.')[0];
    if (!UUID.test(empresaId) || token.length > 200) return null;
    const t = await this.prisma.withTenant(empresaId, (tx) =>
      tx.transportadora.findFirst({
        where: {
          empresaId,
          avisoTokenHash: hashDoToken(token),
          deletedAt: null,
        },
        select: { id: true, empresaId: true, cnpjCpf: true, integracao: true },
      }),
    );
    return t && lerIntegracao(t.integracao)[LIGADO[tipo]] ? t : null;
  }

  private async processar(
    t: Transportadora,
    tipo: TipoAvisoTransportadora,
    corpo: unknown,
  ): Promise<Item[]> {
    if (tipo === 'faturas') return this.faturas(t, corpo);
    if (itensDoEnvio(corpo).length > MAX_ITENS) {
      return [
        { ok: false, mensagem: `MAXIMO DE ${MAX_ITENS} ITENS POR ENVIO` },
      ];
    }
    const itens: Item[] = [];
    if (tipo === 'cte') {
      for (const xml of lerCtes(corpo)) itens.push(await this.cte(t, xml));
    } else {
      for (const item of itensDoEnvio(corpo)) {
        const lida = lerOcorrencia(item);
        itens.push(
          typeof lida === 'string'
            ? { ok: false, mensagem: lida }
            : await this.ocorrencia(t, lida),
        );
      }
    }
    return itens.length ? itens : [{ ok: false, mensagem: 'ENVIO VAZIO' }];
  }

  // ------------------------------------------------------------ ocorrências

  private async ocorrencia(
    t: Transportadora,
    o: OcorrenciaLida,
  ): Promise<Item> {
    const { empresaId } = t;
    const resultado = { ref: o.numero ?? undefined, pedido: o.pedido };
    const nota = await this.prisma.withTenant(empresaId, (tx) =>
      this.acharNota(tx, t, o),
    );
    if (!nota) {
      return {
        ok: false,
        mensagem: 'NOTA FISCAL NAO ENCONTRADA',
        ...resultado,
      };
    }
    if (
      nota.entregaSituacao === 'propria' ||
      nota.entregaSituacao === 'retira'
    ) {
      return {
        ok: false,
        mensagem: 'NOTA FISCAL SEM TRANSPORTADORA',
        ...resultado,
      };
    }

    let canhoto: string | null = null;
    if (o.canhoto && !nota.entregaCanhoto) {
      const chave = `canhotos/${empresaId}/${randomUUID()}.${o.canhoto.extensao}`;
      await armazenamento().gravar(
        chave,
        o.canhoto.conteudo,
        o.canhoto.extensao === 'png' ? 'image/png' : 'image/jpeg',
      );
      canhoto = `/uploads/${chave}`;
    }
    const where = { id: nota.id, empresaId };
    await this.prisma.withTenant(empresaId, async (tx) => {
      const eventos = mesclarEventos(
        await travarEventos(tx, empresaId, nota),
        [o.evento],
        'aviso',
      );
      const data = {
        ...dadosDosEventos(eventos),
        rastreioErro: null,
        ...(canhoto ? { entregaCanhoto: canhoto } : {}),
        ...(o.agendadaPara
          ? { entregaAgendadaEm: new Date(`${o.agendadaPara}Z`) }
          : {}),
      };
      await (nota.origem === 'venda'
        ? tx.notaSaida.updateMany({ where, data })
        : tx.documentoRecebido.updateMany({ where, data }));
    });
    return {
      ok: true,
      mensagem: 'OCORRENCIA PROCESSADA COM SUCESSO',
      ...resultado,
    };
  }

  /**
   * Pela chave, que é única. Sem ela, por número e série, e só se for uma nota
   * recente desta mesma transportadora e não houver dúvida de qual é.
   */
  private async acharNota(
    tx: TenantTx,
    t: Transportadora,
    o: OcorrenciaLida,
  ): Promise<Nota | null> {
    const base = { empresaId: t.empresaId, deletedAt: null };
    const select = {
      id: true,
      entregaCanhoto: true,
      entregaSituacao: true,
    } as const;
    if (o.chaveNfe) {
      const venda = await tx.notaSaida.findFirst({
        where: { ...base, chaveNfe: o.chaveNfe },
        select,
      });
      if (venda) return { ...venda, origem: 'venda' };
      const compra = await tx.documentoRecebido.findFirst({
        where: { ...base, chave: o.chaveNfe, modelo: '55' },
        select,
      });
      return compra && { ...compra, origem: 'compra' };
    }
    const raiz = raizCnpj(t.cnpjCpf);
    if (!raiz || !o.numero) return null;
    const desde = new Date(Date.now() - DIAS_PELO_NUMERO * 86_400_000);
    const semZeros = (v: string | null) => (v ?? '').trim().replace(/^0+/, '');
    const notas = await tx.notaSaida.findMany({
      where: {
        ...base,
        numero: { endsWith: o.numero },
        transportadoraDocumento: { startsWith: raiz },
        dtEmissao: { gte: desde },
      },
      select: { ...select, numero: true, serie: true },
    });
    const iguais = notas.filter(
      (n) =>
        semZeros(n.numero) === o.numero &&
        (!o.serie || semZeros(n.serie) === semZeros(o.serie)),
    );
    return iguais.length === 1
      ? {
          id: iguais[0].id,
          entregaCanhoto: iguais[0].entregaCanhoto,
          entregaSituacao: iguais[0].entregaSituacao,
          origem: 'venda',
        }
      : null;
  }

  // ------------------------------------------------------------------- CT-e

  private async cte(t: Transportadora, xml: Buffer): Promise<Item> {
    try {
      const conteudo = decodificarXml(xml);
      const lido = lerDocumentoFiscal(conteudo);
      if (lido.modelo !== '57' && lido.modelo !== '67') {
        return { ok: false, mensagem: 'O XML NAO E DE CTE' };
      }
      if (lido.situacaoSefaz !== 'autorizada') {
        return { ok: false, mensagem: 'CTE SEM PROTOCOLO DE AUTORIZACAO' };
      }
      const raiz = raizCnpj(t.cnpjCpf);
      if (!raiz || raizCnpj(lido.emitente.documento) !== raiz) {
        return { ok: false, mensagem: 'CTE DE OUTRA TRANSPORTADORA' };
      }
      const r = await this.central.gravar(
        t.empresaId,
        lido,
        conteudo,
        'transportadora',
        'transportadora',
      );
      return r.situacao === 'recusado'
        ? { ok: false, mensagem: r.mensagem }
        : { ok: true, mensagem: 'ENVIO PROCESSADO COM SUCESSO' };
    } catch (e) {
      if (e instanceof NfeXmlInvalidoError) {
        return { ok: false, mensagem: e.message };
      }
      throw e;
    }
  }

  // ---------------------------------------------------------------- faturas

  private async faturas(t: Transportadora, corpo: unknown): Promise<Item[]> {
    const lidas = lerFaturas(corpo);
    if (typeof lidas === 'string') return [{ ok: false, mensagem: lidas }];
    const empresa = await this.prisma.empresa.findUnique({
      where: { id: t.empresaId },
      select: { cnpj: true },
    });
    const itens: Item[] = [];
    for (const f of lidas) itens.push(await this.fatura(t, empresa?.cnpj, f));
    return itens;
  }

  /** A fatura fica em cada CT-e que ela cobra: é lá que se confere o valor. */
  private async fatura(
    t: Transportadora,
    cnpjEmpresa: string | undefined,
    f: FaturaLida,
  ): Promise<Item> {
    const ref = f.numero;
    const raiz = raizCnpj(t.cnpjCpf);
    if (!f.numero) return { ok: false, mensagem: 'FATURA SEM NUMERO' };
    if (!raiz || raizCnpj(f.cnpj) !== raiz) {
      return { ok: false, mensagem: 'FATURA DE OUTRA TRANSPORTADORA', ref };
    }
    if (raizCnpj(f.cnpjSacado) !== raizCnpj(cnpjEmpresa)) {
      return { ok: false, mensagem: 'FATURA DE OUTRO CLIENTE', ref };
    }
    const faltam = await this.prisma.withTenant(t.empresaId, async (tx) => {
      let sem = 0;
      for (const c of f.ctes) {
        const fatura: FaturaFrete = {
          numero: f.numero,
          emissao: f.emissao,
          vencimento: f.vencimento,
          valorFatura: f.valor,
          valorCobrado: c.valor,
          link: f.link,
        };
        const { count } = await tx.documentoRecebido.updateMany({
          where: {
            empresaId: t.empresaId,
            deletedAt: null,
            modelo: { in: ['57', '67'] },
            emitenteDocumento: { startsWith: raiz },
            ...(c.chave
              ? { chave: c.chave }
              : c.numero
                ? { numero: c.numero, ...(c.serie ? { serie: c.serie } : {}) }
                : { chave: '' }),
          },
          data: { faturaFrete: fatura },
        });
        if (!count) sem++;
      }
      return sem;
    });
    // Os demais ficaram gravados; no reenvio entram os que faltam.
    if (faltam) {
      return {
        ok: false,
        mensagem: `${faltam} DE ${f.ctes.length} CTE DA FATURA ${f.numero} AINDA NAO CHEGARAM`,
        ref,
      };
    }
    return { ok: true, mensagem: `FATURA ${f.numero} RECEBIDA`, ref };
  }

  // --------------------------------------------------------------- resposta

  private registrar(
    t: Transportadora,
    tipo: TipoAvisoTransportadora,
    aviso: AvisoRecebido,
  ) {
    const novo = JSON.stringify({ [tipo]: aviso });
    // Só a chave deste tipo: os outros podem estar chegando agora.
    return this.prisma.withTenant(t.empresaId, (tx) =>
      tx.$executeRaw(Prisma.sql`
        UPDATE "transportadoras"
           SET "avisosRecebidos" = COALESCE("avisosRecebidos", '{}'::jsonb) || ${novo}::jsonb
         WHERE "id" = ${t.id} AND "empresaId" = ${t.empresaId}`),
    );
  }

  /** O formato que o SSW lê para dar o envio como feito. */
  private resposta(
    tipo: TipoAvisoTransportadora,
    status: number,
    itens: Item[],
  ): RespostaAviso {
    const [data, hora] = new Date()
      .toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' })
      .split(' ');
    const dataHora = `${data.split('-').reverse().join('-')} ${hora}`;
    return {
      status,
      corpo: itens.map((i) => ({
        retorno: {
          codigo: i.ok ? 200 : status === 200 ? 400 : status,
          descricao: i.mensagem,
          ...(tipo === 'ocorrencias'
            ? { numeroNFe: Number(i.ref) || '', pedido: i.pedido ?? '' }
            : {}),
          ...(tipo === 'faturas' ? { numeroFatura: i.ref ?? '' } : {}),
          ...(tipo !== 'faturas' ? { dataHora } : {}),
          ...(tipo !== 'cte'
            ? { protocolo: i.ok ? String(Date.now()) : '' }
            : {}),
        },
      })),
    };
  }
}
