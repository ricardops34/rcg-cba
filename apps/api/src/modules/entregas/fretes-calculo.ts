import type {
  FreteCarga,
  FreteCliente,
  FreteCte,
  FreteMes,
  FreteNota,
  FreteTransportadora,
} from '@plataforma/contracts';
import { chaveTransportadora, ratearFrete } from './entregas-calculo';

export type CteDoBanco = {
  id: string;
  chave: string;
  numero: string | null;
  serie: string | null;
  dtEmissao: Date | null;
  emitenteDocumento: string | null;
  emitenteNome: string | null;
  valorTotal: number;
  documentosReferenciados: string[];
  notaEntradaId: string | null;
  pesoKg: number | null;
  volumes: number | null;
  cubagemM3: number | null;
};

/** CT-e com as chaves das notas ao lado, para os resumos. */
export type CteComChaves = FreteCte & { chaves: string[] };

const perc = (parte: number, todo: number) =>
  todo > 0 ? Math.round((parte / todo) * 1000) / 10 : null;

const ou = (n: number) => (n > 0 ? n : null);

/**
 * Carga somada. O R$/kg só usa o frete de quem informou o peso: CT-e de
 * complemento não traz carga e encareceria o quilo dos outros.
 */
function somarCarga(
  itens: (Pick<FreteCarga, 'pesoKg' | 'volumes' | 'cubagemM3'> & {
    vlrFrete: number;
  })[],
): FreteCarga {
  const soma = (f: (i: (typeof itens)[number]) => number | null) =>
    itens.reduce((s, i) => s + (f(i) ?? 0), 0);
  const peso = soma((i) => i.pesoKg);
  return {
    pesoKg: ou(peso),
    volumes: ou(soma((i) => i.volumes)),
    cubagemM3: ou(soma((i) => i.cubagemM3)),
    freteKg: peso > 0 ? soma((i) => (i.pesoKg ? i.vlrFrete : 0)) / peso : null,
  };
}

const raiz = (documento: string | null) =>
  (documento ?? '').replace(/\D/g, '').slice(0, 8);

/**
 * Para cada CT-e, os outros da **mesma transportadora** (raiz do CNPJ) que
 * levam alguma das mesmas notas. De outra transportadora é redespacho: dois
 * fretes de verdade. `fora` são os que repetem a nota por natureza
 * (complemento, anulação, substituto).
 */
export function acharRepetidos(
  ctes: Pick<
    CteDoBanco,
    'id' | 'numero' | 'chave' | 'emitenteDocumento' | 'documentosReferenciados'
  >[],
  fora: Set<string> = new Set(),
): Map<string, string[]> {
  const porNota = new Map<string, typeof ctes>();
  for (const c of ctes) {
    if (fora.has(c.id)) continue;
    for (const nota of new Set(c.documentosReferenciados)) {
      const k = `${raiz(c.emitenteDocumento)}|${nota}`;
      porNota.set(k, [...(porNota.get(k) ?? []), c]);
    }
  }
  const r = new Map<string, Set<string>>();
  for (const grupo of porNota.values()) {
    if (grupo.length < 2) continue;
    for (const c of grupo)
      for (const outro of grupo)
        if (outro.id !== c.id)
          r.set(
            c.id,
            (r.get(c.id) ?? new Set()).add(outro.numero ?? outro.chave),
          );
  }
  return new Map([...r].map(([id, s]) => [id, [...s].sort()]));
}

export function montarCtes(
  ctes: CteDoBanco[],
  notas: Map<string, FreteNota>,
  numeroDaChave: (chave: string) => string,
  repetidos: Map<string, string[]>,
): CteComChaves[] {
  return ctes.map((c) => {
    const chaves = [...new Set(c.documentosReferenciados)];
    const dele = chaves.map(
      (k): FreteNota =>
        notas.get(k) ?? {
          numero: numeroDaChave(k),
          id: null,
          valor: null,
          parceiro: null,
        },
    );
    const completo = dele.length > 0 && dele.every((n) => n.valor !== null);
    const vlrNotas = completo
      ? dele.reduce((s, n) => s + (n.valor ?? 0), 0)
      : null;
    return {
      id: c.id,
      numero: c.numero ?? c.chave,
      serie: c.serie,
      dtEmissao: c.dtEmissao!.toISOString().slice(0, 10),
      transportadoraChave: chaveTransportadora(
        c.emitenteDocumento,
        c.emitenteNome,
      ),
      transportadoraNome: c.emitenteNome ?? 'Sem nome',
      chaves,
      notas: dele,
      vlrFrete: c.valorTotal,
      vlrNotas,
      percFrete: perc(c.valorTotal, vlrNotas ?? 0),
      repetidoCom: repetidos.get(c.id) ?? [],
      lancado: !!c.notaEntradaId,
      ...somarCarga([{ ...c, vlrFrete: c.valorTotal }]),
    };
  });
}

/**
 * Frete por nota, só onde se sabe o valor dela: é a única base em que o
 * percentual faz sentido. Nota em dois CT-e soma os dois fretes e conta uma vez.
 */
function baseDoPercentual(ctes: CteComChaves[], notas: Map<string, FreteNota>) {
  const frete = ratearFrete(
    ctes.map((c) => ({ valorTotal: c.vlrFrete, chaves: c.chaves })),
    new Map([...notas].map(([k, n]) => [k, n.valor ?? 0])),
  );
  let vlrFrete = 0;
  let vlrNotas = 0;
  for (const [k, f] of frete) {
    const valor = notas.get(k)?.valor;
    if (valor == null) continue;
    vlrFrete += f;
    vlrNotas += valor;
  }
  return { frete, vlrNotas, percFrete: perc(vlrFrete, vlrNotas) };
}

