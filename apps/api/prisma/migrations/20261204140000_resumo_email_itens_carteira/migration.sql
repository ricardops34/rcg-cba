-- Resumo por e-mail: itens novos da carteira (pedido do usuário, 03/12/2026):
-- evolução de vendas, clientes com chance de compra, risco de perda e
-- comodato sem venda. O usuário pediu para incluí-los, então entram nas listas
-- já gravadas de vendedor e de equipe (quem não quiser desmarca na tela). Só
-- números agregados vão por e-mail (LGPD).
UPDATE "parametros_empresa"
   SET "conteudo" = "conteudo" || ',evolucao,oportunidades,risco,comodato',
       "descricao" = replace("descricao", 'itens (metas, cobertura, leads, orcamentos, atendimento, agenda)',
                              'itens (metas, evolucao, cobertura, oportunidades, risco, comodato, leads, orcamentos, atendimento, agenda)'),
       "updatedAt" = now()
 WHERE "parametro" IN ('RESUMO_VENDEDOR_ITENS', 'RESUMO_EQUIPE_ITENS')
   AND "conteudo" IS NOT NULL
   AND position('evolucao' IN "conteudo") = 0;
