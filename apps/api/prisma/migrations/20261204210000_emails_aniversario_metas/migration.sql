-- E-mails automáticos de aniversário e de acompanhamento das metas
-- (docs/planos/2026-12-04-emails-aniversario-metas.md). Usam o histórico
-- `resumo_email_envios` do resumo, com chaves próprias de período
-- (`A2026`, `MT2026-12-15`): só parâmetros novos. Nascem DESLIGADOS.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", p.parametro, p.tipo::"TipoParametro", p.tamanho, p.conteudo, p.descricao, true, now(), now()
FROM "empresas" e
CROSS JOIN (VALUES
  ('RESUMO_ANIV_ATIVO', 'booleano', NULL::int, 'false', 'E-mail de feliz aniversário a vendedor, supervisor e gerente (data do cadastro de Vendedores)'),
  ('RESUMO_ANIV_HORA', 'texto', 5, '08:00', 'E-mail de aniversário: hora do envio no dia (HH:MM)'),
  ('RESUMO_ANIV_MENSAGEM', 'texto', 1000, '', 'E-mail de aniversário: mensagem (vazio usa a padrão)'),
  ('RESUMO_METAS_ATIVO', 'booleano', NULL::int, 'false', 'E-mail de acompanhamento das metas: vendedor (a dele) e supervisão (a equipe)'),
  ('RESUMO_METAS_HORA', 'texto', 5, '08:00', 'E-mail de acompanhamento das metas: hora do envio (HH:MM)'),
  ('RESUMO_METAS_DIA_MEIO', 'numero', NULL::int, '15', 'E-mail de acompanhamento das metas: dia do envio do meio do mês (vai no dia útil seguinte se cair em fim de semana ou feriado)'),
  ('RESUMO_METAS_DIAS_FINAIS', 'numero', NULL::int, '5', 'E-mail de acompanhamento das metas: envio diário nos N últimos dias úteis do mês')
) AS p(parametro, tipo, tamanho, conteudo, descricao)
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
