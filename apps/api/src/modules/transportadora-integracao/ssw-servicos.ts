import type {
  FreteCotacao,
  FreteCotar,
  NotaColeta,
  NotaEnviarTransportadora,
  TransportadoraIntegracaoConfig,
} from '@plataforma/contracts';
import { lerXml, type NfeDados, type NoXml } from '../notas-saida/nfe-xml';
import { normalizar } from '../rastreio/entrega';
import { escapar } from '../rastreio/fl';
import { postarNoServico } from '../rastreio/servico-externo';

/**
 * Serviços do SSW que a plataforma chama: cotação, coleta e envio das notas.
 * Cada transportadora libera o seu domínio, usuário e senha. Escrito pela
 * documentação (ssw.inf.br/ajuda); só a recusa de login foi vista de verdade.
 */
export type AcessoSswServicos = Pick<
  TransportadoraIntegracaoConfig,
  'dominio' | 'usuario' | 'mercadoria'
> & { senha: string };

/** `duvida`: caiu depois de enviar; pode ter sido feito lá. */
export type Resultado<T> =
  ({ ok: true } & T) | { ok: false; motivo: string; duvida?: boolean };

const digitos = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '');

// ------------------------------------------------------------------- SOAP

type Parametro = [nome: string, tipo: string, valor: string | number];

function achar(no: NoXml, nome: string): NoXml | null {
  for (const f of no.filhos) {
    if (f.nome.toLowerCase() === nome.toLowerCase()) return f;
    const a = achar(f, nome);
    if (a) return a;
  }
  return null;
}
const campo = (no: NoXml, nome: string) => achar(no, nome)?.texto.trim() ?? '';

/** "N&Atilde;O" vem com a acentuação em HTML, dentro do XML. */
const semHtml = (s: string) =>
  s.replace(/&([a-z])(tilde|acute|circ|grave|cedil|uml);/gi, '$1');

/**
 * A resposta é um texto com outro XML dentro (cotação) ou a própria estrutura
 * (coleta): devolve o nó que tem `erro`.
 */
export function lerRespostaSoap(texto: string): NoXml | null {
  try {
    const raiz = lerXml(texto);
    if (achar(raiz, 'erro')) return raiz;
    const dentro = achar(raiz, 'return')?.texto;
    if (!dentro) return null;
    const interno = lerXml(dentro);
    return achar(interno, 'erro') ? interno : null;
  } catch {
    return null;
  }
}

async function soap(
  url: string,
  servico: 'sswCotacao' | 'sswColeta',
  metodo: 'cotar' | 'coletar',
  parametros: Parametro[],
): Promise<Resultado<{ no: NoXml }>> {
  const ns = `urn:sswinfbr.${servico}`;
  const corpo =
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"' +
    ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"' +
    ` xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:ssw="${ns}">` +
    '<soapenv:Body soapenv:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
    `<ssw:${metodo}>` +
    parametros
      .map(
        ([nome, tipo, v]) =>
          `<${nome} xsi:type="xsd:${tipo}">${escapar(String(v))}</${nome}>`,
      )
      .join('') +
    `</ssw:${metodo}></soapenv:Body></soapenv:Envelope>`;
  const r = await postarNoServico(url, corpo, {
    'Content-Type': 'text/xml; charset=utf-8',
    SOAPAction: `"${ns}#${metodo === 'cotar' ? 'cotacao' : 'coletar'}"`,
  });
  if (!r.ok) return { ok: false, motivo: r.motivo, duvida: r.semResposta };
  const no = lerRespostaSoap(r.texto);
  return no
    ? { ok: true, no }
    : {
        ok: false,
        motivo: `Resposta da transportadora não reconhecida (HTTP ${r.status})`,
        duvida: true,
      };
}

const mensagem = (no: NoXml, padrao: string) => {
  const m = semHtml(campo(no, 'mensagem')).slice(0, 300);
  return /(LOGIN|DOMINIO|SENHA) INVALID/i.test(m)
    ? 'A transportadora recusou o domínio, o usuário ou a senha'
    : m || padrao;
};

const acesso = (a: AcessoSswServicos): Parametro[] => [
  ['dominio', 'string', a.dominio],
  ['login', 'string', a.usuario],
  ['senha', 'string', a.senha],
];

// ----------------------------------------------------------------- cotação

