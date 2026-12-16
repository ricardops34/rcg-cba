"use client";

import { useState } from "react";
import { ENTREGA_FASES, ENTREGA_FASE_LABEL, type EntregaFase, type EntregaLinha } from "@plataforma/contracts";
import { dataCivilBr } from "@/lib/data";
import { moeda, numero, percentual } from "@/lib/formato";
import { mesesDoPeriodo, type Periodo } from "@/lib/periodo-comparativo";
import { GraficoComparativo } from "@/components/graficos/grafico-comparativo";
import { GraficoParticipacao } from "@/components/graficos/grafico-participacao";
import { Escolha, Indicador, Quadro, Ranking, Variacao, type ItemRanking } from "@/components/graficos/painel";

const dias = (v: number | null) => (v === null ? "—" : `${numero(v, 1)} d`);
const media = (v: number[]) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : null);

/** Entregue com data: só desta se sabe quanto demorou. */
const comData = (l: EntregaLinha) => l.fase === "entregue" && !!l.entregueEm;
const foraDoPrazo = (l: EntregaLinha) => l.atrasada;

/** `razao`: a medida é média ou percentual, e o peso na lista é o nº de notas. */
const MEDIDAS = {
  notas: { rotulo: "Notas", formatar: (v: number | null) => numero(v, 0), medir: (ls: EntregaLinha[]) => ls.length },
  prazo: {
    rotulo: "No prazo %",
    formatar: (v: number | null) => percentual(v),
    medir: (ls: EntregaLinha[]) => {
      const base = ls.filter((l) => comData(l) && l.prazoDias !== null);
      return base.length ? (base.filter((l) => !l.atrasada).length / base.length) * 100 : null;
    },
    razao: true,
    melhor: "maior",
  },
  entrega: {
    rotulo: "Dias até a entrega",
    formatar: dias,
    medir: (ls: EntregaLinha[]) => media(ls.filter(comData).map((l) => l.dias)),
    razao: true,
    melhor: "menor",
  },
  coleta: {
    rotulo: "Dias até a coleta",
    formatar: dias,
    medir: (ls: EntregaLinha[]) => media(ls.flatMap((l) => l.diasColeta ?? [])),
    razao: true,
    melhor: "menor",
  },
  atraso: {
    rotulo: "Fora do prazo",
    formatar: (v: number | null) => numero(v, 0),
    medir: (ls: EntregaLinha[]) => ls.filter(foraDoPrazo).length,
    melhor: "menor",
  },
} satisfies Record<
  string,
  {
    rotulo: string;
    formatar: (v: number | null) => string;
    medir: (ls: EntregaLinha[]) => number | null;
    razao?: boolean;
    melhor?: "maior" | "menor";
  }
>;
type Medida = keyof typeof MEDIDAS;
const ROTULOS = Object.fromEntries(Object.entries(MEDIDAS).map(([k, m]) => [k, m.rotulo])) as Record<Medida, string>;

const COR_FASE: Record<EntregaFase, string> = {
  sem_coleta: "var(--viz-4)",
  em_transito: "var(--viz-1)",
  ocorrencia: "var(--viz-2)",
  entregue: "var(--viz-3)",
};

const cidade = (l: EntregaLinha) =>
  l.municipio ? `${l.municipio}${l.uf ? ` - ${l.uf}` : ""}` : "Não identificada";

function ranquear(
  linhas: EntregaLinha[],
  medida: Medida,
  chave: (l: EntregaLinha) => string,
  nome: (l: EntregaLinha) => string,
): ItemRanking[] {
  const grupos = new Map<string, EntregaLinha[]>();
  for (const l of linhas) {
    const g = grupos.get(chave(l));
    if (g) g.push(l);
    else grupos.set(chave(l), [l]);
  }
  const m = MEDIDAS[medida];
  return [...grupos].map(([k, g]) => {
    const valor = m.medir(g);
    return {
      chave: k,
      nome: nome(g[0]),
      detalhe: medida === "notas" ? undefined : `${numero(g.length)} ${g.length === 1 ? "nota" : "notas"}`,
      valor,
      peso: "razao" in m ? g.length : (valor ?? 0),
    };
  });
}

const mesBr = (mes: string) => `${mes.slice(5)}/${mes.slice(0, 4)}`;

/**
 * Painel da tela de Entregas: do mesmo resultado das consultas, contra o
 * período comparado. O clique leva à lista.
 */