function agrupar<T>(itens: T[], chave: (i: T) => string) {
  const m = new Map<string, T[]>();
  for (const i of itens) m.set(chave(i), [...(m.get(chave(i)) ?? []), i]);
  return m;
}

const somaFrete = (ctes: { vlrFrete: number }[]) =>
  ctes.reduce((s, c) => s + c.vlrFrete, 0);

export function porTransportadora(
  ctes: CteComChaves[],
  notas: Map<string, FreteNota>,
): FreteTransportadora[] {
  return [...agrupar(ctes, (c) => c.transportadoraChave)]
    .map(([chave, g]) => {
      const { vlrNotas, percFrete } = baseDoPercentual(g, notas);
      const vlrFrete = somaFrete(g);
      return {
        chave,
        nome: g[0].transportadoraNome,
        documento: /^\d+$/.test(chave) ? chave : null,
        ctes: g.length,
        notas: new Set(g.flatMap((c) => c.chaves)).size,
        vlrFrete,
        mediaCte: vlrFrete / g.length,
        vlrNotas,
        percFrete,
        repetidos: g.filter((c) => c.repetidoCom.length > 0).length,
        ...somarCarga(g),
      };
    })
    .sort((a, b) => b.vlrFrete - a.vlrFrete);
}

const SEM_PARCEIRO = 'sem-nota';

export function porCliente(
  ctes: CteComChaves[],
  notas: Map<string, FreteNota>,
  vendas: Map<string, number>,
): FreteCliente[] {
  const { frete } = baseDoPercentual(ctes, notas);
  // A carga se reparte como o frete; com uma nota só no CT-e, é exata.
  const valores = new Map([...notas].map(([k, n]) => [k, n.valor ?? 0]));
  const ratear = (f: (c: CteComChaves) => number | null) =>
    ratearFrete(
      ctes.map((c) => ({ valorTotal: f(c) ?? 0, chaves: c.chaves })),
      valores,
    );
  const peso = ratear((c) => c.pesoKg);
  const volumes = ratear((c) => c.volumes);
  const cubagem = ratear((c) => c.cubagemM3);
  const fretePesado = ratear((c) => (c.pesoKg ? c.vlrFrete : 0));
  const linhas = new Map<
    string,
    Pick<
      FreteCliente,
      'chave' | 'parceiro' | 'notas' | 'vlrFrete' | 'vlrNotas'
    > & { pesoKg: number; volumes: number; cubagemM3: number; pesado: number }
  >();
  const linha = (n: FreteNota | undefined) => {
    const p = n?.parceiro ?? null;
    const chave = p ? (p.id ?? `fornecedor:${p.nome}`) : SEM_PARCEIRO;
    const atual = linhas.get(chave) ?? {
      chave,
      parceiro: p,
      notas: 0,
      vlrFrete: 0,
      vlrNotas: 0,
      pesoKg: 0,
      volumes: 0,
      cubagemM3: 0,
      pesado: 0,
    };
    linhas.set(chave, atual);
    return atual;
  };
  for (const [k, f] of frete) {
    const n = notas.get(k);
    const l = linha(n);
    l.notas++;
    l.vlrFrete += f;
    l.vlrNotas += n?.valor ?? 0;
    l.pesoKg += peso.get(k) ?? 0;
    l.volumes += volumes.get(k) ?? 0;
    l.cubagemM3 += cubagem.get(k) ?? 0;
    l.pesado += fretePesado.get(k) ?? 0;
  }
  // CT-e que não cita nota: o frete existe e não tem de quem ser.
  const soltos = somaFrete(ctes.filter((c) => c.chaves.length === 0));
  if (soltos > 0) linha(undefined).vlrFrete += soltos;
  return [...linhas.values()]
    .map(({ pesado, ...l }) => {
      const vlrVendas = l.parceiro?.id ? (vendas.get(l.parceiro.id) ?? 0) : 0;
      return {
        ...l,
        percFrete: perc(l.vlrFrete, l.vlrNotas),
        vlrVendas,
        percVendas: perc(l.vlrFrete, vlrVendas),
        pesoKg: ou(l.pesoKg),
        volumes: ou(l.volumes),
        cubagemM3: ou(l.cubagemM3),
        freteKg: l.pesoKg > 0 ? pesado / l.pesoKg : null,
      };
    })
    .sort((a, b) => b.vlrFrete - a.vlrFrete);
}

export function porMes(
  ctes: CteComChaves[],
  vendas: Map<string, number>,
): FreteMes[] {
  const g = agrupar(ctes, (c) => c.dtEmissao.slice(0, 7));
  return [...new Set([...g.keys(), ...vendas.keys()])]
    .sort()
    .reverse()
    .map((mes) => {
      const dele = g.get(mes) ?? [];
      const vlrFrete = somaFrete(dele);
      const vlrVendas = vendas.get(mes) ?? 0;
      return {
        mes,
        ctes: dele.length,
        vlrFrete,
        vlrVendas,
        percVendas: perc(vlrFrete, vlrVendas),
        ...somarCarga(dele),
      };
    });
}

export { perc };
