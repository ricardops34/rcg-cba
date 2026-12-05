"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import type { PlataformaEmpresaAdmin } from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { useListaLocal } from "@/hooks/use-lista-local";
import { confirmar } from "@/components/ui/confirmar";
import { UserMinus, UserPlus, Users } from "lucide-react";


/**
 * Quem administra esta empresa.
 *
 * A regra do negócio: todo cadastro nasce com um administrador, e a **mesma
 * conta pode administrar várias empresas** — em cada uma ela ocupa uma vaga do
 * limite de usuários, porque a vaga é do vínculo, não da pessoa.
 *
 * Por isso a coluna "Administra": deixa claro que remover alguém daqui não
 * apaga a conta, que segue respondendo pelas outras empresas dela.
 */
export function AdministradoresSection({ empresaId }: { empresaId: string }) {
  const [email, setEmail] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["plataforma", "empresas", empresaId, "administradores"],
    queryFn: () =>
      apiFetch<PlataformaEmpresaAdmin[]>(
        `/plataforma/empresas/${empresaId}/administradores`,
      ),
  });

  const admins = data ?? [];
  const ultimo = admins.length <= 1;

  const vincular = async () => {
    const alvo = email.trim().toLowerCase();
    if (!alvo) return;
    setOcupado(true);
    try {
      await apiFetch(`/plataforma/empresas/${empresaId}/administradores`, {
        method: "POST",
        body: { email: alvo },
      });
      toast.success("Conta vinculada como administradora desta empresa");
      setEmail("");
      void refetch();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Não foi possível vincular",
      );
    } finally {
      setOcupado(false);
    }
  };

  const desvincular = async (admin: PlataformaEmpresaAdmin) => {
    const aviso =
      admin.empresasQueAdministra > 1
        ? `A conta continua administrando as outras ${admin.empresasQueAdministra - 1} empresas.`
        : "A conta continua existindo; só deixa de administrar esta empresa.";
    if (
      !(await confirmar({
        titulo: `Remover ${admin.nome} da administração desta empresa?`,
        descricao: aviso,
        acao: "Remover",
        destrutiva: true,
      }))
    )
      return;
    setOcupado(true);
    try {
      await apiFetch(
        `/plataforma/empresas/${empresaId}/administradores/${admin.usuarioId}`,
        { method: "DELETE" },
      );
      toast.success("Conta removida da administração desta empresa");
      void refetch();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Não foi possível remover",
      );
    } finally {
      setOcupado(false);
    }
  };

  const lista = useListaLocal(data, {
    tela: "plataforma-empresa-admins",
    ordenacao: {
      nome: (a) => a.nome,
      email: (a) => a.email,
      empresasQueAdministra: (a) => a.empresasQueAdministra,
    },
    ordemInicial: { sortBy: "nome", sortOrder: "asc" },
  });
  const colunas: ColumnDef<PlataformaEmpresaAdmin>[] = [
    {
      header: "Nome",
      sortKey: "nome",
      cell: (a) => (
        <span className="font-medium">
          {a.nome}
          {!a.ativo && (
            <Badge variant="outline" className="ml-2 text-[10px]">
              inativo
            </Badge>
          )}
        </span>
      ),
    },
    { header: "E-mail", sortKey: "email", className: "font-mono text-xs", cell: (a) => a.email },
    {
      header: "Empresas gerenciadas",
      sortKey: "empresasQueAdministra",
      cell: (a) =>
        a.empresasQueAdministra > 1 ? (
          <Badge variant="secondary" className="text-xs">
            {a.empresasQueAdministra} empresas
          </Badge>
        ) : (
          <span className="text-xs text-muted-foreground">Somente esta</span>
        ),
    },
    {
      id: "acoes",
      header: "",
      className: "w-28 text-right",
      cell: (a) => (
        <Button
          variant="ghost"
          size="sm"
          disabled={ocupado || ultimo}
          title={
            ultimo
              ? "É o único administrador desta empresa — vincule outro antes de remover"
              : undefined
          }
          onClick={() => void desvincular(a)}
          className="hover:text-destructive"
        >
          <UserMinus className="size-3.5" /> Remover
        </Button>
      ),
    },
  ];

  return (
    <Card className="shadow-xs border-border/60">
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Users className="size-4 text-primary" /> Administradores desta Empresa
          </span>
          {admins.length > 0 && (
            <Badge variant="secondary" className="font-normal">
              {admins.length} administrador(es)
            </Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-64 flex-1 space-y-1.5">
            <Label htmlFor="novoAdmin" className="text-xs font-medium">Vincular conta existente</Label>
            <Input
              id="novoAdmin"
              type="email"
              placeholder="pessoa@empresa.com.br"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void vincular()}
            />
          </div>
          <Button onClick={vincular} disabled={ocupado || !email.trim()} className="gap-2 shadow-xs">
            <UserPlus className="size-4" /> Vincular
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          A conta precisa já existir na plataforma. Ao vincular, ela assume a administração desta empresa mantendo a mesma senha.
        </p>

        <EntityTable
          columns={colunas}
          rows={lista.rows}
          rowKey={(a) => a.usuarioId}
          isLoading={isLoading}
          error={error}
          emptyMessage="Nenhum administrador vinculado a esta empresa."
          {...lista.tabela}
        />
      </CardContent>
    </Card>
  );
}

