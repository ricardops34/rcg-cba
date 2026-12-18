-- Caixa que recebe as faturas das transportadoras pelo SSW: a plataforma lê e
-- anexa a foto do canhoto às notas de saída
-- (docs/planos/2026-12-17-canhoto-email-fatura-ssw.md). Nasce desligada.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", p."parametro", p."tipo"::"TipoParametro", p."tamanho", p."conteudo", p."descricao", true, now(), now()
FROM "empresas" e
CROSS JOIN (VALUES
  ('FRETE_EMAIL_ATIVO', 'booleano', NULL::int, 'false',
   'Entregas: ler a caixa que recebe as faturas das transportadoras e anexar a foto do canhoto às notas'),
  ('FRETE_EMAIL_HOST', 'texto', 120, NULL,
   'Entregas: servidor de leitura (IMAP) da caixa das faturas das transportadoras'),
  ('FRETE_EMAIL_PORTA', 'numero', 5, '993',
   'Entregas: porta do servidor de leitura da caixa das faturas'),
  ('FRETE_EMAIL_USUARIO', 'texto', 120, NULL,
   'Entregas: usuário (e-mail) da caixa das faturas das transportadoras'),
  ('FRETE_EMAIL_SENHA', 'senha', 200, NULL,
   'Entregas: senha da caixa das faturas das transportadoras')
) AS p("parametro", "tipo", "tamanho", "conteudo", "descricao")
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
