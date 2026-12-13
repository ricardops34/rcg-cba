-- Central de Notas: envio automático ao ERP, um parâmetro por tipo de
-- documento (decisão do usuário, 2026-12-13). Nascem desligados: ligar depois
-- de validar a gravação no ERP com o envio pela tela.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", p."parametro", p."tipo"::"TipoParametro", p."tamanho", p."conteudo", p."descricao", true, now(), now()
FROM "empresas" e
CROSS JOIN (VALUES
  ('ERP_ENVIO_AUTO_NFE', 'booleano', NULL::integer, 'false',
   'Central de Notas: envia a NF-e ao ERP sozinha quando o XML completo chega (true/false). Entra a nota autorizada, não lançada, não ignorada e com o emitente cadastrado. A que o ERP recusar fica com o motivo, para reenviar pela tela'),
  ('ERP_ENVIO_AUTO_CTE', 'booleano', NULL::integer, 'false',
   'Central de Notas: envia o CT-e ao ERP sozinho quando o XML chega (true/false). Só o frete de venda; o de compra é lançado pelo conhecimento de frete, vinculado à nota de entrada'),
  ('ERP_ENVIO_AUTO_NFSE', 'booleano', NULL::integer, 'false',
   'Central de Notas: envia a NFS-e ao ERP sozinha (true/false). Ainda sem efeito: passa a valer quando a Central receber NFS-e'),
  ('ERP_ENVIO_AUTO_DESDE', 'data', 10, '',
   'Central de Notas: data de emissão a partir da qual o envio automático ao ERP vale. Vazio = documentos emitidos nos últimos 30 dias')
) AS p("parametro", "tipo", "tamanho", "conteudo", "descricao")
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
