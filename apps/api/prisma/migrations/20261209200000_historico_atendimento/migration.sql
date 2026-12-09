-- Histórico de atendimento na Posição de Cliente (2026-12-09,
-- docs/planos/2026-12-09-historico-atendimento.md): o vendedor registra uma
-- observação classificada, guardada como atividade concluída do tipo
-- `historico`. Nada de menu ou permissão: usa a aba que já existe.
ALTER TYPE "TipoAtividade" ADD VALUE IF NOT EXISTS 'historico';

CREATE TYPE "ClassificacaoHistorico" AS ENUM ('reclamacao', 'observacao', 'nao_atendimento', 'outros');

ALTER TABLE "atividades" ADD COLUMN "classificacao" "ClassificacaoHistorico";
