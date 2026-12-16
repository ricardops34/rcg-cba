import {
  DOCUMENTO_PAINEL_TIPOS,
  type DocumentoPainel,
  type DocumentoPainelTipo,
  type PainelContagem,
  type PainelMedida,
} from '@plataforma/contracts';
import { grupoDe } from './central-notas.service';

const UM_DIA = 86_400_000;

/** Espécies do ERP quando a nota não tem a chave de 44 dígitos. */
const ESPECIES: Record<string, DocumentoPainelTipo> = {
  SPED: 'nfe',
  NFE: 'nfe',
  CTE: 'cte',
  CTEOS: 'cte',
  NFS: 'nfse',
  NFSE: 'nfse',
  RPS: 'nfse',
  NFPS: 'nfse',
};
const MODELOS: Record<string, DocumentoPainelTipo> = {
  '55': 'nfe',
  '57': 'cte',
  '67': 'cte',
  NFSE: 'nfse',
};

/**
 * O tipo da nota lançada. Com a chave de acesso, o modelo dela manda; sem ela
 * (a NFS-e não tem), a espécie fiscal. `null` = outra espécie: energia,
 * telefone, cupom.
 */
export function tipoDaNota(n: {
  chaveNfe: string | null;
  especieFiscal: string | null;
}): DocumentoPainelTipo | null {
  const chave = (n.chaveNfe ?? '').replace(/\D/g, '');
  if (chave.length === 44) return MODELOS[chave.slice(20, 22)] ?? null;
  const especie = (n.especieFiscal ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return ESPECIES[especie] ?? null;
}

interface Participante {
  codigoErp: string | null;
  razaoSocial: string;
  cnpjCpf: string | null;
}
export interface NotaLancada {
  chaveNfe: string | null;
  especieFiscal: string | null;
  dtEmissao: Date | null;
  dtEntrada: Date | null;
  vlrBruto: number;
  classificacao: string | null;
  fornecedor: Participante | null;
  cliente: Participante | null;
}
export interface DocumentoCentral {
  modelo: string;
  dtEmissao: Date | null;
  valorTotal: number;
  situacaoSefaz: string | null;
  situacao: string;
  emitenteDocumento: string | null;
  emitenteNome: string | null;
  notaEntrada: { classificacao: string | null } | null;
  fornecedor: Participante | null;
  cliente: Participante | null;
}

const zero = (): PainelContagem => ({ quantidade: 0, valor: 0 });
const medida = (): PainelMedida => ({
  lancados: zero(),
  aLancar: zero(),
  diasAteLancar: 0,
  comDias: 0,
});
const somar = (c: PainelContagem, valor: number) => {
  c.quantidade += 1;
  c.valor += valor;
};
const porTipo = () =>
  Object.fromEntries(DOCUMENTO_PAINEL_TIPOS.map((t) => [t, 0])) as Record<
    DocumentoPainelTipo,
    number
  >;

/**
 * Recebidos e lançados num período de emissão. A nota de entrada é a fonte do
 * que foi lançado, inclusive o que nunca passou pela Central (a NFS-e de
 * prefeitura fora do padrão nacional); a Central só acrescenta o que falta lançar. Assim nada conta duas
 * vezes. `raizEmpresa`: nota que a própria empresa emitiu (a entrada de uma
 * devolução) não foi recebida de ninguém.
 */
export function montarPainel(
  notas: NotaLancada[],
  documentos: DocumentoCentral[],
  raizEmpresa: string,
  hoje: string,
): DocumentoPainel {
  const meses = new Map<string, DocumentoPainel['meses'][number]>();
  const participantes = new Map<
    string,
    DocumentoPainel['participantes'][number]
  >();
  const idades = DOCUMENTO_PAINEL_TIPOS.map((tipo) => ({
    tipo,
    ate7: zero(),
    de8a30: zero(),
    acima30: zero(),
    preNota: zero(),
  }));
  const cancelados = porTipo();
  const ignorados = porTipo();
  const outros = zero();

  const medidas = (
    tipo: DocumentoPainelTipo,
    dtEmissao: Date,
    p: { documento: string | null; nome: string; codigoErp: string | null },
  ): PainelMedida[] => {
    const mes = dtEmissao.toISOString().slice(0, 7);
    const kMes = `${tipo}|${mes}`;
    if (!meses.has(kMes)) meses.set(kMes, { tipo, mes, ...medida() });
    const chave = (p.documento ?? '').replace(/\D/g, '') || p.nome;
    const kPart = `${tipo}|${chave}`;
    const atual = participantes.get(kPart);
    if (!atual)
      participantes.set(kPart, {
        tipo,
        chave,
        codigoErp: p.codigoErp,
        nome: p.nome,
        ...medida(),
      });
    return [meses.get(kMes)!, participantes.get(kPart)!];
  };

  for (const n of notas) {
    if (!n.dtEmissao) continue;
    const tipo = tipoDaNota(n);
    if (!tipo) {
      somar(outros, n.vlrBruto);
      continue;
    }
    const chave = (n.chaveNfe ?? '').replace(/\D/g, '');
    if (raizEmpresa && chave.slice(6, 14) === raizEmpresa) continue;
    // A pré-nota ainda não é lançamento (usuário, 15/12/2026). Conta em "a
    // lançar" pela Central, se o documento estiver lá.
    if (tipo === 'nfe' && n.classificacao === 'pre_nota') continue;
    const p = n.fornecedor ?? n.cliente;
    const alvos = medidas(tipo, n.dtEmissao, {
      documento: p?.cnpjCpf ?? null,
      nome: p?.razaoSocial ?? 'Sem cadastro',
      codigoErp: p?.codigoErp ?? null,
    });
    const dias = n.dtEntrada
      ? Math.round((n.dtEntrada.getTime() - n.dtEmissao.getTime()) / UM_DIA)
      : null;
    for (const m of alvos) {
      somar(m.lancados, n.vlrBruto);
      if (dias !== null && dias >= 0) {
        m.diasAteLancar += dias;
        m.comDias += 1;
      }
    }
  }

  for (const d of documentos) {
    const tipo = MODELOS[d.modelo];
    if (!tipo || !d.dtEmissao) continue;
    const grupo = grupoDe(d);
    if (grupo === 'cancelado') cancelados[tipo] += 1;
    if (grupo === 'ignorado') ignorados[tipo] += 1;
    if (grupo !== 'nao_lancado') continue;
    const p = d.fornecedor ?? d.cliente;
    for (const m of medidas(tipo, d.dtEmissao, {
      documento: p?.cnpjCpf ?? d.emitenteDocumento,
      nome: p?.razaoSocial ?? d.emitenteNome ?? 'Sem cadastro',
      codigoErp: p?.codigoErp ?? null,
    }))
      somar(m.aLancar, d.valorTotal);
    const faixa = idades.find((i) => i.tipo === tipo)!;
    const idade = Math.round(
      (Date.parse(hoje) - d.dtEmissao.getTime()) / UM_DIA,
    );
    somar(
      idade > 30 ? faixa.acima30 : idade > 7 ? faixa.de8a30 : faixa.ate7,
      d.valorTotal,
    );
    if (d.notaEntrada) somar(faixa.preNota, d.valorTotal);
  }

  return {
    meses: [...meses.values()].sort((a, b) => a.mes.localeCompare(b.mes)),
    participantes: [...participantes.values()],
    idades,
    cancelados,
    ignorados,
    outros,
  };
}
