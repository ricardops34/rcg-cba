import { gunzipSync } from 'node:zlib';
import type { CertificadoLido } from '../../empresas/certificado-a1';
import {
  SefazComunicacaoError,
  requisitarComCertificado,
  type AmbienteSefaz,
} from './sefaz-cliente';

/**
 * NFS-e do padrão nacional: a distribuição por NSU do Ambiente de Dados
 * Nacional (ADN), pela API dos contribuintes — `GET /DFe/{NSU}`, com o mesmo
 * certificado A1 da SEFAZ. Manual v1.1 de 03/11/2026 (gov.br/nfse).
 *
 * O manual não traz os nomes do JSON, e o Swagger só abre com certificado: o
 * formato daqui vem de bibliotecas públicas que o conferiram em produção em
 * novembro de 2026.
 */
const ENDERECOS: Record<AmbienteSefaz, string> = {
  producao: 'https://adn.nfse.gov.br/contribuintes/DFe/',
  homologacao: 'https://adn.producaorestrita.nfse.gov.br/contribuintes/DFe/',
};

const ESPERA_REPETIR_MS = 3_000;

/** Um documento ou evento descompactado maior que isto é recusado. */
const XML_MAXIMO = 10 * 1024 * 1024;

export type DocumentoAdn = {
  nsu: string;
  /** 'NFSE' ou 'EVENTO'; outros tipos (DPS, CNC) não interessam. */
  tipo: string;
  /** Null = não deu para descompactar. */
  xml: string | null;
};

export type RetornoAdn = {
  situacao: 'documentos' | 'nada' | 'limite' | 'rejeicao';
  codigo: string;
  mensagem: string;
  documentos: DocumentoAdn[];
  /** O maior NSU recebido; null = nenhum documento. */
  ultNsu: string | null;
};

type Json = Record<string, unknown>;
const objeto = (v: unknown): Json =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {};
const lista = (v: unknown): Json[] => (Array.isArray(v) ? v.map(objeto) : []);
const escrito = (v: unknown) =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';

function descompactar(base64: string): string | null {
  try {
    return gunzipSync(Buffer.from(base64, 'base64'), {
      maxOutputLength: XML_MAXIMO,
    }).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * O fim da fila vem como HTTP 404 (E2220), e a recusa como 400 com os erros
 * no corpo: os dois são resposta, não falha de comunicação.
 */
export function lerRetornoAdn(status: number, corpo: string): RetornoAdn {
  const vazio = { documentos: [], ultNsu: null };
  if (status === 429) {
    return {
      ...vazio,
      situacao: 'limite',
      codigo: '429',
      mensagem: 'Limite de consultas atingido; a busca volta na próxima hora.',
    };
  }
  if (status === 401 || status === 403 || status === 496) {
    throw new SefazComunicacaoError(
      `O portal nacional da NFS-e recusou o certificado (HTTP ${status}): confira se é um e-CNPJ A1 válido da ICP-Brasil.`,
    );
  }
  let json: Json;
  try {
    json = objeto(JSON.parse(corpo));
  } catch {
    throw new SefazComunicacaoError(
      `O portal nacional da NFS-e respondeu HTTP ${status} sem o retorno esperado.`,
    );
  }
  const processamento = escrito(json.StatusProcessamento);
  const erro = lista(json.Erros)[0];
  const codigo = escrito(erro?.Codigo) || String(status);
  if (processamento === 'DOCUMENTOS_LOCALIZADOS') {
    const documentos = lista(json.LoteDFe)
      .filter((d) => /^\d+$/.test(escrito(d.NSU)))
      .map((d) => ({
        nsu: escrito(d.NSU),
        tipo: escrito(d.TipoDocumento).toUpperCase(),
        xml: descompactar(escrito(d.ArquivoXml)),
      }))
      .sort((a, b) => Number(a.nsu) - Number(b.nsu));
    return {
      situacao: documentos.length ? 'documentos' : 'nada',
      codigo: String(status),
      mensagem: documentos.length
        ? 'Documentos localizados'
        : 'Nenhum documento localizado',
      documentos,
      ultNsu: documentos.at(-1)?.nsu ?? null,
    };
  }
  if (processamento === 'NENHUM_DOCUMENTO_LOCALIZADO') {
    return {
      ...vazio,
      situacao: 'nada',
      codigo,
      mensagem: 'Nenhum documento localizado',
    };
  }
  // Nem achou, nem disse que não há: sem o status conhecido, não dá para
  // tratar como fila vazia.
  if (processamento !== 'REJEICAO' && !erro) {
    throw new SefazComunicacaoError(
      `O portal nacional da NFS-e respondeu HTTP ${status} sem o retorno esperado.`,
    );
  }
  return {
    ...vazio,
    situacao: 'rejeicao',
    codigo,
    mensagem: escrito(erro?.Descricao) || 'Consulta recusada, sem o motivo.',
  };
}

/**
 * Os documentos depois do NSU informado (até 50). O `cnpjConsulta` vai
 * sempre: diz qual filial consultar, e sem ele o portal recusa até o CNPJ do
 * próprio certificado.
 */
export async function consultarAdn(
  ambiente: AmbienteSefaz,
  cnpj: string,
  ultNsu: string,
  certificado: CertificadoLido,
): Promise<RetornoAdn> {
  const url = new URL(String(Number(ultNsu)), ENDERECOS[ambiente]);
  url.searchParams.set('cnpjConsulta', cnpj);
  url.searchParams.set('lote', 'true');
  const consultar = () =>
    requisitarComCertificado('do portal nacional da NFS-e', url, certificado, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  // O portal derruba conexão de vez em quando. É só leitura: repetir uma vez
  // não tem efeito, e evita esperar a próxima passagem.
  const { status, texto } = await consultar().catch(async (e: unknown) => {
    if (!(e instanceof SefazComunicacaoError) || !/ECONNRESET/.test(e.message))
      throw e;
    await new Promise((r) => setTimeout(r, ESPERA_REPETIR_MS));
    return consultar();
  });
  return lerRetornoAdn(status, texto);
}
