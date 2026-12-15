-- E-mail dos fretes em atraso e com ocorrência
-- (docs/planos/2026-12-15-email-fretes-pendentes.md). Usa o histórico
-- `resumo_email_envios`, com a chave de período `FR2026-12-15`: só parâmetros
-- novos. Nasce DESLIGADO.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", p.parametro, p.tipo::"TipoParametro", p.tamanho, p.conteudo, p.descricao, true, now(), now()
FROM "empresas" e
CROSS JOIN (VALUES
  ('RESUMO_FRETES_ATIVO', 'booleano', NULL::int, 'false', 'E-mail de fretes: notas em atraso ou com ocorrência na transportadora'),
  ('RESUMO_FRETES_HORA', 'texto', 5, '08:00', 'E-mail de fretes: hora do envio (HH:MM)'),
  ('RESUMO_FRETES_USUARIOS', 'texto', NULL::int, '', 'E-mail de fretes: quem recebe (escolha em Administração > Resumo por e-mail)')
) AS p(parametro, tipo, tamanho, conteudo, descricao)
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
