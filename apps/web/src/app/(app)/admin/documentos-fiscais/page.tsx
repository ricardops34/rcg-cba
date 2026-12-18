"use client";

import Link from "next/link";
import { ConfiguracaoParametros, type SecaoParametros } from "@/components/admin/configuracao-parametros";

const link = "text-primary underline-offset-4 hover:underline";

const SECOES: SecaoParametros[] = [
  {
    titulo: "Busca na SEFAZ",
    descricao: "NF-e e CT-e emitidos contra a empresa entram sozinhos na Central de Notas.",
    campos: [
      {
        chave: "SEFAZ_DFE_AMBIENTE",
        rotulo: "Ambiente",
        opcoes: [
          { valor: "", rotulo: "Desligada" },
          { valor: "producao", rotulo: "Produção" },
          { valor: "homologacao", rotulo: "Homologação (testes)" },
        ],
        ajuda: "Desligada não busca nada. Produção é o uso normal.",
      },
      {
        chave: "SEFAZ_DFE_DATA_INICIAL",
        rotulo: "Buscar documentos emitidos a partir de",
      },
      {
        chave: "SEFAZ_DFE_NFSE",
        rotulo: "Buscar também as notas de serviço (NFS-e) no portal nacional",
      },
    ],
    rodape: (
      <p className="text-sm text-muted-foreground">
        A busca usa o certificado A1 da empresa, cadastrado em{" "}
        <Link href="/admin/empresas" className={link}>
          Administração &gt; Empresas
        </Link>
        .
      </p>
    ),
  },
  {
    titulo: "Envio ao ERP",
    descricao: "Documentos da Central de Notas que vão sozinhos para o ERP como pré-nota.",
    campos: [
      { chave: "ERP_ENVIO_AUTO_NFE", rotulo: "Enviar as NF-e automaticamente" },
      { chave: "ERP_ENVIO_AUTO_CTE", rotulo: "Enviar os CT-e automaticamente" },
      { chave: "ERP_ENVIO_AUTO_DESDE", rotulo: "Só documentos emitidos a partir de" },
    ],
  },
];

/** Configuração da Central de Notas: SEFAZ, NF-e, CT-e, NFS-e e envio ao ERP. */
export default function DocumentosFiscaisPage() {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Busca de NF-e, CT-e e NFS-e na SEFAZ e envio automático à integração com o ERP.
      </p>
      <ConfiguracaoParametros secoes={SECOES} />
    </div>
  );
}
