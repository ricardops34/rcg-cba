"use client";

import { ResponsiveBar, type BarDatum } from "@nivo/bar";
import { temaNivo, useTemaGrafico } from "@/components/graficos/tema-grafico";
import { CaixaTooltip, LinhaTooltip, MOLA_GRAFICO } from "@/components/graficos/tooltip-grafico";

const COR_ATUAL = "var(--viz-1)";
const COR_COMPARADO = "var(--muted-foreground)";

export interface ItemComparativo {
  rotulo: string;
  valor: number | null;
  /** Com quem a coluna se compara; ausente = sem a segunda coluna. */
  comparado?: { rotulo: string; valor: number | null };
}

/**
 * Colunas de uma medida por mês, ao lado das do período comparado (cinza), com
 * Nivo. Um eixo só: outra medida é outra vista, nunca uma segunda escala.
 */
export function GraficoComparativo({
  itens,
  formatar,
  rotuloValor,
  altura = 260,
}: {
  itens: ItemComparativo[];
  formatar: (v: number | null) => string;
  rotuloValor: string;
  altura?: number;
}) {
  const tema = useTemaGrafico();
  if (!tema) return <div style={{ height: altura }} />;
  const compara = itens.some((i) => i.comparado);
  const cores: Record<string, string> = { valor: tema.cor(COR_ATUAL), comparado: tema.cor(COR_COMPARADO) };
  const dados: BarDatum[] = itens.map((i) => ({
    rotulo: i.rotulo,
    valor: i.valor ?? 0,
    comparado: i.comparado?.valor ?? 0,
  }));

  return (
    <div>
      <div style={{ height: altura }} role="img" aria-label={`${rotuloValor} por mês`}>
        <ResponsiveBar
          data={dados}
          keys={compara ? ["comparado", "valor"] : ["valor"]}
          indexBy="rotulo"
          groupMode="grouped"
          margin={{ top: 12, right: 8, bottom: 28, left: 56 }}
          padding={0.3}
          innerPadding={2}
          borderRadius={4}
          colors={(d) => cores[String(d.id)]}
          enableLabel={false}
          enableGridY
          gridYValues={5}
          axisLeft={{
            tickSize: 0,
            tickPadding: 8,
            tickValues: 5,
            format: (v: number) =>
              v.toLocaleString("pt-BR", { notation: "compact", maximumFractionDigits: 2 }),
          }}
          axisBottom={{ tickSize: 0, tickPadding: 8 }}
          theme={temaNivo(tema)}
          motionConfig={MOLA_GRAFICO}
          tooltip={(b) => {
            const i = itens[b.index];
            return (
              <CaixaTooltip titulo={rotuloValor}>
                <LinhaTooltip cor={cores.valor} nome={i.rotulo} valor={formatar(i.valor)} />
                {i.comparado && (
                  <LinhaTooltip
                    cor={cores.comparado}
                    nome={i.comparado.rotulo}
                    valor={formatar(i.comparado.valor)}
                  />
                )}
              </CaixaTooltip>
            );
          }}
        />
      </div>
      {compara && (
        <div className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ backgroundColor: COR_ATUAL }} /> Período escolhido
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ backgroundColor: COR_COMPARADO }} /> Comparado
          </span>
        </div>
      )}
    </div>
  );
}