/** Parcelas do frete, na ordem em que a tela mostra. */
const COMPONENTES: [string, string][] = [
  ['fretePeso', 'Frete peso'],
  ['freteValor', 'Frete valor'],
  ['pedagio', 'Pedágio'],
  ['gris', 'Gerenciamento de risco'],
  ['despacho', 'Despacho'],
  ['cat', 'Adicional de transporte'],
  ['itr', 'Incremento rodoviário'],
  ['tas', 'Taxa das secretarias de fazenda'],
  ['adiclocal', 'Adicional do local de entrega'],
  ['suframa', 'Suframa'],
  ['devcannf', 'Devolução do canhoto'],
  ['reembolso', 'Reembolso'],
  ['coleta', 'Coleta'],
  ['entrega', 'Entrega'],
  ['adicFrete', 'Adicional de frete'],
  ['trt', 'Restrição ao tráfego'],
  ['tar', 'Área de risco'],
  ['pos', 'Participação no seguro'],
  ['tdc', 'Difícil coleta'],
  ['entGeral', 'Difícil entrega'],
  ['agenda', 'Agendamento'],
  ['paletiz', 'Paletização'],
  ['separa', 'Separação'],
  ['capataz', 'Capatazia'],
  ['veicDedic', 'Veículo dedicado'],
  ['CO2', 'Compensação de CO2'],
  ['RDC', 'RDC'],
  ['seguroFluvial', 'Seguro fluvial'],
  ['redespFluvial', 'Redespacho fluvial'],
  ['outros', 'Outros'],
  ['impostos', 'Impostos'],
];

export function lerCotacao(
  no: NoXml,
): Omit<FreteCotacao, 'transportadoraId' | 'nome'> {
  // 0 calculou, 1 calculou com ressalva; negativo, não calculou.
  const erro = Number(campo(no, 'erro') || 'NaN');
  const total = Number(campo(no, 'totalFrete'));
  if (!(erro >= 0) || !(total > 0)) {
    return {
      total: null,
      prazoDias: null,
      previsao: null,
      componentes: [],
      mensagem: mensagem(no, 'A transportadora não calculou o frete'),
    };
  }
  const p = /^(\d{2})(\d{2})(\d{4})$/.exec(campo(no, 'dataPrevisao'));
  const prazo = Number(campo(no, 'prazo'));
  return {
    total,
    prazoDias: Number.isInteger(prazo) && prazo > 0 ? prazo : null,
    previsao: p ? `${p[3]}-${p[2]}-${p[1]}` : null,
    componentes: COMPONENTES.map(([tag, nome]) => ({
      nome,
      valor: Number(campo(no, tag)) || 0,
    })).filter((c) => c.valor > 0),
    mensagem: semHtml(campo(no, 'mensagem')).slice(0, 300) || null,
  };
}

export async function cotar(
  url: string,
  a: AcessoSswServicos,
  carga: FreteCotar & {
    cnpjPagador: string;
    cepOrigem: string;
    cnpjDestinatario: string | null;
  },
): Promise<Omit<FreteCotacao, 'transportadoraId' | 'nome'>> {
  const pagador = digitos(carga.cnpjPagador);
  const r = await soap(url, 'sswCotacao', 'cotar', [
    ...acesso(a),
    ['cnpjPagador', 'string', pagador],
    ['cepOrigem', 'integer', Number(digitos(carga.cepOrigem))],
    ['cepDestino', 'integer', Number(carga.cepDestino)],
    ['valorNF', 'decimal', carga.valor.toFixed(2)],
    ['quantidade', 'integer', carga.volumes],
    ['peso', 'decimal', carga.pesoKg.toFixed(3)],
    ['volume', 'decimal', 0],
    ['mercadoria', 'integer', a.mercadoria],
    ['cnpjDestinatario', 'string', digitos(carga.cnpjDestinatario)],
    ['cnpjRemetente', 'string', pagador],
  ]);
  if (r.ok) return lerCotacao(r.no);
  return {
    total: null,
    prazoDias: null,
    previsao: null,
    componentes: [],
    mensagem: r.motivo,
  };
}

// ------------------------------------------------------------------ coleta

/** CIF (0) e próprio: quem paga é a origem. FOB (1): o destino. */
const freteNoDestino = (nfe: NfeDados) =>
  nfe.transporte.modalidadeFrete === '1';

export async function pedirColeta(
  url: string,
  a: AcessoSswServicos,
  nfe: NfeDados,
  pedido: NotaColeta,
): Promise<Resultado<{ numero: string }>> {
  const e = nfe.destinatario.endereco;
  const entrega = [e.logradouro, e.numero, e.complemento, e.bairro]
    .filter(Boolean)
    .join(', ');
  const r = await soap(url, 'sswColeta', 'coletar', [
    ...acesso(a),
    ['cnpjRemetente', 'string', digitos(nfe.emitente.documento)],
    ['cnpjDestinatario', 'string', digitos(nfe.destinatario.documento)],
    ['numeroNF', 'string', nfe.numero ?? ''],
    ['tipoPagamento', 'string', freteNoDestino(nfe) ? 'D' : 'O'],
    ['enderecoEntrega', 'string', normalizar(entrega).slice(0, 100)],
    ['cepEntrega', 'integer', Number(digitos(e.cep))],
    ['solicitante', 'string', normalizar(pedido.solicitante)],
    ['limiteColeta', 'dateTime', `${pedido.limite}:00`],
    ['quantidade', 'integer', pedido.volumes],
    ['peso', 'decimal', pedido.pesoKg.toFixed(3)],
    ['observacao', 'string', normalizar(pedido.observacao)],
    ['valorMerc', 'decimal', (nfe.totais.valorTotal ?? 0).toFixed(2)],
    ['chaveNF', 'string', nfe.chave],
    ['reversa', 'string', 'N'],
  ]);
  if (!r.ok) return r;
  const numero = campo(r.no, 'numeroColeta');
  return campo(r.no, 'erro') === '0' && numero
    ? { ok: true, numero }
    : {
        ok: false,
        motivo: mensagem(r.no, 'A transportadora recusou a coleta'),
      };
}

