"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  DOCUMENTO_PAINEL_TIPOS,
  DOCUMENTO_PAINEL_TIPO_LABEL,
  type DocumentoPainel,
  type DocumentoPainelTipo,
  type DocumentoRecebidoModelo,
  type PainelContagem,
  type PainelMedida,
} from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { moeda, numero, percentual } from "@/lib/formato";
import {
  mesesDoPeriodo,
  periodoComparado,
  periodoDoAtalho,
  type Comparacao,
  type Periodo,
} from "@/lib/periodo-comparativo";
import { GraficoComparativo } from "@/components/graficos/grafico-comparativo";
import { GraficoParticipacao } from "@/components/graficos/grafico-participacao";
import {
  AtalhosPeriodo,
  Escolha,
  Indicador,
  Quadro,
  Ranking,
  SelecaoComparacao,
  Variacao,
  type ItemRanking,
} from "@/components/graficos/painel";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

type Tipo = DocumentoPainelTipo | "todos";
const TIPOS: Record<Tipo, string> = { todos: "Todos", ...DOCUMENTO_PAINEL_TIPO_LABEL };

const dias = (v: number | null) => (v === null ? "—" : `${numero(v, 1)} d`);
const SEM: PainelMedida = {
  lancados: { quantidade: 0, valor: 0 },
  aLancar: { quantidade: 0, valor: 0 },
  diasAteLancar: 0,
  comDias: 0,
};
const juntar = (a: PainelContagem, b: PainelContagem) => ({
  quantidade: a.quantidade + b.quantidade,
  valor: a.valor + b.valor,
});
const somar = (ms: PainelMedida[]) =>
  ms.reduce(
    (s, m) => ({
      lancados: juntar(s.lancados, m.lancados),
      aLancar: juntar(s.aLancar, m.aLancar),
      diasAteLancar: s.diasAteLancar + m.diasAteLancar,
      comDias: s.comDias + m.comDias,
    }),
    SEM,
  );
const recebidos = (m: PainelMedida) => juntar(m.lancados, m.aLancar);

const MEDIDAS = {
  valor: {
    rotulo: "Valor",
    formatar: (v: number | null) => moeda(v),
    medir: (m: PainelMedida): number | null => recebidos(m).valor,
  },
  quantidade: {
    rotulo: "Documentos",
    formatar: (v: number | null) => numero(v, 0),
    medir: (m: PainelMedida): number | null => recebidos(m).quantidade,
  },
  aLancar: {
    rotulo: "A lançar",
    formatar: (v: number | null) => numero(v, 0),
    medir: (m: PainelMedida): number | null => m.aLancar.quantidade,
  },
  dias: {
    rotulo: "Dias até lançar",
    formatar: dias,
    medir: (m: PainelMedida) => (m.comDias ? m.diasAteLancar / m.comDias : null),
  },
} as const;
type Medida = keyof typeof MEDIDAS;
const ROTULOS = Object.fromEntries(Object.entries(MEDIDAS).map(([k, m]) => [k, m.rotulo])) as Record<Medida, string>;
const MODELO_DO_TIPO: Record<DocumentoPainelTipo, DocumentoRecebidoModelo> = { nfe: "55", cte: "57", nfse: "NFSE" };
const mesBr = (mes: string) => `${mes.slice(5)}/${mes.slice(0, 4)}`;

/**
 * Administrativo > Dashboard de Documentos (15/12/2026): NF-e, CT-e, NFS-e e as
 * outras espécies, recebidos e lançados, pela emissão. Lançado vem das notas de entrada do ERP; a lançar, da
 * Central. O clique no que falta leva à lista.
 */
