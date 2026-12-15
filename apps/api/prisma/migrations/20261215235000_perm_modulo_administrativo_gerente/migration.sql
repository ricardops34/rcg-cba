-- O módulo Administrativo inteiro para administradores, Diretor, Gerente e
-- Administrativo (decisão do usuário, 2026-12-15). Espelha
-- MODULO_ADMINISTRATIVO_PERMISSOES em prisma/catalogo-sistema.ts; quem já tem a
-- permissão fica como está.
INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", v.acao::"Acao", true, now(), now()
FROM (VALUES
  ('clientes-alteracoes', 'visualizar'),
  ('central-notas', 'visualizar'), ('central-notas', 'cadastrar'), ('central-notas', 'editar'),
  ('notas-entrada', 'visualizar'),
  ('pedidos-compra', 'visualizar'),
  ('fornecedores', 'visualizar'),
  ('transportadoras', 'visualizar'), ('transportadoras', 'editar'),
  ('entregas', 'visualizar'),
  ('fretes', 'visualizar'),
  ('amarracoes-produto', 'visualizar'), ('amarracoes-produto', 'cadastrar'),
  ('amarracoes-produto', 'editar'), ('amarracoes-produto', 'excluir'),
  ('aniversariantes', 'visualizar'), ('aniversariantes', 'cadastrar'), ('aniversariantes', 'editar'),
  ('aniversariantes', 'excluir'), ('aniversariantes', 'importar'),
  ('tes', 'visualizar'),
  ('naturezas', 'visualizar'),
  ('centros-custo', 'visualizar')
) AS v(codigo, acao)
JOIN "rotinas" r ON r."codigo" = v.codigo
JOIN "perfis" p ON p."deletedAt" IS NULL
  AND p."nome" IN ('Administrador', 'Administrador da Plataforma', 'Administrador Empresa', 'Diretor', 'Gerente', 'Administrativo')
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
