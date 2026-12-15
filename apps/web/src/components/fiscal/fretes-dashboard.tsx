"use client";

import { useState, type ReactNode } from "react";
import type { FreteCarga, FretesResultado } from "@plataforma/contracts";
import { dataCivilBr } from "@/lib/data";
import { moeda, numero, percentual } from "@/lib/formato";
import { mesesDoPeriodo, type Periodo } from "@/lib/periodo-comparativo";
import { cn } from "@/lib/utils";
import { QuickFilterButton, QuickFilterGroup } from "@/components/crud/quick-filter-group";
import { BarraAnimada } from "@/components/graficos/barra-animada";
import { GraficoComparativo } from "@/components/graficos/grafico-comparativo";
import { Card, CardContent } from "@/components/ui/card";

/** O que os gráficos medem. `perc`: variação em pontos, não em %. */
const MEDIDAS = {
  frete: { rotulo: "Frete", formatar: (v: number | null) => moeda(v) },
  perc: { rotulo: "Frete %", formatar: (v: number | null) => percentual(v) },
  kg: { rotulo: "R$/kg", formatar: (v: number | null) => moeda(v) },
  peso: { rotulo: "Peso (kg)", formatar: (v: number | null) => numero(v, 0) },
} as const;
type Medida = keyof typeof MEDIDAS;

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

/** "+12,5%" contra o comparado; em percentual, a diferença em pontos. */
function Variacao({
  atual,
  antes,
  pontos,
  subirEhRuim,
}: {
  atual: number | null;
  antes: number | null | undefined;
  pontos?: boolean;
  /** Custo unitário: só aí a cor julga. Frete maior pode ser venda maior. */
  subirEhRuim?: boolean;
}) {
  if (atual === null || antes === null || antes === undefined || (!pontos && antes === 0)) return null;
  const v = pontos ? atual - antes : ((atual - antes) / antes) * 100;
  const arredondado = Math.round(v * 10) / 10;
  return (
    <span
      className={cn(
        "tabular-nums",
        subirEhRuim && arredondado > 0 && "text-destructive",
        subirEhRuim && arredondado < 0 && "text-success",
      )}
    >
      {arredondado > 0 ? "+" : ""}
      {pontos ? `${numero(arredondado, 1)} p.p.` : percentual(arredondado)}
    </span>
  );
}

function Indicador({
  titulo,
  valor,
  variacao,
  detalhe,
  alerta,
  onClick,
}: {
  titulo: string;
  valor: string;
  variacao?: ReactNode;
  detalhe?: ReactNode;
  alerta?: boolean;
  onClick?: () => void;
}) {
  const corpo = (
    <CardContent className="space-y-1 p-4 text-left">
      <p className="text-xs text-muted-foreground">{titulo}</p>
      <p className={cn("text-xl font-semibold", alerta && "text-destructive")}>{valor}</p>
      <p className="min-h-4 text-xs text-muted-foreground">
        {variacao} {detalhe}
      </p>
    </CardContent>
  );
  return (
    <Card className={cn("py-0", onClick && "transition-colors hover:bg-muted/50")}>
      {onClick ? (
        <button type="button" onClick={onClick} className="w-full cursor-pointer">
          {corpo}
        </button>
      ) : (
        corpo
      )}
    </Card>
  );
}

function EscolhaMedida({ valor, onChange }: { valor: Medida; onChange: (m: Medida) => void }) {
  return (
    <QuickFilterGroup>
      {(Object.keys(MEDIDAS) as Medida[]).map((m) => (
        <QuickFilterButton key={m} active={valor === m} onClick={() => onChange(m)}>
          {MEDIDAS[m].rotulo}
        </QuickFilterButton>
      ))}
    </QuickFilterGroup>
  );
}

const MAX_LINHAS = 8;