export function DocumentosDashboard({
  onALancar,
}: {
  /** Ausente: quem usa não abre a Central de Notas. */
  onALancar?: (p: Periodo & { modelo?: DocumentoRecebidoModelo }) => void;
}) {
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoDoAtalho("tres"));
  const [comparacao, setComparacao] = useState<Comparacao>("anterior");
  const [tipo, setTipo] = useState<Tipo>("todos");
  const [medida, setMedida] = useState<Medida>("valor");
  const { de, ate } = periodo;
  const periodoOk = !!de && !!ate && de <= ate && Date.parse(ate) - Date.parse(de) <= 366 * 86_400_000;
  const anterior = periodoOk ? periodoComparado(periodo, comparacao) : null;

  // Sob "central-notas": lançar, ignorar ou enviar na lista atualiza aqui também.
  const usePainel = (p: Periodo | null) =>
    useQuery({
      queryKey: ["central-notas", "dashboard", p?.de, p?.ate],
      queryFn: () =>
        apiFetch<DocumentoPainel>("/central-notas/dashboard", { query: { de: p!.de, ate: p!.ate } }),
      enabled: !!p,
    });
  const atual = usePainel(periodoOk ? periodo : null);
  const comparada = usePainel(anterior);
  const r = atual.data;
  const a = anterior ? comparada.data : undefined;

  const doTipo = <T extends { tipo: DocumentoPainelTipo }>(ls: T[], t: Tipo = tipo) =>
    t === "todos" ? ls : ls.filter((l) => l.tipo === t);
  const totalDe = (p: DocumentoPainel, t: Tipo = tipo) => somar(doTipo(p.meses, t));

  const filtros = (
    <div className="flex flex-wrap items-center gap-2">
      <AtalhosPeriodo periodo={periodo} onChange={setPeriodo} />
      <div className="flex items-center gap-1 text-sm text-muted-foreground">
        <Input
          type="date"
          aria-label="Emissão de"
          className="w-38"
          value={de}
          onChange={(e) => setPeriodo({ de: e.target.value, ate })}
        />
        até
        <Input
          type="date"
          aria-label="Emissão até"
          className="w-38"
          value={ate}
          onChange={(e) => setPeriodo({ de, ate: e.target.value })}
        />
      </div>
      <SelecaoComparacao valor={comparacao} onChange={setComparacao} />
      <Escolha opcoes={TIPOS} valor={tipo} onChange={setTipo} />
    </div>
  );

  if (!periodoOk)
    return (
      <div className="space-y-4">
        {filtros}
        <p className="text-sm text-destructive">Informe um período válido, de até um ano.</p>
      </div>
    );
  if (!r)
    return (
      <div className="space-y-4">
        {filtros}
        {atual.error ? (
          <p className="text-sm text-destructive">{atual.error.message}</p>
        ) : (
          <Skeleton className="h-96 w-full" />
        )}
      </div>
    );

  const m = MEDIDAS[medida];
  const total = totalDe(r);
  const totalAntes = a && totalDe(a);
  const rec = recebidos(total);
  const recAntes = totalAntes && recebidos(totalAntes);
  const percLancado = (x: PainelMedida) => {
    const q = recebidos(x).quantidade;
    return q ? (x.lancados.quantidade / q) * 100 : null;
  };
  const idades = doTipo(r.idades);
  const faixa = (f: "ate7" | "de8a30" | "acima30" | "preNota") =>
    idades.reduce((s, i) => juntar(s, i[f]), SEM.lancados);
  const velhos = faixa("acima30");
  const preNota = faixa("preNota");
  const abrir = (t: Tipo = tipo) =>
    onALancar?.({ ...periodo, modelo: t === "todos" ? undefined : MODELO_DO_TIPO[t] });

  const mesesAntes = anterior && a ? mesesDoPeriodo(anterior) : null;
  const doMes = (p: DocumentoPainel, mes: string) => m.medir(somar(doTipo(p.meses).filter((l) => l.mes === mes)));
  const meses = mesesDoPeriodo(periodo).map((mes, i) => ({
    rotulo: mesBr(mes),
    valor: doMes(r, mes),
    comparado:
      a && mesesAntes?.[i] ? { rotulo: mesBr(mesesAntes[i]), valor: doMes(a, mesesAntes[i]) } : undefined,
  }));

  // Em "Todos", o mesmo fornecedor pode ter mais de um tipo de documento.
  const ranquear = (p: DocumentoPainel): ItemRanking[] => {
    const grupos = new Map<string, DocumentoPainel["participantes"]>();
    for (const x of doTipo(p.participantes)) grupos.set(x.chave, [...(grupos.get(x.chave) ?? []), x]);
    return [...grupos]
      .map(([chave, g]) => {
        const s = somar(g);
        const valor = m.medir(s);
        return {
          chave,
          nome: g[0].nome,
          detalhe: medida === "quantidade" ? undefined : `${numero(recebidos(s).quantidade)} doc.`,
          valor,
          peso: medida === "dias" ? recebidos(s).quantidade : (valor ?? 0),
        };
      })
      .filter((x) => medida !== "aLancar" || x.peso > 0);
  };

  return (
    <div className="space-y-4">
      {filtros}
      <p className="text-xs text-muted-foreground">
        Emissão de {dataCivilBr(de)} até {dataCivilBr(ate)}
        {anterior &&
          (a
            ? `, comparada com ${dataCivilBr(anterior.de)} até ${dataCivilBr(anterior.ate)}`
            : ". Carregando o período comparado...")}
      </p>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {DOCUMENTO_PAINEL_TIPOS.map((t) => {
          const x = totalDe(r, t);
          const q = recebidos(x);
          return (
            <Indicador
              key={t}
              titulo={`${DOCUMENTO_PAINEL_TIPO_LABEL[t]} ${t === "nfse" ? "recebidas" : "recebidos"}`}
              valor={moeda(q.valor)}
              variacao={<Variacao atual={q.valor} antes={a && recebidos(totalDe(a, t)).valor} />}
              detalhe={
                `${numero(x.lancados.quantidade)} lançados e ${numero(x.aLancar.quantidade)} a lançar`
              }
              onClick={() => setTipo(tipo === t ? "todos" : t)}
            />
          );
        })}
        <Indicador
          titulo="Outros documentos lançados"
          valor={moeda(r.outros.valor)}
          variacao={<Variacao atual={r.outros.valor} antes={a?.outros.valor} />}
          detalhe={`${numero(r.outros.quantidade)} documentos, como energia e telefone`}
        />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Indicador
          titulo={`Recebidos${tipo === "todos" ? "" : ` · ${TIPOS[tipo]}`}`}
          valor={numero(rec.quantidade)}
          variacao={<Variacao atual={rec.quantidade} antes={recAntes?.quantidade} />}
          detalhe={moeda(rec.valor)}
        />
        <Indicador
          titulo="Já lançados"
          valor={percentual(percLancado(total))}
          variacao={
            <Variacao atual={percLancado(total)} antes={totalAntes && percLancado(totalAntes)} pontos melhor="maior" />
          }
          detalhe={moeda(total.lancados.valor)}
        />
        <Indicador
          titulo="A lançar"
          valor={numero(total.aLancar.quantidade)}
          detalhe={
            preNota.quantidade
              ? `${moeda(total.aLancar.valor)} · ${numero(preNota.quantidade)} em pré-nota`
              : moeda(total.aLancar.valor)
          }
          onClick={!onALancar ? undefined : () => abrir()}
        />
        <Indicador
          titulo="A lançar há mais de 30 dias"
          valor={numero(velhos.quantidade)}
          detalhe={velhos.quantidade ? moeda(velhos.valor) : null}
          alerta={velhos.quantidade > 0}
        />
        <Indicador
          titulo="Dias da emissão ao lançamento"
          valor={dias(MEDIDAS.dias.medir(total))}
          variacao={
            <Variacao
              atual={MEDIDAS.dias.medir(total)}
              antes={totalAntes && MEDIDAS.dias.medir(totalAntes)}
              melhor="menor"
            />
          }
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">Gráficos por</span>
        <Escolha opcoes={ROTULOS} valor={medida} onChange={setMedida} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Quadro titulo="Por mês de emissão">
          <GraficoComparativo itens={meses} formatar={m.formatar} rotuloValor={m.rotulo} />
        </Quadro>
        <Ranking
          titulo="Fornecedores"
          itens={ranquear(r)}
          antes={a && ranquear(a)}
          formatar={m.formatar}
          melhor={medida === "dias" || medida === "aLancar" ? "menor" : undefined}
          vazio={medida === "aLancar" ? "Nada a lançar no período." : "Nenhum documento no período."}
        />
        <Quadro titulo="Participação por tipo, em valor">
          {recebidos(totalDe(r, "todos")).valor > 0 ? (
            <GraficoParticipacao
              itens={DOCUMENTO_PAINEL_TIPOS.map((t, i) => ({
                id: t,
                nome: DOCUMENTO_PAINEL_TIPO_LABEL[t],
                valor: recebidos(totalDe(r, t)).valor,
                cor: `var(--viz-${i + 1})`,
              }))}
              total={recebidos(totalDe(r, "todos")).valor}
              forma="barras"
              rotulo="Valor recebido por tipo de documento"
            />
          ) : (
            <p className="text-sm text-muted-foreground">Nenhum documento no período.</p>
          )}
        </Quadro>
        <Quadro titulo="Idade do que falta lançar">
          {total.aLancar.quantidade > 0 ? (
            <GraficoParticipacao
              itens={[
                { id: "ate7", nome: "Até 7 dias", valor: faixa("ate7").quantidade, cor: "var(--viz-3)" },
                { id: "de8a30", nome: "De 8 a 30 dias", valor: faixa("de8a30").quantidade, cor: "var(--viz-4)" },
                { id: "acima30", nome: "Mais de 30 dias", valor: velhos.quantidade, cor: "var(--viz-2)" },
              ]}
              total={total.aLancar.quantidade}
              forma="barras"
              formato="quantidade"
              rotulo="Documentos a lançar por idade"
            />
          ) : (
            <p className="text-sm text-muted-foreground">Nada a lançar no período.</p>
          )}
        </Quadro>
      </div>

      <p className="text-xs text-muted-foreground">
        Lançados vêm das notas de entrada do ERP; a lançar, da Central de Notas. A Central só
        recebe a NFS-e do padrão nacional; das outras, aparecem as lançadas. Ficam fora das contas as notas emitidas pela própria empresa,{" "}
        {numero(Object.values(r.cancelados).reduce((s, n) => s + n, 0))} cancelados e{" "}
        {numero(Object.values(r.ignorados).reduce((s, n) => s + n, 0))} ignorados. Outros documentos
        têm só o total: não entram em Recebidos nem nos gráficos.
      </p>
    </div>
  );
}
