import type { DocumentoRecebido, NfseServico } from "@plataforma/contracts";
import { dataCivilBr } from "@/lib/data";
import { moeda, numero } from "@/lib/formato";
import { Card, CardContent } from "@/components/ui/card";
import { Info } from "./documento-info";

/** NFS-e: o que foi prestado e onde (Central de Notas, fase 6). */
export function NfseServicoDetalhe({ servico: s, pedido }: { servico: NfseServico; pedido: string | null }) {
  return (
    <Card>
      <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <div className="sm:col-span-4">
          <Info label="Serviço prestado" value={<span className="whitespace-pre-line">{s.descricao}</span>} />
        </div>
        <div className="sm:col-span-2">
          <Info
            label="Código de tributação nacional"
            value={[s.codigoNacional, s.descricaoNacional].filter(Boolean).join(" — ")}
          />
        </div>
        <Info label="Código municipal" value={s.codigoMunicipal} />
        <Info label="NBS" value={s.codigoNbs} />
        <Info label="Competência" value={s.competencia && dataCivilBr(s.competencia)} />
        <Info label="Município emissor" value={s.municipioEmissor} />
        <Info label="Local da prestação" value={s.municipioPrestacao} />
        <Info label="Pedido citado" value={pedido} />
      </CardContent>
    </Card>
  );
}

const RETIDO = { tomador: "Pela empresa tomadora", intermediario: "Pelo intermediário" } as const;

/** NFS-e: do valor do serviço ao líquido, com o ISS e o que é retido na fonte. */
export function NfseTotais({ servico: s, d }: { servico: NfseServico; d: DocumentoRecebido }) {
  return (
    <Card>
      <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Info label="Vl. do serviço" value={moeda(s.valorServico)} />
        <Info label="Desconto" value={moeda(s.descontoIncondicionado)} />
        <Info label="Desconto condicionado" value={moeda(s.descontoCondicionado)} />
        <Info label="Vl. Total" value={moeda(d.valorTotal)} />
        <Info label="Base do ISS" value={moeda(s.baseIss)} />
        <Info label="ISS" value={`${moeda(s.valorIss)} (${numero(s.aliquotaIss)}%)`} />
        <Info label="ISS devido em" value={s.municipioIncidencia} />
        <Info label="ISS retido" value={s.issRetidoPor ? RETIDO[s.issRetidoPor] : "Não"} />
        <Info label="INSS retido" value={moeda(s.retencaoInss)} />
        <Info label="IRRF" value={moeda(s.retencaoIrrf)} />
        <Info label="CSLL, PIS e COFINS retidos" value={moeda(s.retencaoContribuicoes)} />
        <Info label="Total retido" value={moeda(s.totalRetido)} />
        <Info label="Vl. líquido" value={<span className="font-semibold">{moeda(s.valorLiquido)}</span>} />
      </CardContent>
    </Card>
  );
}
