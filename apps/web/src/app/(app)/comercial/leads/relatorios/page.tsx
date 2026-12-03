"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import {
  LEAD_ETAPA_LABEL,
  LEAD_ORIGEM_LABEL,
  type LeadOrigem,
  type LeadRelatorio,
} from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/**
 * Relatórios gerenciais de leads (Fase 4 de docs/planos/2026-12-03-trabalhar-o-lead.md).
 *
 * Só supervisores e gerentes (decisão do usuário, 03/12/2026): a rotina
 * `leads-relatorios` não é dada ao Vendedor, e a API recusa quem não
 * distribui mesmo com a permissão. Esta tela só mostra.
 *
 * Forma: números em destaque, tabelas e barras de uma cor só (cada barra mede
 * uma grandeza, com o valor escrito ao lado) — nada de paleta por série.
 */

const hojeLocal = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const inicioDoMes = () => `${hojeLocal().slice(0, 8)}01`;

const pct = (parte: number, todo: number) =>
  todo ? `${Math.round((parte / todo) * 1000) / 10}%` : "—";
const horas = (h: number | null) =>
  h == null ? "—" : h < 48 ? `${h.toLocaleString("pt-BR")} h` : `${Math.round(h / 24)} dias`;
const moeda = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const nomeMes = (ym: string) => {
  const [a, m] = ym.split("-").map(Number);
  return new Date(a, m - 1, 15).toLocaleDateString("pt-BR", { month: "short", year: "2-digit" });
};

interface VendedorEscopo {
  id: string;
  nome: string;
  nomeReduzido: string | null;
}

/** Barra horizontal de uma grandeza; o valor vem escrito ao lado (não só a cor). */
function Barra({ valor, max, titulo }: { valor: number; max: number; titulo: string }) {
  const w = max > 0 ? Math.max(valor > 0 ? 2 : 0, (valor / max) * 100) : 0;
  return (
    <div className="h-2 w-full min-w-24 rounded-full bg-muted" title={titulo}>
      <div className="h-2 rounded-full bg-primary" style={{ width: `${w}%` }} />
    </div>
  );
}

function Numero({ rotulo, valor, detalhe }: { rotulo: string; valor: string; detalhe?: string }) {
  return (
    <Card>
      <CardContent className="space-y-1 p-4">
        <p className="text-xs text-muted-foreground">{rotulo}</p>
        <p className="text-2xl font-semibold tabular-nums">{valor}</p>
        {detalhe && <p className="text-xs text-muted-foreground">{detalhe}</p>}
      </CardContent>
    </Card>
  );
}

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{titulo}</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto">{children}</CardContent>
    </Card>
  );
}

