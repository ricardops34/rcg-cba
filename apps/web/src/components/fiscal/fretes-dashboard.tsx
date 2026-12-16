"use client";

import { useState } from "react";
import type { FreteCarga, FretesResultado } from "@plataforma/contracts";
import { dataCivilBr } from "@/lib/data";
import { moeda, numero, percentual } from "@/lib/formato";
import { mesesDoPeriodo, type Periodo } from "@/lib/periodo-comparativo";
import { GraficoComparativo } from "@/components/graficos/grafico-comparativo";
import { Escolha, Indicador, Quadro, Ranking, Variacao, type ItemRanking } from "@/components/graficos/painel";

/** O que os gráficos medem. `perc`: variação em pontos, não em %. */
const MEDIDAS = {
  frete: { rotulo: "Frete", formatar: (v: number | null) => moeda(v) },
  perc: { rotulo: "Frete %", formatar: (v: number | null) => percentual(v) },
  kg: { rotulo: "R$/kg", formatar: (v: number | null) => moeda(v) },
  peso: { rotulo: "Peso (kg)", formatar: (v: number | null) => numero(v, 0) },
} as const;
type Medida = keyof typeof MEDIDAS;
const ROTULOS = Object.fromEntries(Object.entries(MEDIDAS).map(([k, m]) => [k, m.rotulo])) as Record<Medida, string>;

type Linha = {
  chave: string;
  nome: string;
  detalhe?: string;
  vlrFrete: number;
  vlrBase: number;
  pesoKg: number;
  /** Frete de quem informou o peso, a base do R$/kg. */
  vlrPesado: number;
};
const razao = (a: number, b: number) => (b > 0 ? a / b : null);
const medir = (l: Linha, m: Medida): number | null =>
  m === "frete"
    ? l.vlrFrete
    : m === "peso"
      ? l.pesoKg || null
      : m === "kg"
        ? razao(l.vlrPesado, l.pesoKg)
        : razao(l.vlrFrete * 100, l.vlrBase);

const pesado = (c: FreteCarga) => (c.freteKg ?? 0) * (c.pesoKg ?? 0);

function porDestino(clientes: FretesResultado["clientes"]): Linha[] {
  const m = new Map<string, Linha>();
  for (const c of clientes) {
    const p = c.parceiro;
    const nome = p?.municipio ? `${p.municipio}${p.uf ? ` - ${p.uf}` : ""}` : "Não identificado";
    const l = m.get(nome) ?? { chave: nome, nome, vlrFrete: 0, vlrBase: 0, pesoKg: 0, vlrPesado: 0 };
    l.vlrFrete += c.vlrFrete;
    l.vlrBase += c.vlrNotas;
    l.pesoKg += c.pesoKg ?? 0;
    l.vlrPesado += pesado(c);
    m.set(nome, l);
  }
  return [...m.values()];
}
const linhaDe = (l: FreteCarga & { vlrFrete: number; vlrNotas: number }) => ({
  vlrFrete: l.vlrFrete,
  vlrBase: l.vlrNotas,
  pesoKg: l.pesoKg ?? 0,
  vlrPesado: pesado(l),
});
const porTransportadora = (r: FretesResultado, escolhida?: string): Linha[] =>
  r.transportadoras
    .filter((t) => !escolhida || t.chave === escolhida)
    .map((t) => ({ chave: t.chave, nome: t.nome, detalhe: `${numero(t.ctes)} CT-e`, ...linhaDe(t) }));
const porCliente = (r: FretesResultado): Linha[] =>
  r.clientes.map((c) => ({
    chave: c.chave,
    nome: c.parceiro?.nome ?? "Sem nota de saída",
    detalhe: c.parceiro?.codigoErp ?? undefined,
    ...linhaDe(c),
  }));

function totais(r: FretesResultado) {
  const soma = (f: (c: FretesResultado["ctes"][number]) => number) => r.ctes.reduce((s, c) => s + f(c), 0);
  const repetidos = r.ctes.filter((c) => c.repetidoCom.length > 0);
  const peso = soma((c) => c.pesoKg ?? 0);
  return {
    frete: r.vlrFrete,
    perc: r.percVendas,
    kg: razao(soma(pesado), peso),
    medio: razao(r.vlrFrete, r.ctes.length),
    peso: peso || null,
    comPeso: r.ctes.filter((c) => c.pesoKg).length,
    volumes: soma((c) => c.volumes ?? 0) || null,
    cubagem: soma((c) => c.cubagemM3 ?? 0) || null,
    repetidos: repetidos.length,
    vlrRepetidos: repetidos.reduce((s, c) => s + c.vlrFrete, 0),
    semCte: r.semCte.length,
    vlrSemCte: r.semCte.reduce((s, n) => s + n.vlrNota, 0),
  };
}

const mesBr = (mes: string) => `${mes.slice(5)}/${mes.slice(0, 4)}`;

/**
 * Painel da tela de Fretes: indicadores e gráficos do mesmo resultado das
 * consultas, contra o período comparado. O clique leva à consulta.
 */
