-- SEC-14 (auditoria de 27/10/2026, corrigido em 02/12/2026): o token do link
-- público do orçamento deixa de ficar em claro. "token" passa a guardar o
-- SHA-256 do token (é por ele que a rota pública procura) e "tokenCifrado" o
-- token cifrado com PARAMETROS_CRYPTO_KEY, para o vendedor recopiar o link.
--
-- Os links já existentes seguem válidos: a API os encontra pelo valor antigo
-- e converte no primeiro acesso, e uma passagem na subida converte o resto
-- (a cifra precisa da chave, que o banco não tem — por isso não é feito aqui).
ALTER TABLE "orcamento_links" ADD COLUMN "tokenCifrado" TEXT;
