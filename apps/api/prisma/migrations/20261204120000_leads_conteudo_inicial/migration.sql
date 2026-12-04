-- Cadências e etiquetas iniciais de leads para as empresas existentes
-- (pedido do usuário, 03/12/2026: conteúdo inicial para ajudar o uso).
-- Espelha src/modules/leads/conteudo-inicial-leads.ts (de onde este SQL foi
-- gerado); empresa nova recebe pela criação de empresa e pelo seed. Único por
-- empresa + nome: o que a empresa já tiver com o mesmo nome fica como está.

INSERT INTO "lead_cadencias" ("id", "empresaId", "nome", "descricao", "ativo", "passos", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", c.nome, c.descricao, true, c.passos::jsonb, now(), now()
FROM "empresas" e
CROSS JOIN (VALUES
  ('Prospecção (lead frio)', 'Empresa que ainda não conhece a gente, como as coletadas na Receita.', '[{"dia":0,"tipo":"retorno_whatsapp","descricao":"Apresentar a empresa e o catálogo"},{"dia":2,"tipo":"ligacao","descricao":"Confirmar o interesse e quem faz as compras"},{"dia":5,"tipo":"visita","descricao":"Visita com catálogo ou amostra"},{"dia":10,"tipo":"retorno_whatsapp","descricao":"Oferecer uma condição para o primeiro pedido"},{"dia":20,"tipo":"ligacao","descricao":"Última tentativa: se não houver interesse, descartar com o motivo"}]'),
  ('Lead quente (pediu contato)', 'Quem procurou a empresa, como os leads do WhatsApp.', '[{"dia":0,"tipo":"retorno_whatsapp","descricao":"Responder e entender o que precisa"},{"dia":1,"tipo":"ligacao","descricao":"Montar e enviar o orçamento"},{"dia":3,"tipo":"retorno_whatsapp","descricao":"Acompanhar o orçamento e tirar dúvidas"},{"dia":7,"tipo":"ligacao","descricao":"Fechar o pedido ou entender o motivo de não fechar"}]'),
  ('Reativação (lead parado)', 'Lead que esfriou: retomar com uma novidade antes de desistir.', '[{"dia":0,"tipo":"retorno_whatsapp","descricao":"Retomar o contato com uma novidade ou promoção"},{"dia":4,"tipo":"ligacao","descricao":"Perguntar se o momento mudou"},{"dia":10,"tipo":"retorno_whatsapp","descricao":"Última mensagem: deixar a porta aberta e descartar se não responder"}]')
) AS c(nome, descricao, passos)
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "nome") DO NOTHING;

INSERT INTO "lead_etiquetas" ("id", "empresaId", "nome", "cor", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", t.nome, t.cor, true, now(), now()
FROM "empresas" e
CROSS JOIN (VALUES
  ('Indicação', 'emerald'),
  ('Grande potencial', 'amber'),
  ('Compra de concorrente', 'red'),
  ('Pediu amostra', 'sky'),
  ('Rede / várias lojas', 'violet'),
  ('Retomar mais tarde', 'slate')
) AS t(nome, cor)
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "nome") DO NOTHING;

-- A marca de "já recebeu": a API, ao subir, só cria o conteúdo inicial nas
-- empresas sem ela (as criadas pelo seed), e quem excluiu não recebe de novo.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", 'LEAD_CONTEUDO_INICIAL', 'texto'::"TipoParametro", 30, to_char(now(), 'YYYY-MM-DD'),
       'Leads: data em que a empresa recebeu as cadências e etiquetas iniciais (não recebe de novo)', true, now(), now()
FROM "empresas" e
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
