-- Central de Notas, fase 6: NFS-e do portal nacional (ADN). Sem tabela nem
-- coluna nova: o documento usa "documentos_recebidos" (modelo 'NFSE', chave de
-- 50 posições) e o NSU, "sefaz_dfe_controles" (servico 'nfse').
-- O parâmetro nasce desligado, como os outros da coleta.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", 'SEFAZ_DFE_NFSE', 'booleano'::"TipoParametro", NULL::integer, 'false',
       'Central de Notas: busca no portal nacional as NFS-e de serviços tomados pela empresa (true/false). Usa o ambiente de SEFAZ_DFE_AMBIENTE, que precisa estar ligado, a data inicial e o certificado A1',
       true, now(), now()
FROM "empresas" e
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;

UPDATE "parametros_empresa"
   SET "descricao" = 'Central de Notas: envia a NFS-e ao ERP sozinha (true/false). Ainda sem efeito: a NFS-e já chega à Central, mas é lançada direto no ERP',
       "updatedAt" = now()
 WHERE "parametro" = 'ERP_ENVIO_AUTO_NFSE';
