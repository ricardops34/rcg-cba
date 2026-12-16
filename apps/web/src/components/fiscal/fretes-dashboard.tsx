"use client";

import { useState } from "react";
import type { FreteCarga, FretePapel, FreteParceiro, FretesResultado } from "@plataforma/contracts";
import { moeda, numero, percentual } from "@/lib/formato";
import { PARCEIRO_DO_FRETE } from "@/lib/papel-frete";
import { mesesDoPeriodo, type Periodo } from "@/lib/periodo-comparativo";
import { GraficoComparativo } from "@/components/graficos/grafico-comparativo";
import {
  NotasTransportadasSheet,
  notaDoCliente,
  type NotasTransportadasAlvo,
} from "@/components/fiscal/notas-transportadas-sheet";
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
  /** Já calculado pela API, que deixa de fora o frete de nota sem valor. */
  perc?: number | null;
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
        : l.perc !== undefined
          ? l.perc
          : razao(l.vlrFrete * 100, l.vlrBase);

const pesado = (c: FreteCarga) => (c.freteKg ?? 0) * (c.pesoKg ?? 0);

const destinoDe = (p: FreteParceiro | null) =>
  p?.municipio ? `${p.municipio}${p.uf ? ` - ${p.uf}` : ""}` : "Não identificado";

function porDestino(clientes: FretesResultado["clientes"]): Linha[] {
  const m = new Map<string, Linha>();
  for (const c of clientes) {
    const nome = destinoDe(c.parceiro);
    const l = m.get(nome) ?? { chave: nome, nome, vlrFrete: 0, vlrBase: 0, pesoKg: 0, vlrPesado: 0 };
    l.vlrFrete += c.vlrFrete;
    l.vlrBase += c.vlrNotas;
    l.pesoKg += c.pesoKg ?? 0;
    l.vlrPesado += pesado(c);
    m.set(nome, l);
  }
  return [...m.values()];
}
const linhaDe = (l: FreteCarga & { vlrFrete: number; vlrNotas: number; percFrete: number | null }) => ({
  vlrFrete: l.vlrFrete,
  vlrBase: l.vlrNotas,
  perc: l.percFrete,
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
    nome: c.parceiro?.nome ?? "Sem nota",
    detalhe: c.parceiro?.codigoErp ?? undefined,
    ...linhaDe(c),
  }));

function totais(r: FretesResultado) {
  const soma = (f: (c: FretesResultado["ctes"][number]) => number) => r.ctes.reduce((s, c) => s + f(c), 0);
  const repetidos = r.ctes.filter((c) => c.repetidoCom.length > 0);
  const peso = soma((c) => c.pesoKg ?? 0);
  return {
    frete: r.vlrFrete,
    perc: r.percFrete,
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
 * O custo no Dashboard de Fretes: indicadores e gráficos contra o período
 * comparado. O clique leva à consulta em Fretes.
 */
export function FretesDashboard({
  r,
  periodo,
  antes,
  periodoAntes,
  transportadora,
  papel,
  onConsulta,
  onTransportadora,
}: {
  r: FretesResultado;
  periodo: Periodo;
  /** Ausente = sem comparação (ou ainda carregando). */
  antes?: FretesResultado;
  periodoAntes: Periodo | null;
  transportadora?: string;
  papel: FretePapel;
  /** Ausente: quem usa não abre a tela de Fretes. */
  onConsulta?: (c: "ctes" | "repetidos" | "semCte" | "transportadoras" | "clientes") => void;
  onTransportadora: (chave: string) => void;
}) {
  const [medida, setMedida] = useState<Medida>("frete");
  const [notas, setNotas] = useState<NotasTransportadasAlvo | null>(null);
  const parceiros = PARCEIRO_DO_FRETE[papel].varios;
  const abrirNotas = (alvo: NotasTransportadasAlvo) =>
    setNotas({ rotuloParceiros: papel === "venda" ? undefined : `Por ${PARCEIRO_DO_FRETE[papel].um}`, ...alvo });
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
        ? m.percFrete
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
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador
          titulo="Frete no período"
          valor={moeda(t.frete)}
          variacao={<Variacao atual={t.frete} antes={a?.frete} />}
          detalhe={`${numero(r.ctes.length)} CT-e`}
          onClick={onConsulta && (() => onConsulta("ctes"))}
        />
        <Indicador
          titulo="Frete sobre as notas transportadas"
          valor={percentual(t.perc)}
          variacao={<Variacao atual={t.perc} antes={a?.perc} pontos melhor="menor" />}
          detalhe={`de ${moeda(r.vlrNotas)}`}
          onClick={() => abrirNotas({ titulo: "Todas as notas dos CT-e do período", ctes: r.ctes })}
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
          onClick={onConsulta && (() => onConsulta("repetidos"))}
        />
        {papel !== "compra" && (
          <Indicador
            titulo="Notas sem CT-e"
            valor={numero(t.semCte)}
            detalhe={t.semCte ? `${moeda(t.vlrSemCte)} em notas` : null}
            onClick={onConsulta && (() => onConsulta("semCte"))}
          />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">Gráficos por</span>
        <Escolha opcoes={ROTULOS} valor={medida} onChange={setMedida} />
        {medida === "perc" && (
          <span className="text-xs text-muted-foreground">Sobre o valor das notas transportadas</span>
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
          onVerTodos={onConsulta && (() => onConsulta("transportadoras"))}
          {...ranking}
        />
        <Ranking
          titulo={`${parceiros.charAt(0).toUpperCase()}${parceiros.slice(1)} com mais frete`}
          itens={itens(porCliente(r))}
          antes={antes && itens(porCliente(antes))}
          onAbrir={(chave) => {
            const c = r.clientes.find((x) => x.chave === chave);
            if (c) abrirNotas({ titulo: c.parceiro?.nome ?? "Sem nota", ctes: r.ctes, filtro: notaDoCliente(c) });
          }}
          onVerTodos={onConsulta && (() => onConsulta("clientes"))}
          {...ranking}
        />
        <Ranking
          titulo={
            papel === "compra"
              ? "Origens com mais frete"
              : papel === "todos"
                ? "Origens e destinos com mais frete"
                : "Destinos com mais frete"
          }
          itens={itens(porDestino(r.clientes))}
          antes={antes && itens(porDestino(antes.clientes))}
          onAbrir={(destino) =>
            abrirNotas({
              titulo: `${papel === "venda" ? "Destino" : "Município"}: ${destino}`,
              ctes: r.ctes,
              filtro: (n) => destinoDe(n.parceiro) === destino,
              aba: "clientes",
            })
          }
          {...ranking}
        />
      </div>

      <NotasTransportadasSheet alvo={notas} onOpenChange={(aberto) => !aberto && setNotas(null)} />
    </div>
  );
}