export default function RelatoriosLeadsPage() {
  const pode = useAuthStore((s) => s.hasPermission);
  const [de, setDe] = useState(inicioDoMes());
  const [ate, setAte] = useState(hojeLocal());
  const [vendedorId, setVendedorId] = useState("todos");
  const [origem, setOrigem] = useState("todas");

  const escopo = useQuery({
    queryKey: ["escopo", "vendedores"],
    queryFn: () =>
      apiFetch<{ data: VendedorEscopo[]; restrito: boolean }>("/escopo/vendedores"),
  });
  const rel = useQuery({
    queryKey: ["leads", "relatorios", de, ate, vendedorId, origem],
    queryFn: () =>
      apiFetch<LeadRelatorio>("/leads/relatorios", {
        query: {
          de,
          ate,
          ...(vendedorId !== "todos" ? { vendedorId } : {}),
          ...(origem !== "todas" ? { origem } : {}),
        },
      }),
    enabled: !!de && !!ate && pode("leads-relatorios", "visualizar"),
    retry: false,
  });

  if (!pode("leads-relatorios", "visualizar"))
    return (
      <p className="text-sm text-muted-foreground">
        Os relatórios de leads são da supervisão e da gerência.
      </p>
    );

  const r = rel.data;
  return (
    <div className="space-y-4">
      {/* Filtros: uma linha, acima de tudo. */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">De</p>
          <Input type="date" value={de} onChange={(e) => setDe(e.target.value)} className="h-8 w-40" />
        </div>
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Até</p>
          <Input type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="h-8 w-40" />
        </div>
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Vendedor</p>
          <Select value={vendedorId} onValueChange={setVendedorId}>
            <SelectTrigger className="h-8 w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Toda a equipe</SelectItem>
              {(escopo.data?.data ?? []).map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {v.nomeReduzido || v.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Origem</p>
          <Select value={origem} onValueChange={setOrigem}>
            <SelectTrigger className="h-8 w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              {(Object.keys(LEAD_ORIGEM_LABEL) as LeadOrigem[]).map((o) => (
                <SelectItem key={o} value={o}>
                  {LEAD_ORIGEM_LABEL[o]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {rel.isFetching && <Loader2 className="mb-2 size-4 animate-spin text-muted-foreground" />}
      </div>

      {rel.error ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            {rel.error instanceof ApiError ? rel.error.message : "Não foi possível montar o relatório."}
          </CardContent>
        </Card>
      ) : !r ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <Numero rotulo="Leads que entraram" valor={String(r.resumo.criados)} />
            <Numero
              rotulo="Viraram cliente (dos que entraram)"
              valor={pct(r.resumo.convertidosDaSafra, r.resumo.criados)}
              detalhe={`${r.resumo.convertidosDaSafra} de ${r.resumo.criados}`}
            />
            <Numero rotulo="Conversões no período" valor={String(r.resumo.convertidosNoPeriodo)} />
            <Numero rotulo="Descartes no período" valor={String(r.resumo.descartadosNoPeriodo)} />
            <Numero rotulo="Contatos registrados" valor={String(r.resumo.contatosNoPeriodo)} />
            <Numero
              rotulo="Na fila sem vendedor"
              valor={String(r.fila.total)}
              detalhe={r.fila.total ? `esperando em média ${horas(r.fila.horasMedia)}` : undefined}
            />
          </div>

          <Secao titulo="Equipe">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Vendedor</TableHead>
                  <TableHead className="text-right">Recebidos</TableHead>
                  <TableHead className="text-right">Assumidos</TableHead>
                  <TableHead className="text-right">Até assumir</TableHead>
                  <TableHead className="text-right">Até 1º contato</TableHead>
                  <TableHead className="text-right">Contatos</TableHead>
                  <TableHead className="text-right">Viraram cliente</TableHead>
                  <TableHead className="text-right">Descartados</TableHead>
                  <TableHead className="text-right">Abertos hoje</TableHead>
                  <TableHead className="text-right">Passo atrasado</TableHead>
                  <TableHead className="text-right">Sem passo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.porVendedor.map((v) => (
                  <TableRow key={v.vendedorId}>
                    <TableCell className="font-medium">{v.nome}</TableCell>
                    <TableCell className="text-right tabular-nums">{v.recebidos}</TableCell>
                    <TableCell className="text-right tabular-nums">{v.assumidos}</TableCell>
                    <TableCell className="text-right tabular-nums">{horas(v.horasAteAssumir)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {horas(v.horasAtePrimeiroContato)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{v.contatos}</TableCell>
                    <TableCell className="text-right tabular-nums">{v.convertidos}</TableCell>
                    <TableCell className="text-right tabular-nums">{v.descartados}</TableCell>
                    <TableCell className="text-right tabular-nums">{v.abertos}</TableCell>
                    <TableCell className="text-right tabular-nums">{v.atrasados}</TableCell>
                    <TableCell className="text-right tabular-nums">{v.semPasso}</TableCell>
                  </TableRow>
                ))}
                {!r.porVendedor.length && (
                  <TableRow>
                    <TableCell colSpan={11} className="text-center text-muted-foreground">
                      Nenhum vendedor na equipe.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Secao>

          <div className="grid gap-4 lg:grid-cols-2">
            <Secao titulo="Funil dos leads que entraram">
              <Table>
                <TableBody>
                  {r.funil.map((f, i) => (
                    <TableRow key={f.etapa}>
                      <TableCell className="w-40">
                        {f.etapa === "convertido" ? "Virou cliente" : LEAD_ETAPA_LABEL[f.etapa]}
                      </TableCell>
                      <TableCell>
                        <Barra
                          valor={f.total}
                          max={r.funil[0]?.total ?? 0}
                          titulo={`${f.total} leads`}
                        />
                      </TableCell>
                      <TableCell className="w-16 text-right tabular-nums">{f.total}</TableCell>
                      <TableCell className="w-20 text-right text-xs text-muted-foreground tabular-nums">
                        {i === 0 ? "" : pct(f.total, r.funil[i - 1].total)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="pt-2 text-xs text-muted-foreground">
                A porcentagem é a passagem da etapa anterior para esta.
              </p>
            </Secao>

            <Secao titulo="Tempo médio em cada etapa">
              {!r.tempoPorEtapa.length ? (
                <p className="text-sm text-muted-foreground">Nenhuma troca de etapa no período.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Etapa</TableHead>
                      <TableHead />
                      <TableHead className="text-right">Tempo médio</TableHead>
                      <TableHead className="text-right">Trocas</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {r.tempoPorEtapa.map((t) => (
                      <TableRow key={t.etapa}>
                        <TableCell>{LEAD_ETAPA_LABEL[t.etapa]}</TableCell>
                        <TableCell>
                          <Barra
                            valor={t.horasMedia}
                            max={Math.max(...r.tempoPorEtapa.map((x) => x.horasMedia))}
                            titulo={horas(t.horasMedia)}
                          />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{horas(t.horasMedia)}</TableCell>
                        <TableCell className="text-right tabular-nums">{t.trocas}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Secao>

            <Secao titulo="Velocidade do primeiro contato × conversão">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Da entrega ao 1º contato</TableHead>
                    <TableHead className="text-right">Leads</TableHead>
                    <TableHead className="text-right">Viraram cliente</TableHead>
                    <TableHead>Taxa</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.velocidade.map((v) => (
                    <TableRow key={v.faixa}>
                      <TableCell>{v.faixa}</TableCell>
                      <TableCell className="text-right tabular-nums">{v.total}</TableCell>
                      <TableCell className="text-right tabular-nums">{v.convertidos}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Barra
                            valor={v.total ? v.convertidos / v.total : 0}
                            max={1}
                            titulo={pct(v.convertidos, v.total)}
                          />
                          <span className="w-14 text-right text-xs tabular-nums">
                            {pct(v.convertidos, v.total)}
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="pt-2 text-xs text-muted-foreground">
                Dos leads que entraram no período e foram entregues a um vendedor.
              </p>
            </Secao>

            <Secao titulo="Por origem">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Origem</TableHead>
                    <TableHead className="text-right">Entraram</TableHead>
                    <TableHead className="text-right">Viraram cliente</TableHead>
                    <TableHead className="text-right">Descartados</TableHead>
                    <TableHead className="text-right">Conversão</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.porOrigem.map((o) => (
                    <TableRow key={o.origem}>
                      <TableCell>{LEAD_ORIGEM_LABEL[o.origem]}</TableCell>
                      <TableCell className="text-right tabular-nums">{o.criados}</TableCell>
                      <TableCell className="text-right tabular-nums">{o.convertidos}</TableCell>
                      <TableCell className="text-right tabular-nums">{o.descartados}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {pct(o.convertidos, o.criados)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!r.porOrigem.length && (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-muted-foreground">
                        Nenhum lead entrou no período.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </Secao>

            <Secao titulo="Motivos de perda (descartes no período)">
              {!r.motivosPerda.length ? (
                <p className="text-sm text-muted-foreground">Nenhum descarte no período.</p>
              ) : (
                <Table>
                  <TableBody>
                    {r.motivosPerda.map((m) => (
                      <TableRow key={m.motivo}>
                        <TableCell className="max-w-56">{m.motivo}</TableCell>
                        <TableCell>
                          <Barra
                            valor={m.total}
                            max={r.motivosPerda[0].total}
                            titulo={`${m.total} descartes`}
                          />
                        </TableCell>
                        <TableCell className="w-16 text-right tabular-nums">{m.total}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Secao>

            <Secao titulo="Municípios (leads que entraram)">
              {!r.porMunicipio.length ? (
                <p className="text-sm text-muted-foreground">Sem município informado.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Município</TableHead>
                      <TableHead className="text-right">Entraram</TableHead>
                      <TableHead className="text-right">Viraram cliente</TableHead>
                      <TableHead className="text-right">Conversão</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {r.porMunicipio.map((m) => (
                      <TableRow key={m.municipio}>
                        <TableCell>{m.municipio}</TableCell>
                        <TableCell className="text-right tabular-nums">{m.criados}</TableCell>
                        <TableCell className="text-right tabular-nums">{m.convertidos}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {pct(m.convertidos, m.criados)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Secao>
          </div>

          <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
            <Secao titulo="Últimos 12 meses">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mês</TableHead>
                    <TableHead>Entraram</TableHead>
                    <TableHead className="w-14" />
                    <TableHead>Viraram cliente</TableHead>
                    <TableHead className="w-14" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.evolucao.map((e) => {
                    const max = Math.max(1, ...r.evolucao.map((x) => x.criados));
                    return (
                      <TableRow key={e.mes}>
                        <TableCell className="capitalize">{nomeMes(e.mes)}</TableCell>
                        <TableCell>
                          <Barra valor={e.criados} max={max} titulo={`${e.criados} entraram`} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{e.criados}</TableCell>
                        <TableCell>
                          <Barra
                            valor={e.convertidos}
                            max={max}
                            titulo={`${e.convertidos} viraram cliente`}
                          />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{e.convertidos}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <p className="pt-2 text-xs text-muted-foreground">
                As duas barras usam a mesma escala; não depende do período escolhido.
              </p>
            </Secao>

            <div className="space-y-3">
              <Numero
                rotulo="Orçamentos feitos a partir dos leads que entraram"
                valor={String(r.orcamentos.total)}
              />
              <Numero
                rotulo="Orçamentos aprovados"
                valor={String(r.orcamentos.aprovados)}
                detalhe={moeda(r.orcamentos.valorAprovado)}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
