-- Resumo por e-mail da Central de Notas
-- (docs/planos/2026-12-15-resumo-email-central.md): os documentos enviados ao
-- ERP no dia anterior. Usa o histórico `resumo_email_envios`, com a chave de
-- período `CX2026-12-15`: só parâmetros novos. Nasce DESLIGADO.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", p.parametro, p.tipo::"TipoParametro", p.tamanho, p.conteudo, p.descricao, true, now(), now()
FROM "empresas" e
CROSS JOIN (VALUES
  ('RESUMO_CENTRAL_ATIVO', 'booleano', NULL::int, 'false', 'E-mail da Central de Notas: NF-e e CT-e enviados ao ERP no dia anterior, com DANFE/DACTE e XML'),
  ('RESUMO_CENTRAL_HORA', 'texto', 5, '08:00', 'E-mail da Central de Notas: hora do envio (HH:MM)'),
  ('RESUMO_CENTRAL_USUARIOS', 'texto', NULL::int, '', 'E-mail da Central de Notas: quem recebe (escolha em Administração > Resumo por e-mail)')
) AS p(parametro, tipo, tamanho, conteudo, descricao)
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
