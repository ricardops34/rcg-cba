-- Resumo e acompanhamento das metas por e-mail só saem em dia útil e no horário
-- de atendimento da empresa (07/12/2026, docs/planos/2026-12-03-resumo-por-email.md).
-- A regra é código: a opção "só em dias úteis" deixou de existir.
DELETE FROM "parametros_empresa" WHERE "parametro" = 'RESUMO_SO_DIAS_UTEIS';
