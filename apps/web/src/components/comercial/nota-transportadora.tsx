"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, PackageCheck, Send } from "lucide-react";
import { toast } from "sonner";
import type { NotaTransportadora } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { decimalDigitado } from "@/lib/numero-digitado";
import { useAuthStore } from "@/stores/auth-store";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Servico = "coleta" | "envio";
const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** Coleta e envio da nota, quando a transportadora dela tem o serviço ligado. */
export function NotaTransportadoraAcoes({ notaId }: { notaId: string }) {
  const podeEditar = useAuthStore((s) => s.hasPermission)("transportadoras", "editar");
  const [aberto, setAberto] = useState<Servico | null>(null);
  const { data } = useQuery({
    queryKey: ["notas-saida", notaId, "transportadora"],
    queryFn: () => apiFetch<NotaTransportadora>(`/notas-saida/${notaId}/transportadora`),
  });
  if (!data) return null;
  const { podePedirColeta, podeEnviarNota, coletaPedidaEm, envioEm } = data;
  const acoes = podeEditar && (podePedirColeta || podeEnviarNota);
  if (!acoes && !coletaPedidaEm && !envioEm) return null;
  return (
    <div className="mt-3 space-y-2 border-t pt-3">
      {coletaPedidaEm && (
        <p className="text-sm">
          Coleta pedida em {quando(coletaPedidaEm)}
          {data.coletaNumero ? `, número ${data.coletaNumero}` : ", sem número informado pela transportadora"}
        </p>
      )}
      {envioEm && (
        <p className="text-sm">
          Nota enviada à transportadora em {quando(envioEm)}
          {data.envioProtocolo
            ? `, protocolo ${data.envioProtocolo}`
            : ", sem protocolo informado pela transportadora"}
        </p>
      )}
      {acoes && (
        <div className="flex flex-wrap gap-2">
          {podeEnviarNota && (
            <Button variant="outline" size="sm" onClick={() => setAberto("envio")}>
              <Send className="size-4" />
              {envioEm ? "Enviar de novo" : "Enviar à transportadora"}
            </Button>
          )}
          {podePedirColeta && (
            <Button variant="outline" size="sm" onClick={() => setAberto("coleta")}>
              <PackageCheck className="size-4" />
              {coletaPedidaEm ? "Pedir outra coleta" : "Pedir coleta"}
            </Button>
          )}
        </div>
      )}
      {aberto && (
        <ServicoDialog
          key={aberto}
          notaId={notaId}
          servico={aberto}
          dados={data}
          onFechar={() => setAberto(null)}
        />
      )}
    </div>
  );
}

function ServicoDialog({
  notaId,
  servico,
  dados,
  onFechar,
}: {
  notaId: string;
  servico: Servico;
  dados: NotaTransportadora;
  onFechar: () => void;
}) {
  const queryClient = useQueryClient();
  const usuario = useAuthStore((s) => s.user?.nome ?? "");
  const coleta = servico === "coleta";
  const feitoEm = coleta ? dados.coletaPedidaEm : dados.envioEm;
  const [volumes, setVolumes] = useState(dados.volumes ? String(Math.ceil(dados.volumes)) : "");
  const [peso, setPeso] = useState(dados.pesoKg ? String(dados.pesoKg).replace(".", ",") : "");
  const [limite, setLimite] = useState("");
  const [solicitante, setSolicitante] = useState(usuario.slice(0, 60));
  const [observacao, setObservacao] = useState("");
  const pesoKg = decimalDigitado(peso);
  const valido = Number(volumes) >= 1 && pesoKg > 0 && (!coleta || (!!limite && !!solicitante.trim()));

  const enviar = useMutation({
    mutationFn: () =>
      apiFetch<NotaTransportadora>(`/notas-saida/${notaId}/transportadora/${servico}`, {
        method: "POST",
        body: {
          volumes: Number(volumes),
          pesoKg,
          ...(feitoEm ? { repetir: true } : {}),
          ...(coleta ? { limite: limite.slice(0, 16), solicitante: solicitante.trim(), observacao } : {}),
        },
      }),
    onSuccess: (r) => {
      queryClient.setQueryData(["notas-saida", notaId, "transportadora"], r);
      toast.success(coleta ? "Coleta pedida." : "Nota enviada à transportadora.");
      onFechar();
    },
    onError: (e: Error) => {
      toast.error(e.message);
      // A transportadora pode ter recebido mesmo sem responder.
      void queryClient.invalidateQueries({ queryKey: ["notas-saida", notaId, "transportadora"] });
    },
  });

  return (
    <Dialog open onOpenChange={(a) => !a && !enviar.isPending && onFechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{coleta ? "Pedir coleta" : "Enviar nota à transportadora"}</DialogTitle>
          <DialogDescription>
            {dados.transportadora}.
            {feitoEm &&
              ` ${coleta ? "Já houve um pedido" : "Já foi enviada"} em ${quando(feitoEm)}: confirme com a transportadora antes de repetir.`}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <FieldLabel htmlFor="nt-volumes">Volumes</FieldLabel>
            <Input
              id="nt-volumes"
              inputMode="numeric"
              maxLength={5}
              value={volumes}
              onChange={(e) => setVolumes(e.target.value.replace(/\D/g, ""))}
            />
          </div>
          <div className="space-y-1.5">
            <FieldLabel htmlFor="nt-peso">Peso (kg)</FieldLabel>
            <Input
              id="nt-peso"
              inputMode="decimal"
              maxLength={12}
              value={peso}
              onChange={(e) => setPeso(e.target.value)}
            />
          </div>
          {coleta && (
            <>
              <div className="space-y-1.5">
                <FieldLabel htmlFor="nt-limite">Coletar até</FieldLabel>
                <Input
                  id="nt-limite"
                  type="datetime-local"
                  value={limite}
                  onChange={(e) => setLimite(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <FieldLabel htmlFor="nt-solicitante">Solicitante</FieldLabel>
                <Input
                  id="nt-solicitante"
                  maxLength={60}
                  value={solicitante}
                  onChange={(e) => setSolicitante(e.target.value)}
                />
              </div>
              <div className="col-span-2 space-y-1.5">
                <FieldLabel htmlFor="nt-observacao">Observação</FieldLabel>
                <Textarea
                  id="nt-observacao"
                  maxLength={500}
                  value={observacao}
                  onChange={(e) => setObservacao(e.target.value)}
                />
              </div>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={enviar.isPending} onClick={onFechar}>
            Cancelar
          </Button>
          <Button disabled={!valido || enviar.isPending} onClick={() => enviar.mutate()}>
            {enviar.isPending && <Loader2 className="size-4 animate-spin" />}
            {coleta ? "Pedir coleta" : "Enviar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
