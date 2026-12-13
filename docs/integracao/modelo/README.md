# Fontes de referência (não compilar)

Rotinas de importação de XML que rodam no Protheus do cliente, guardadas aqui
**só como referência** para a Central de Notas
(`docs/planos/2026-12-10-central-de-notas.md`). Não fazem parte da integração
BJ e não vão para o `G:`; a solução é a rotina BJ própria em
`docs/integracao/advpl`.

| Fonte | O que mostra |
|---|---|
| `COMMI010.PRW` | Importador de XML: SDS/SDT, consulta pelo TSS e geração da pré-nota (`MATA140`) |
| `COMXI010.PRW` | Funções de apoio do importador (amarração SA5 via `MATA061`, e-mail) |
| `COMXCTE.prw` / `ImpConhFrete.prw` | CT-e na mesma SDS e conhecimento de frete (`MATA140`/`MATA103`) |
| `RastrTransp.tlpp` / `WSTranspFL.prw` | Rastreio de transportadora |

Recebidos do usuário em 2026-12-10; versionados em 2026-12-12 a pedido dele.