export function FretesDashboard({
  r,
  periodo,
  antes,
  periodoAntes,
  transportadora,
  onConsulta,
  onTransportadora,
}: {
  r: FretesResultado;
  periodo: Periodo;
  /** Ausente = sem comparação (ou ainda carregando). */
  antes?: FretesResultado;
  periodoAntes: Periodo | null;
  transportadora?: string;
  onConsulta: (c: "repetidos" | "semCte" | "transportadoras" | "clientes") => void;
  onTransportadora: (chave: string) => void;
}) {
  const [medida, setMedida] = useState<Medida>("frete");
  const t = totais(r);
  const a = antes && totais(antes);

  // Os maiores fretes em qualquer medida; a medida só ordena.
  const itens = (linhas: Linha[]): ItemRanking[] =>
    linhas.map((l) => ({
      chave: l.chave,
      nome: l.nome,
      detalhe: l.detalhe,
      valor: medir(l, medida),
      peso: l.vlrFrete,
    }));
  const ranking = {
    formatar: MEDIDAS[medida].formatar,
    pontos: medida === "perc",
    melhor: medida === "perc" || medida === "kg" ? ("menor" as const) : undefined,
    vazio: "Nenhum CT-e no período. Mude o período acima.",
  };

  const mesesAntes = periodoAntes && antes ? mesesDoPeriodo(periodoAntes) : null;
  const doMes = (res: FretesResultado, mes: string) => {
    const m = res.meses.find((x) => x.mes === mes);
    if (!m) return null;
    return medida === "frete"
      ? m.vlrFrete
      : medida === "perc"
        ? m.percVendas
        : medida === "kg"
          ? m.freteKg
          : m.pesoKg;
  };
  const meses = mesesDoPeriodo(periodo).map((mes, i) => ({
    rotulo: mesBr(mes),
    valor: doMes(r, mes),
    comparado:
      antes && mesesAntes?.[i]
        ? { rotulo: mesBr(mesesAntes[i]), valor: doMes(antes, mesesAntes[i]) }
        : undefined,
  }));

  return (
    <div className="space-y-4">
      {periodoAntes && (
        <p className="text-xs text-muted-foreground">
          {antes
            ? `Comparado com ${dataCivilBr(periodoAntes.de)} até ${dataCivilBr(periodoAntes.ate)}`
            : "Carregando o período comparado..."}
          {antes?.ctes.length === 0 && ": não há CT-e nesse período."}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador
          titulo="Frete no período"
          valor={moeda(t.frete)}
          variacao={<Variacao atual={t.frete} antes={a?.frete} />}
          detalhe={`${numero(r.ctes.length)} CT-e`}
        />
        <Indicador
          titulo="Frete sobre as vendas"
          valor={percentual(t.perc)}
          variacao={<Variacao atual={t.perc} antes={a?.perc} pontos melhor="menor" />}
          detalhe={`de ${moeda(r.vlrVendas)}`}
        />
        <Indicador
          titulo="Frete por quilo"
          valor={moeda(t.kg)}
          variacao={<Variacao atual={t.kg} antes={a?.kg} melhor="menor" />}
        />
        <Indicador
          titulo="Frete médio por CT-e"
          valor={moeda(t.medio)}
          variacao={<Variacao atual={t.medio} antes={a?.medio} melhor="menor" />}
        />
        <Indicador
          titulo="Peso transportado (kg)"
          valor={numero(t.peso, 0)}
          variacao={<Variacao atual={t.peso} antes={a?.peso} />}
          detalhe={
            t.comPeso < r.ctes.length ? `informado em ${numero(t.comPeso)} de ${numero(r.ctes.length)} CT-e` : null
          }
        />
        <Indicador
          titulo="Volumes"
          valor={numero(t.volumes, 0)}
          variacao={<Variacao atual={t.volumes} antes={a?.volumes} />}
          detalhe={t.cubagem ? `${numero(t.cubagem, 1)} m³` : null}
        />
        <Indicador
          titulo="CT-e repetidos"
          valor={numero(t.repetidos)}
          detalhe={t.repetidos ? `${moeda(t.vlrRepetidos)} a conferir` : "Nenhum a conferir"}
          alerta={t.repetidos > 0}
          onClick={() => onConsulta("repetidos")}
        />
        <Indicador
          titulo="Notas sem CT-e"
          valor={numero(t.semCte)}
          detalhe={t.semCte ? `${moeda(t.vlrSemCte)} em notas` : null}
          onClick={() => onConsulta("semCte")}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">Gráficos por</span>
        <Escolha opcoes={ROTULOS} valor={medida} onChange={setMedida} />
        {medida === "perc" && (
          <span className="text-xs text-muted-foreground">
            Por mês, sobre as vendas; nos demais, sobre as notas transportadas
          </span>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Quadro titulo="Por mês">
          <GraficoComparativo
            itens={meses}
            formatar={MEDIDAS[medida].formatar}
            rotuloValor={MEDIDAS[medida].rotulo}
          />
        </Quadro>
        <Ranking
          titulo="Transportadoras com mais frete"
          itens={itens(porTransportadora(r, transportadora))}
          antes={antes && itens(porTransportadora(antes, transportadora))}
          onAbrir={onTransportadora}
          onVerTodos={() => onConsulta("transportadoras")}
          {...ranking}
        />
        <Ranking
          titulo="Clientes com mais frete"
          itens={itens(porCliente(r))}
          antes={antes && itens(porCliente(antes))}
          onVerTodos={() => onConsulta("clientes")}
          {...ranking}
        />
        <Ranking
          titulo="Destinos com mais frete"
          itens={itens(porDestino(r.clientes))}
          antes={antes && itens(porDestino(antes.clientes))}
          {...ranking}
        />
      </div>
    </div>
  );
}
