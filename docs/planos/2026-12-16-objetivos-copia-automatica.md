# Objetivos: cópia automática, registro de origem e exclusão em lote

Pedido do usuário em 16/12/2026. **Implementado; falta conferência visual e publicar.**

## Decisões

- **Cópia automática** (`objetivos-varredura.service.ts`): dia 1, a partir das
  01:00 (`HORARIO_TIMEZONE`), mês anterior → mês atual, sem reajuste, com as
  linhas por categoria. Roda a cada 10 minutos durante o dia 1 inteiro, para
  uma API reiniciando à 01:00 não perder a virada; depois do dia 1 não copia
  mais (a tela tem **Copiar período**).
- Só recebe quem **não tem registro nenhum** no mês. O excluído também conta:
  senão a varredura recriaria o que alguém acabou de apagar no próprio dia 1.
- Vendedor inativo ou objetivo inativo não é copiado.
- **Registro** em duas colunas de `objetivos_vendedor_mes` (sem tabela nova):
  `origem` (manual, copia, realizado, automatico, integracao) e
  `origemParametros` (período, percentual, modo, valor de partida, valor
  calculado). Não mudam na edição. Autor e datas são os campos de auditoria de
  sempre. Objetivo antigo aparece como "Não registrada".
- **Exclusão em lote**: `POST /objetivos/excluir-lote`, permissão
  `objetivos.excluir`, soft delete, respeitando a hierarquia.
- A trava de um objetivo por vendedor/mês virou índice **parcial** (só não
  excluídos). Antes, refazer um mês apagado dava erro de duplicidade.
