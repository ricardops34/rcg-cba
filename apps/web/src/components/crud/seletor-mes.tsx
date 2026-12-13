"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const MESES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const doisDigitos = (n: number) => String(n).padStart(2, "0");

/** O mês de hoje, no formato do seletor (AAAA-MM). */
export function mesAtual(hoje = new Date()): string {
  return `${hoje.getFullYear()}-${doisDigitos(hoje.getMonth() + 1)}`;
}

/** O mês `n` meses depois (ou antes, se negativo). */
export function somarMeses(mes: string, n: number): string {
  const [ano, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(ano, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${doisDigitos(d.getUTCMonth() + 1)}`;
}

/** Primeiro e último dia do mês, em AAAA-MM-DD. */
export function limitesDoMes(mes: string): { de: string; ate: string } {
  const [ano, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  return { de: `${mes}-01`, ate: `${mes}-${doisDigitos(ultimo)}` };
}

/**
 * Mês e ano com as setas de anterior/próximo. `null` = todos os meses (o ano
 * some). `anoInicial` é o primeiro ano da lista.
 */
export function SeletorMes({
  value,
  onChange,
  anoInicial = new Date().getFullYear() - 5,
}: {
  value: string | null;
  onChange: (mes: string | null) => void;
  anoInicial?: number;
}) {
  const anoHoje = new Date().getFullYear();
  const [ano, mes] = (value ?? mesAtual()).split("-").map(Number);
  const primeiro = Math.min(anoInicial, ano);
  const anos = Array.from({ length: Math.max(anoHoje, ano) - primeiro + 1 }, (_, i) => Math.max(anoHoje, ano) - i);

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="outline"
        size="icon"
        className="size-8"
        aria-label="Mês anterior"
        disabled={!value}
        onClick={() => value && onChange(somarMeses(value, -1))}
      >
        <ChevronLeft className="size-4" />
      </Button>
      <Select
        value={value ? String(mes) : "todos"}
        onValueChange={(v) => onChange(v === "todos" ? null : `${ano}-${doisDigitos(Number(v))}`)}
      >
        <SelectTrigger size="sm" className="w-40" aria-label="Mês">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="todos">Todos os meses</SelectItem>
          {MESES.map((nome, i) => (
            <SelectItem key={nome} value={String(i + 1)}>
              {nome}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value && (
        <Select value={String(ano)} onValueChange={(v) => onChange(`${v}-${doisDigitos(mes)}`)}>
          <SelectTrigger size="sm" className="w-24" aria-label="Ano">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {anos.map((a) => (
              <SelectItem key={a} value={String(a)}>
                {a}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Button
        variant="outline"
        size="icon"
        className="size-8"
        aria-label="Próximo mês"
        disabled={!value}
        onClick={() => value && onChange(somarMeses(value, 1))}
      >
        <ChevronRight className="size-4" />
      </Button>
    </div>
  );
}
