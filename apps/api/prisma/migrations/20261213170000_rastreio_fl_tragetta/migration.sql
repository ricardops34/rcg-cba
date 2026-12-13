-- Acesso da empresa ao rastreio da FL / Tragetta, que não atende pelo SSW
-- (docs/planos/2026-12-13-rastreio-transportadora.md). Vazio = não consulta.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", p."parametro", p."tipo"::"TipoParametro", p."tamanho", NULL, p."descricao", true, now(), now()
FROM "empresas" e
CROSS JOIN (VALUES
  ('RASTREIO_FL_CNPJ', 'texto', 20,
   'Entregas: CNPJ de acesso ao rastreio da transportadora FL / Tragetta. Vazio = não consulta essa transportadora'),
  ('RASTREIO_FL_SENHA', 'senha', 200,
   'Entregas: senha de acesso ao rastreio da transportadora FL / Tragetta')
) AS p("parametro", "tipo", "tamanho", "descricao")
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
