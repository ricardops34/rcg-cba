-- CNPJ e senha do site do SSW (visão do pagador): a consulta com senha traz o
-- link do comprovante de entrega, que a plataforma baixa e anexa à nota
-- (docs/planos/2026-12-17-canhoto-email-fatura-ssw.md). Vazio = rastreio aberto.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", p."parametro", p."tipo"::"TipoParametro", p."tamanho", NULL, p."descricao", true, now(), now()
FROM "empresas" e
CROSS JOIN (VALUES
  ('RASTREIO_SSW_CNPJ', 'texto', 20,
   'Entregas: CNPJ de acesso ao rastreio com senha do SSW. Vazio = o CNPJ da empresa'),
  ('RASTREIO_SSW_SENHA', 'senha', 200,
   'Entregas: senha do rastreio do SSW (a do site ssw.inf.br). Com ela vem o comprovante de entrega. Vazio = só o rastreio aberto')
) AS p("parametro", "tipo", "tamanho", "descricao")
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
