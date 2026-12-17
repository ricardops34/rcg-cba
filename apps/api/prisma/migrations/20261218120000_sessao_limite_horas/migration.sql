-- Limite da sessão, em horas desde o login, por tipo de aparelho (usuário,
-- 17/12/2026). 0 = sem limite. O celular nasce sem limite: os avisos do
-- aparelho param quando a sessão encerra.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", p.parametro, 'numero'::"TipoParametro", 4, p.conteudo, p.descricao, true, now(), now()
FROM "empresas" e
CROSS JOIN (VALUES
  ('SESSAO_HORAS_COMPUTADOR', '12', 'Horas, desde o login, até o sistema desconectar no computador (0 não desconecta)'),
  ('SESSAO_HORAS_CELULAR', '0', 'Horas, desde o login, até o sistema desconectar no celular (0 não desconecta)')
) AS p(parametro, conteudo, descricao)
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