export function EntregasDashboard({
  linhas,
  periodo,
  antes,
  periodoAntes,
  rastreioAtivo,
  onNotas,
  onTransportadora,
  onVerTransportadoras,
}: {
  /** Já no recorte de transportadora e vendedor. */
  linhas: EntregaLinha[];
  periodo: Periodo;
  /** Ausente = sem comparação (ou ainda carregando). */
  antes?: EntregaLinha[];
  periodoAntes: Periodo | null;
  rastreioAtivo: boolean;
  onNotas: (filtro: EntregaFase | "atrasadas" | "todas") => void;
  onTransportadora: (chave: string) => void;
  onVerTransportadoras: () => void;
}) {
  const [medida, setMedida] = useState<Medida>("notas");
  const m = MEDIDAS[medida];
  const melhor = "melhor" in m ? m.melhor : undefined;
  const soma = (ls: EntregaLinha[]) => ls.reduce((s, l) => s + l.vlrNota, 0);
  const daFase = (f: EntregaFase) => linhas.filter((l) => l.fase === f);
  const atrasadas = linhas.filter((l) => l.atrasada && l.fase !== "entregue");
  const semPrazo = linhas.filter((l) => comData(l) && l.prazoDias === null).length;

  const comparar = (k: Medida, ls = linhas) => {
    const x = MEDIDAS[k];
    return (
      <Variacao
        atual={x.medir(ls)}
        antes={antes && x.medir(antes)}
        pontos={k === "prazo"}
        melhor={"melhor" in x ? x.melhor : undefined}
      />
    );
  };

  const mesesAntes = periodoAntes && antes ? mesesDoPeriodo(periodoAntes) : null;
  const doMes = (ls: EntregaLinha[], mes: string) => m.medir(ls.filter((l) => l.dtEmissao.startsWith(mes)));
  const meses = mesesDoPeriodo(periodo).map((mes, i) => ({
    rotulo: mesBr(mes),
    valor: doMes(linhas, mes),
    comparado:
      antes && mesesAntes?.[i] ? { rotulo: mesBr(mesesAntes[i]), valor: doMes(antes, mesesAntes[i]) } : undefined,
  }));
  const comum = {
    formatar: m.formatar,
    pontos: medida === "prazo",
    melhor,
    vazio: "Nenhuma nota por transportadora no período.",
  };
  const transportadoras = (ls: EntregaLinha[]) =>
    ranquear(
      ls,
      medida,
      (l) => l.transportadoraChave,
      (l) => l.transportadoraNome,
    );
  const cidades = (ls: EntregaLinha[]) => ranquear(ls, medida, cidade, cidade);

  return (
    <div className="space-y-4">
      {periodoAntes && (
        <p className="text-xs text-muted-foreground">
          {antes
            ? `Comparado com ${dataCivilBr(periodoAntes.de)} até ${dataCivilBr(periodoAntes.ate)}`
            : "Carregando o período comparado..."}
          {antes?.length === 0 && ": não há nota por transportadora nesse período."}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador
          titulo="Notas por transportadora"
          valor={numero(linhas.length)}
          variacao={comparar("notas")}
          detalhe={moeda(soma(linhas))}
          onClick={() => onNotas("todas")}
        />
        <Indicador
          titulo="Entregues no prazo"
          valor={percentual(MEDIDAS.prazo.medir(linhas))}
          variacao={comparar("prazo")}
          detalhe={semPrazo ? `${numero(semPrazo)} sem prazo conhecido` : null}
        />
        <Indicador
          titulo="Dias até a entrega"
          valor={dias(MEDIDAS.entrega.medir(linhas))}
          variacao={comparar("entrega")}
          detalhe="da emissão da nota"
        />
        <Indicador
          titulo="Dias até a coleta"
          valor={dias(MEDIDAS.coleta.medir(linhas))}
          variacao={comparar("coleta")}
          detalhe="da emissão da nota"
        />
        {(
          [
            ["Atrasadas, ainda não entregues", atrasadas, "atrasadas"],
            ["Com ocorrência", daFase("ocorrencia"), "ocorrencia"],
            ["Sem coleta", daFase("sem_coleta"), "sem_coleta"],
            ["Em trânsito", daFase("em_transito"), "em_transito"],
          ] as const
        ).map(([titulo, ls, filtro]) => (
          <Indicador
            key={filtro}
            titulo={titulo}
            valor={numero(ls.length)}
            detalhe={ls.length ? moeda(soma(ls)) : null}
            alerta={ls.length > 0 && (filtro === "atrasadas" || filtro === "ocorrencia")}
            onClick={() => onNotas(filtro)}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">Gráficos por</span>
        <Escolha opcoes={ROTULOS} valor={medida} onChange={setMedida} />
        {!rastreioAtivo && medida !== "notas" && medida !== "coleta" && (
          <span className="text-xs text-muted-foreground">Precisa do rastreio ligado</span>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Quadro titulo="Por mês de emissão">
          <GraficoComparativo itens={meses} formatar={m.formatar} rotuloValor={m.rotulo} />
        </Quadro>
        <Quadro titulo="Situação das notas">
          {linhas.length ? (
            <GraficoParticipacao
              itens={ENTREGA_FASES.map((f) => ({
                id: f,
                nome: ENTREGA_FASE_LABEL[f],
                valor: daFase(f).length,
                cor: COR_FASE[f],
              }))}
              total={linhas.length}
              forma="barras"
              formato="quantidade"
              rotulo="Notas por situação da entrega"
            />
          ) : (
            <p className="text-sm text-muted-foreground">{comum.vazio}</p>
          )}
        </Quadro>
        <Ranking
          titulo="Transportadoras"
          itens={transportadoras(linhas)}
          antes={antes && transportadoras(antes)}
          onAbrir={onTransportadora}
          onVerTodos={onVerTransportadoras}
          {...comum}
        />
        <Ranking titulo="Cidades de destino" itens={cidades(linhas)} antes={antes && cidades(antes)} {...comum} />
      </div>
    </div>
  );
}
