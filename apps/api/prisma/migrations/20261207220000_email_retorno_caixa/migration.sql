-- Leitura da caixa de envio (docs/planos/2026-12-07-acompanhamento-emails.md):
-- situações lido, respondido e devolvido, com a data do retorno, e o aviso no
-- sino quando o e-mail ao cliente volta.
ALTER TABLE "emails_enviados" ADD COLUMN "statusEm" TIMESTAMP(3);
ALTER TYPE "NotificacaoTipo" ADD VALUE IF NOT EXISTS 'email_devolvido';
