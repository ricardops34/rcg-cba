-- E-mail de acompanhamento das metas: quem recebe e quais partes, por tipo de
-- perfil (usuário, 17/12/2026). Vendedor, supervisor e gerente nascem ligados
-- e com tudo, como recebiam até hoje; a diretoria, que não recebia, desligada.
-- A agenda (hora, dia do meio, últimos dias) continua a mesma para todos.

INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", v.parametro, v.tipo::"TipoParametro", v.tamanho, v.conteudo, v.descricao, true,
       now(), '2026-12-01 00:00:00'
FROM "empresas" e
CROSS JOIN (VALUES
  ('RESUMO_METAS_VENDEDOR_ATIVO', 'booleano', NULL::int, 'true', 'E-mail de acompanhamento das metas: envia do vendedor'),
  ('RESUMO_METAS_VENDEDOR_ITENS', 'texto', 200, 'meta,falta,semana,projecao,grafico,semanas,vendedores,vendedorSemana', 'E-mail de acompanhamento das metas do vendedor: itens (meta, falta, semana, projecao, grafico, semanas, vendedores, vendedorSemana)'),
  ('RESUMO_METAS_SUPERVISOR_ATIVO', 'booleano', NULL::int, 'true', 'E-mail de acompanhamento das metas: envia do supervisor'),
  ('RESUMO_METAS_SUPERVISOR_ITENS', 'texto', 200, 'meta,falta,semana,projecao,grafico,semanas,vendedores,vendedorSemana', 'E-mail de acompanhamento das metas do supervisor: itens (meta, falta, semana, projecao, grafico, semanas, vendedores, vendedorSemana)'),
  ('RESUMO_METAS_GERENTE_ATIVO', 'booleano', NULL::int, 'true', 'E-mail de acompanhamento das metas: envia do gerente'),
  ('RESUMO_METAS_GERENTE_ITENS', 'texto', 200, 'meta,falta,semana,projecao,grafico,semanas,vendedores,vendedorSemana', 'E-mail de acompanhamento das metas do gerente: itens (meta, falta, semana, projecao, grafico, semanas, vendedores, vendedorSemana)'),
  ('RESUMO_METAS_DIRETORIA_ATIVO', 'booleano', NULL::int, 'false', 'E-mail de acompanhamento das metas: envia da diretoria'),
  ('RESUMO_METAS_DIRETORIA_ITENS', 'texto', 200, 'meta,falta,semana,projecao,grafico,semanas,vendedores,vendedorSemana', 'E-mail de acompanhamento das metas da diretoria: itens (meta, falta, semana, projecao, grafico, semanas, vendedores, vendedorSemana)')
) AS v(parametro, tipo, tamanho, conteudo, descricao)
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
