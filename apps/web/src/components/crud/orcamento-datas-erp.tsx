import { SITUACAO_INTEGRACAO_ROTULO, type Orcamento } from "@plataforma/contracts";

interface DataDoPedido {
  rotulo: string;
  /** Nulo: aconteceu, mas a data não era gravada na época. */
  em: string | null;
}

const dataHora = (v: string) =>
  new Date(v).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/**
 * Quando o orçamento foi aprovado, recebido pelo ERP e mudou de situação lá,
 * em ordem. Serve à dica da listagem e à aba "Aprovação e integração".
 */
export function datasDoPedido(o: Orcamento): DataDoPedido[] {
  // Pedido digitado no ERP: não passou por aprovação nem envio daqui.
  if (o.origem === "erp") return [];
  const eventos = o.historicoErp ?? [];
  const datas: DataDoPedido[] = [];
  if (o.status === "aprovado") {
    datas.push({ rotulo: "Aprovado para envio ao ERP", em: o.clienteDecididoEm ?? null });
  }
  if ((o.codigoErp || o.situacaoErp) && !eventos.some((e) => e.evento === "recebido")) {
    datas.push({ rotulo: "Recebido pelo ERP", em: null });
  }
  for (const e of eventos) {
    const rotulo =
      e.evento === "recebido"
        ? "Recebido pelo ERP"
        : e.evento === "recusado"
          ? "Recusado pelo ERP"
          : e.situacao
            ? SITUACAO_INTEGRACAO_ROTULO[e.situacao]
            : "Situação atualizada";
    datas.push({ rotulo, em: e.em });
  }
  // Pedido anterior ao registro: só se sabe a data da situação atual.
  if (o.situacaoErp && o.situacaoErpEm && !eventos.some((e) => e.evento === "situacao")) {
    datas.push({ rotulo: SITUACAO_INTEGRACAO_ROTULO[o.situacaoErp], em: o.situacaoErpEm });
  }
  // Recusa e nova aprovação trocam a ordem; a sem data fica onde entrou.
  return datas.some((d) => !d.em)
    ? datas
    : datas.sort((a, b) => (a.em ?? "").localeCompare(b.em ?? ""));
}

export function OrcamentoDatasErp({ orcamento }: { orcamento: Orcamento }) {
  const datas = datasDoPedido(orcamento);
  if (datas.length === 0) return null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
      {datas.map((d, i) => (
        <div key={`${d.rotulo}-${i}`} className="contents">
          <dt>{d.rotulo}</dt>
          <dd className="text-right tabular-nums">{d.em ? dataHora(d.em) : "data não registrada"}</dd>
        </div>
      ))}
    </dl>
  );
}
