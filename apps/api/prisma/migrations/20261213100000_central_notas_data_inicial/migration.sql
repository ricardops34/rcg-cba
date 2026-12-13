-- Central de Notas: data inicial da busca na SEFAZ (decisão do usuário,
-- 2026-12-12). Documento emitido antes dela não entra pela coleta e não
-- recebe Ciência da Operação — a SEFAZ já não entrega o XML completo dos
-- antigos. Vazio = sem limite (o que a SEFAZ ainda guardar).
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", 'SEFAZ_DFE_DATA_INICIAL', 'data'::"TipoParametro", 10, '',
       'Central de Notas: data de emissão a partir da qual a busca na SEFAZ traz NF-e e CT-e e manifesta Ciência da Operação. O que for emitido antes fica de fora. Vazio = sem limite',
       true, now(), now()
FROM "empresas" e
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
