"use client";

import { ORDEM_ATENCAO_ENTREGA, type EntregaNota, type Orcamento } from "@plataforma/contracts";
import {
  dataDaEmissao,
  etapasDoTransporte,
  TrilhaEntrega,
  type Etapa,
} from "@/components/comercial/trilha-entrega";
import { useEntregasOrcamento } from "@/components/crud/orcamento-entregas";

/** A nota que mais pede atenção: o pedido só está entregue quando todas foram. */
function notaDaTrilha(notas: EntregaNota[]): EntregaNota | undefined {
  for (const situacao of ORDEM_ATENCAO_ENTREGA) {
    const nota = notas.find((n) => n.entregaSituacao === situacao);
    if (nota) return nota;
  }
  return notas[0];
}

function montarEtapas(registro: Orcamento, nota: EntregaNota | undefined): Etapa[] {
  const emissao = nota?.dtEmissao ?? registro.notasErp?.[0]?.emissao ?? null;
  const etapas: Etapa[] = [
    // Aprovado e ainda sem pedido no ERP: realizado só quando o pedido existe.
    { rotulo: "Pedido realizado", feita: !!(registro.codigoErp || registro.situacaoErp) },
    {
      rotulo: registro.situacaoErp === "faturado_parcial" ? "Faturado em parte" : "Faturado",
      feita: !!emissao,
      data: dataDaEmissao(nota, emissao),
    },
  ];
  const situacao = nota?.entregaSituacao ?? null;
  if (situacao === null) return [...etapas, { rotulo: "Entrega", feita: false }];
  // Ninguém confirma a retirada: a etapa fica em aberto.
  if (situacao === "retira") return [...etapas, { rotulo: "Cliente retira", feita: false }];

  return [...etapas, ...etapasDoTransporte(nota, "Pedido entregue")];
}

/**
 * Trilha do pedido no topo do orçamento, para o vendedor acompanhar sem abrir
 * aba (pedido do usuário, 13/12/2026). O detalhe abre logo abaixo: levar à aba
 * deixava a entrega fora da parte visível e parecia não funcionar. Só depois
 * de aprovado e enquanto o pedido existir; entrega própria, sem transportadora
 * ou rastreio desligado não têm trilha (`acompanhar`, decidido na API).
 */
export function OrcamentoTrilhaEntrega({ registro }: { registro: Orcamento }) {
  const visivel =
    registro.status === "aprovado" &&
    registro.situacaoErp !== "cancelado" &&
    !!(registro.codigoErp || registro.situacaoErp);
  const { data } = useEntregasOrcamento(registro.id, visivel);
  if (!visivel || !data?.acompanhar) return null;

  const notas = data.notas.filter((n) => n.entregaSituacao !== "propria");
  const nota = notaDaTrilha(notas);
  return (
    <div className="mb-3">
      <TrilhaEntrega
        etapas={montarEtapas(registro, nota)}
        nota={nota}
        notas={notas}
        rastreioDias={data.rastreioDias}
        transportadora={nota?.transportadoraNome ?? registro.transportadoraNome}
      />
    </div>
  );
}
