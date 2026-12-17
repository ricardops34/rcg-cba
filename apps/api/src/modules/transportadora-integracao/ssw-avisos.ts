import type { EventoEntrega } from '@plataforma/contracts';
import { normalizar } from '../rastreio/entrega';

/**
 * O que a transportadora manda sozinha (programas EDI do SSW: ocorrências
 * SSW2181, CT-e SSW3189 e faturas SSW2658). Escrito pela documentação
 * (ssw.inf.br/ajuda); nenhum envio real foi visto ainda.
 */

type Json = Record<string, unknown>;
const objeto = (v: unknown): Json =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {};
const txt = (v: unknown, max = 200): string | null => {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v : '';
  return s.trim().slice(0, max) || null;
};
const digitos = (v: unknown) => (txt(v, 60) ?? '').replace(/\D/g, '');
const valor = (v: unknown) => {
  const n = Number((txt(v, 30) ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

/** A documentação mostra um item por envio, mas não garante: aceita lista. */
export const itensDoEnvio = (corpo: unknown): Json[] =>
  (Array.isArray(corpo) ? corpo : [corpo]).map(objeto);

/** "18-06-2019 16:20:41" → "2019-06-18T16:20:41", na hora local dela. */
function dataHora(v: unknown): string | null {
  const m =
    /^(\d{2})[-/](\d{2})[-/](\d{4})(?: (\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(
      txt(v, 30) ?? '',
    );
  if (!m) return null;
  const [, d, mes, a, h = '00', min = '00', s = '00'] = m;
  const iso = `${a}-${mes}-${d}T${h}:${min}:${s}`;
  return Number.isNaN(Date.parse(`${iso}Z`)) ? null : iso;
}

/** "20220603" ou "2022-06-03" → AAAA-MM-DD. */
function dia(v: unknown): string | null {
  const d = digitos(v);
  const iso = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  return d.length === 8 && !Number.isNaN(Date.parse(iso)) ? iso : null;
}

/** O link vem codificado e com `&amp;`; só https vira link na tela. */
export function lerLink(v: unknown): string | null {
  let s = txt(v, 2000);
  if (!s) return null;
  if (/^https?%3A/i.test(s)) {
    try {
      s = decodeURIComponent(s);
    } catch {
      return null;
    }
  }
  s = s.replace(/&amp;/g, '&');
  return /^https:\/\/[^\s<>"']+$/i.test(s) && s.length <= 1000 ? s : null;
}

const NAO_ENTREGOU =
  /\bNAO\b|RECUS|DEVOL|INSUCESSO|TENTATIVA|AUSENTE|FECHAD|EXTRAVI|AVARI|ROUB|SINISTR|PARCIAL|CANCEL|RETID|PENDEN|ENDERECO/;
const ENTREGOU =
  /\bENTREGUE\b|ENTREGA (REALIZADA|EFETUADA|EFETIVADA)|BAIXA REALIZADA/;
/** Entregue a outra transportadora ou filial, ou ainda por entregar. */
const AINDA_NAO =
  /PARCEIR|REDESPACH|UNIDADE|FILIAL|TRANSPORTADOR|SERA ENTREGUE|A SER ENTREGUE/;
const ANDAMENTO =
  /EMITID|AUTORIZAD|COLET|SAIDA|SAIU|CHEGAD|TRANSIT|TRANSFER|ROTA|ROMANE|MANIFEST|EMBARC|CARREG|AGENDA|COMPROVANTE|PREVISAO|DISPONIVEL|PARCEIR|REDESPACH/;

/**
 * O número da ocorrência muda de transportadora para transportadora, então a
 * classificação é pelo texto. O que não se reconhece vira ocorrência, para
 * alguém olhar: a mesma regra da consulta.
 */
export function tipoDaOcorrencia(descricao: string): string {
  const t = normalizar(descricao);
  if (NAO_ENTREGOU.test(t)) return 'Ocorrência';
  if (ENTREGOU.test(t) && !AINDA_NAO.test(t)) return 'Entrega';
  return ANDAMENTO.test(t) || ENTREGOU.test(t) ? 'Informativo' : 'Ocorrência';
}

export type OcorrenciaLida = {
  chaveNfe: string | null;
  numero: string | null;
  serie: string | null;
  /** CNPJ de quem envia; ausente não impede. */
  cnpj: string | null;
  pedido: string;
  evento: EventoEntrega;
  agendadaPara: string | null;
  canhoto: { conteudo: Buffer; extensao: 'jpg' | 'png' } | null;
};

/** Teto da foto do canhoto. */
const CANHOTO_MAX_BYTES = 5 * 1024 * 1024;

/** A foto, conferida pelos primeiros bytes: o tipo declarado é de quem envia. */
export function lerCanhoto(v: unknown): OcorrenciaLida['canhoto'] {
  if (typeof v !== 'string' || v.length > (CANHOTO_MAX_BYTES * 4) / 3 + 200) {
    return null;
  }
  const b64 = v.replace(/^data:[^,]*,/, '').replace(/\s/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
  const conteudo = Buffer.from(b64, 'base64');
  const inicio = conteudo.subarray(0, 4).toString('hex');
  if (inicio.startsWith('ffd8ff')) return { conteudo, extensao: 'jpg' };
  if (inicio === '89504e47') return { conteudo, extensao: 'png' };
  return null;
}

/** Uma ocorrência, ou o motivo de não servir. */
export function lerOcorrencia(item: Json): OcorrenciaLida | string {
  const nf = objeto(item.nf);
  const o = objeto(item.ocorrencia);
  const em = dataHora(o.dataHoraEvento);
  const descricao = txt(o.descricao);
  if (!em || !descricao) return 'OCORRENCIA SEM DATA OU DESCRICAO';
  const chave = digitos(nf.chaveNFe);
  const numero = digitos(nf.numeroNFe).replace(/^0+/, '');
  if (chave.length !== 44 && !numero) return 'NOTA FISCAL NAO INFORMADA';
  const complemento = txt(o.complemento, 200);
  return {
    chaveNfe: chave.length === 44 ? chave : null,
    numero: numero || null,
    serie: txt(nf.serieNFe, 3),
    cnpj: digitos(item.cnpjTransportadora) || null,
    pedido: txt(nf.pedido, 30) ?? '',
    evento: {
      em,
      tipo: tipoDaOcorrencia(descricao),
      descricao: complemento ? `${descricao}: ${complemento}` : descricao,
      cidade: null,
      // O documento de quem recebeu (`docRecebedor`) não é guardado (LGPD).
      recebedor: txt(o.nomeRecebedor, 80),
      comprovante: lerLink(o.linkComprovante),
      origem: 'aviso',
    },
    agendadaPara: dataHora(o.dataHoraAgendamento),
    canhoto: lerCanhoto(o.imagemComprovante),
  };
}

export type FaturaLida = {
  cnpj: string;
  cnpjSacado: string;
  numero: string;
  emissao: string | null;
  vencimento: string | null;
  valor: number;
  link: string | null;
  ctes: {
    chave: string | null;
    numero: string | null;
    serie: string | null;
    valor: number;
  }[];
};

/** As faturas do envio, ou o motivo de não servir. */
export function lerFaturas(corpo: unknown): FaturaLida[] | string {
  const faturas = itensDoEnvio(corpo).flatMap((c) =>
    Array.isArray(c.DetalheFatura) ? c.DetalheFatura.map(objeto) : [],
  );
  if (!faturas.length) return 'ENVIO SEM FATURA';
  if (faturas.length > 100) return 'FATURAS DEMAIS NUM ENVIO SO';
  return faturas.map((f) => ({
    cnpj: digitos(f.cnpj),
    cnpjSacado: digitos(f.cnpjSacado),
    numero: txt(f.numeroDaFatura, 30) ?? '',
    emissao: dia(f.dataEmissaoDaFatura),
    vencimento: dia(f.dataVencimento),
    valor: valor(f.valorTotalDaFatura),
    link: lerLink(f.urlImpressao),
    ctes: (Array.isArray(f.ctrc) ? f.ctrc.map(objeto) : [])
      .slice(0, 2000)
      .map((c) => {
        const chave = digitos(c.ctrcChaveCte);
        return {
          chave: chave.length === 44 ? chave : null,
          numero: digitos(c.ctrcNumeroCte).replace(/^0+/, '') || null,
          serie: digitos(c.ctrcSerieCte).replace(/^0+/, '') || null,
          valor: valor(c.ctrcValorFrete),
        };
      }),
  }));
}

/** O XML do CT-e de cada item do envio. */
export function lerCtes(corpo: unknown): Buffer[] {
  return itensDoEnvio(corpo).flatMap((i) => {
    const b64 = objeto(i.cte).xmlBase64;
    return typeof b64 === 'string' && b64
      ? [Buffer.from(b64.replace(/\s/g, ''), 'base64')]
      : [];
  });
}
