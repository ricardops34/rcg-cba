-- Resumo por e-mail: periodicidade, dia e itens por tipo de perfil (usuário,
-- 17/12/2026). Supervisor, gerente e diretoria deixam de dividir a
-- configuração "equipe": cada um ganha a sua, nascida com os valores de hoje,
-- para nada mudar no primeiro envio. Os parâmetros RESUMO_EQUIPE_* saem.

INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), eq."empresaId", 'RESUMO_' || p.nome || substr(eq."parametro", length('RESUMO_EQUIPE') + 1),
       eq."tipo", eq."tamanho", eq."conteudo",
       eq."descricao",
       eq."ativo", now(), eq."updatedAt"
FROM "parametros_empresa" eq
CROSS JOIN (VALUES ('SUPERVISOR', 'supervisor'), ('GERENTE', 'gerente'), ('DIRETORIA', 'diretoria')) AS p(nome, rotulo)
WHERE eq."parametro" IN ('RESUMO_EQUIPE_PERIODICIDADE', 'RESUMO_EQUIPE_DIA', 'RESUMO_EQUIPE_ITENS')
ON CONFLICT ("empresaId", "parametro") DO NOTHING;

-- Descrições escritas por inteiro (a de antes ainda falava em "7 = domingo").
UPDATE "parametros_empresa" pe
   SET "descricao" = 'Resumo por e-mail ' || q.de || ': ' || CASE split_part(pe."parametro", '_', 3)
         WHEN 'PERIODICIDADE' THEN 'diaria, semanal ou mensal'
         WHEN 'DIA' THEN 'dia da semana (1 = segunda ... 5 = sexta) ou do mês (1 a 28)'
         ELSE 'itens (metas, evolucao, cobertura, oportunidades, risco, comodato, leads, orcamentos, atendimento, agenda)'
       END
  FROM (VALUES ('SUPERVISOR', 'do supervisor'), ('GERENTE', 'do gerente'), ('DIRETORIA', 'da diretoria')) AS q(nome, de)
 WHERE pe."parametro" IN ('RESUMO_' || q.nome || '_PERIODICIDADE', 'RESUMO_' || q.nome || '_DIA', 'RESUMO_' || q.nome || '_ITENS');

DELETE FROM "parametros_empresa"
 WHERE "parametro" IN ('RESUMO_EQUIPE_PERIODICIDADE', 'RESUMO_EQUIPE_DIA', 'RESUMO_EQUIPE_ITENS');
