-- Tipo do perfil: o código deixa de comparar o nome, que é livre.
CREATE TYPE "TipoPerfil" AS ENUM ('plataforma', 'administrador', 'diretor', 'gerente', 'supervisor', 'administrativo', 'vendedor', 'outro');
ALTER TABLE "perfis" ADD COLUMN "tipo" "TipoPerfil" NOT NULL DEFAULT 'outro';

-- A última vez que o nome decide. Gerente e Supervisor por "contém", como o
-- resumo por e-mail já fazia; os demais só pelo nome exato, para não mudar o
-- comportamento de um perfil criado pela empresa ("Diretor Comercial" fica em
-- Outro, e quem administra escolhe o tipo na tela).
UPDATE "perfis" SET "tipo" = (CASE
  WHEN "administraPlataforma" THEN 'plataforma'
  WHEN "sistemaBase" THEN 'administrador'
  WHEN lower("nome") LIKE '%gerente%' THEN 'gerente'
  WHEN lower("nome") LIKE '%supervisor%' THEN 'supervisor'
  WHEN lower(trim("nome")) = 'administrativo' THEN 'administrativo'
  WHEN lower(trim("nome")) = 'diretor' THEN 'diretor'
  WHEN lower(trim("nome")) = 'vendedor' THEN 'vendedor'
  ELSE 'outro'
END)::"TipoPerfil";
