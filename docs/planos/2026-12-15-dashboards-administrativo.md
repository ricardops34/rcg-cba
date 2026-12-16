# Dashboards do Administrativo

Pedido do usuário (15/12/2026): dashboard na tela Entregas, um de fretes para
entrega de vendas e um dos documentos fiscais recebidos e lançados (NF-e, CT-e e
NFS-e).

| Onde | O que mostra | Estado |
|---|---|---|
| Fretes > Dashboard | CT-e pagos pela empresa sobre notas de saída (frete de compra fica fora). É o "fretes para entrega de vendas" | Já existia; passou a usar as peças comuns |
| Entregas > Dashboard | Notas por transportadora, no prazo, dias até coleta e entrega, situação, cidades | Feito; depende do rastreio ligado para ter prazo e entrega |
| Central de Notas > Dashboard | Recebidos, lançados e a lançar por tipo, idade do que falta, dias até lançar, fornecedores | Feito |

## Decisões

- **Lançado** = nota de entrada classificada vinda do ERP. Pré-nota não conta.
- **A lançar** = documento da Central em `nao_lancado`.
- Nota de entrada emitida pela própria empresa fica fora (não é recebida).
- A Central ainda não recebe NFS-e: só aparecem as lançadas, e a tela diz isso.
- Tipo sai do modelo da chave de acesso e, sem chave, da espécie. Energia e
  telefone entram em "outras espécies", citadas no rodapé.
- Período máximo de um ano. Nenhuma tabela nova.
- Peças comuns em `apps/web/src/components/graficos/painel.tsx`.

## Falta

- Conferência na tela com os dados da produção e publicação.