function Ranking({
  titulo,
  linhas,
  antes,
  medida,
  onAbrir,
  onVerTodos,
}: {
  titulo: string;
  linhas: Linha[];
  antes?: Linha[];
  medida: Medida;
  onAbrir?: (l: Linha) => void;
  onVerTodos?: () => void;
}) {
  // Os maiores fretes primeiro em qualquer medida: um CT-e só, de quilo caro,
  // não pode tomar o lugar de quem pesa na conta.
  const maiores = [...linhas].sort((a, b) => b.vlrFrete - a.vlrFrete).slice(0, MAX_LINHAS);
  const ordenadas = maiores.sort((a, b) => (medir(b, medida) ?? -1) - (medir(a, medida) ?? -1));
  const maximo = Math.max(0, ...ordenadas.map((l) => medir(l, medida) ?? 0));
  const deAntes = new Map(antes?.map((l) => [l.chave, l]));
  return (
    <Card className="py-0">
      <CardContent className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{titulo}</h2>
          {onVerTodos && linhas.length > 0 && (
            <button type="button" className="text-xs text-primary hover:underline" onClick={onVerTodos}>
              Ver todos ({numero(linhas.length)})
            </button>
          )}
        </div>
        {ordenadas.length === 0 && (
          <p className="text-sm text-muted-foreground">Nenhum CT-e no período. Mude o período acima.</p>
        )}
        <ul className="space-y-1">
          {ordenadas.map((l) => {
            const v = medir(l, medida);
            const anterior = deAntes.get(l.chave);
            const corpo = (
              <>
                <span className="flex items-baseline gap-2 text-sm">
                  <span className="truncate" title={l.nome}>
                    {l.nome}
                  </span>
                  {l.detalhe && <span className="shrink-0 text-xs text-muted-foreground">{l.detalhe}</span>}
                  <span className="ml-auto shrink-0 pl-2 font-medium tabular-nums">
                    {MEDIDAS[medida].formatar(v)}
                  </span>
                  {antes && (
                    <span className="w-16 shrink-0 text-right text-xs text-muted-foreground">
                      {anterior ? (
                        <Variacao
                          atual={v}
                          antes={medir(anterior, medida)}
                          pontos={medida === "perc"}
                          subirEhRuim={medida === "perc" || medida === "kg"}
                        />
                      ) : (
                        "novo"
                      )}
                    </span>
                  )}
                </span>
                <BarraAnimada
                  perc={maximo > 0 ? ((v ?? 0) / maximo) * 100 : 0}
                  altura="h-1.5"
                  className="mt-1"
                  style={{ backgroundColor: "var(--viz-1)" }}
                />
              </>
            );
            return (
              <li key={l.chave}>
                {onAbrir ? (
                  <button
                    type="button"
                    className="w-full cursor-pointer rounded-md p-1.5 text-left hover:bg-muted/50"
                    onClick={() => onAbrir(l)}
                  >
                    {corpo}
                  </button>
                ) : (
                  <div className="p-1.5">{corpo}</div>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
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
          variacao={<Variacao atual={t.perc} antes={a?.perc} pontos subirEhRuim />}
          detalhe={`de ${moeda(r.vlrVendas)}`}
        />
        <Indicador
          titulo="Frete por quilo"
          valor={moeda(t.kg)}
          variacao={<Variacao atual={t.kg} antes={a?.kg} subirEhRuim />}
        />
        <Indicador
          titulo="Frete médio por CT-e"
          valor={moeda(t.medio)}
          variacao={<Variacao atual={t.medio} antes={a?.medio} subirEhRuim />}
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
        <EscolhaMedida valor={medida} onChange={setMedida} />
        {medida === "perc" && (
          <span className="text-xs text-muted-foreground">
            Por mês, sobre as vendas; nos demais, sobre as notas transportadas
          </span>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="py-0">
          <CardContent className="space-y-3 p-4">
            <h2 className="text-sm font-semibold">Por mês</h2>
            <GraficoComparativo
              itens={meses}
              formatar={MEDIDAS[medida].formatar}
              rotuloValor={MEDIDAS[medida].rotulo}
            />
          </CardContent>
        </Card>
        <Ranking
          titulo="Transportadoras com mais frete"
          linhas={porTransportadora(r, transportadora)}
          antes={antes && porTransportadora(antes, transportadora)}
          medida={medida}
          onAbrir={(l) => onTransportadora(l.chave)}
          onVerTodos={() => onConsulta("transportadoras")}
        />
        <Ranking
          titulo="Clientes com mais frete"
          linhas={porCliente(r)}
          antes={antes && porCliente(antes)}
          medida={medida}
          onVerTodos={() => onConsulta("clientes")}
        />
        <Ranking
          titulo="Destinos com mais frete"
          linhas={porDestino(r.clientes)}
          antes={antes && porDestino(antes.clientes)}
          medida={medida}
        />
      </div>
    </div>
  );
}