// --------------------------------------------------------- envio das notas

/** Rua com até 50, e número com até 4: o maior vai junto da rua. */
function endereco(e: NfeDados['destinatario']['endereco']) {
  const numero = normalizar(e.numero);
  const cabe = numero.length <= 4;
  const rua = normalizar(e.logradouro);
  return {
    rua: cabe
      ? rua.slice(0, 50)
      : `${rua.slice(0, 49 - numero.length)} ${numero}`,
    numero: cabe ? numero || 'SN' : 'SN',
    ...(e.complemento
      ? { complemento: normalizar(e.complemento).slice(0, 30) }
      : {}),
    bairro: normalizar(e.bairro).slice(0, 10),
    cidade: normalizar(e.municipio),
    uf: e.uf ?? '',
    cep: Number(digitos(e.cep)),
  };
}

/** A nota no formato da transportadora, a partir do XML autorizado. */
export function notaParaEnvio(nfe: NfeDados, carga: NotaEnviarTransportadora) {
  const parte = (p: NfeDados['destinatario']) => ({
    cnpj: digitos(p.documento),
    nome: normalizar(p.nome),
    ...(digitos(p.inscricaoEstadual)
      ? { inscr: digitos(p.inscricaoEstadual) }
      : {}),
    endereco: endereco(p.endereco),
  });
  const [a, m, d] = (nfe.dataEmissao ?? '').slice(0, 10).split('-');
  return [
    {
      dados: [
        {
          remetente: parte(nfe.emitente),
          destinatario: [
            {
              ...parte(nfe.destinatario),
              nf: [
                {
                  condicaoFrete: freteNoDestino(nfe) ? 'FOB' : 'CIF',
                  numero: Number(nfe.numero),
                  serie: nfe.serie ?? '',
                  chaveNFe: nfe.chave,
                  dataEmissao: `${d}/${m}/${a}`,
                  qtdeVolumes: carga.volumes,
                  valorMercadoria: nfe.totais.valorTotal ?? 0,
                  pesoReal: carga.pesoKg,
                },
              ],
            },
          ],
        },
      ],
    },
  ];
}

const lerJson = (texto: string): unknown => {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
};

export async function enviarNota(
  urls: { token: string; notas: string },
  a: AcessoSswServicos,
  nfe: NfeDados,
  carga: NotaEnviarTransportadora,
): Promise<Resultado<{ protocolo: string | null }>> {
  const json = { 'Content-Type': 'application/json' };
  const t = await postarNoServico(
    urls.token,
    JSON.stringify({
      domain: a.dominio,
      username: a.usuario,
      password: a.senha,
      cnpj_edi: digitos(nfe.emitente.documento),
    }),
    json,
  );
  if (!t.ok) return { ok: false, motivo: t.motivo };
  const token = lerJson(t.texto) as {
    token?: unknown;
    message?: unknown;
  } | null;
  if (typeof token?.token !== 'string' || !token.token) {
    return {
      ok: false,
      motivo: `A transportadora não liberou o envio: ${typeof token?.message === 'string' ? token.message.slice(0, 200) : `HTTP ${t.status}`}`,
    };
  }
  const r = await postarNoServico(
    urls.notas,
    JSON.stringify(notaParaEnvio(nfe, carga)),
    { ...json, Authorization: token.token },
  );
  if (!r.ok) return { ok: false, motivo: r.motivo, duvida: r.semResposta };
  const lido = lerJson(r.texto);
  const um = (Array.isArray(lido) ? lido[0] : lido) as {
    sucesso?: unknown;
    mensagem?: unknown;
    protocolo?: unknown;
  } | null;
  if (um?.sucesso === true) {
    const p = um.protocolo;
    return {
      ok: true,
      protocolo:
        typeof p === 'string' || typeof p === 'number' ? String(p) : null,
    };
  }
  return {
    ok: false,
    motivo:
      typeof um?.mensagem === 'string' && um.mensagem
        ? um.mensagem.slice(0, 300)
        : `A transportadora respondeu HTTP ${r.status}`,
  };
}
