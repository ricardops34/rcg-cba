# Plano: acompanhamento dos e-mails enviados

> **Status (07/12/2026): proposta, aguardando as decisões do usuário.** Nada
> implementado, salvo a tag no assunto e a prioridade (abaixo).

## Pedido (usuário, 07/12/2026)

- Gerente e supervisor acompanham envio e recebimento dos e-mails da equipe
  (resumo e metas).
- O vendedor acompanha envio e recebimento dos e-mails que manda a clientes.
- Se preciso, uma ferramenta de e-mails enviados e recebidos, respeitando a
  hierarquia do vendedor, com filtros para supervisor e gerente.

## Já feito

Assunto com `[RESUMO]` e `[METAS]`; alta prioridade só em `[METAS]`.

## O que existe hoje

- Resumo, metas e aniversário: `resumo_email_envios`, visto só pelo
  administrador (Administração > Resumo por e-mail).
- Cliente (DANFE/XML, boleto, cobrança): vira atividade no histórico do
  cliente só quando o envio dá certo. Falha aparece na tela e se perde.
- "Enviado" quer dizer que o servidor SMTP aceitou; devolução posterior
  (endereço inexistente, caixa cheia) cai na caixa do remetente e ninguém vê.
- Nada lê caixa de entrada.

## O que dá para saber

| Situação | Como | Confiança |
|---|---|---|
| Enviado / falhou | resposta do SMTP | alta |
| Devolvido | ler a caixa do remetente (IMAP) e casar pelo Message-ID | alta, quando o servidor do destino devolve |
| Entregue na caixa | não há confirmação universal; sem devolução = provável | média |
| Aberto | imagem invisível no e-mail | baixa: imagem bloqueada não conta; Apple Mail e antivírus abrem sozinhos |
| Leitura confirmada | pedido de recibo (MDN) | baixa: a pessoa pode recusar; celular e Gmail pessoal ignoram |
| Confirmação explícita | botão "Li" na plataforma | alta, exige entrar no sistema |
| Cliente respondeu | ler a caixa (IMAP) | alta, se a resposta vier para essa caixa |

## Proposta

### Fase 1 — envios e situação

- Tabela `emails_enviados` (com RLS): tipo, cliente ou usuário de destino,
  vendedor, autor, destinatário, assunto, Message-ID, situação, erro e datas.
  Sem guardar corpo nem anexos.
- Um registro por destinatário, gravado antes do envio, também na falha.
- Tela **Comercial > E-mails enviados**: vendedor vê os da carteira dele;
  supervisor e gerente, a equipe, com o filtro de vendedor padrão; filtros de
  período, tipo, situação e cliente. O recorte é no servidor.
- E-mails de senha e acesso ficam fora.

### Fase 2 — abertura

- Equipe: imagem de abertura no resumo e nas metas, mostrada como "Aberto
  (indicativo)". Não usar para cobrar ninguém: "não aberto" não prova nada.
- Cliente: só se o usuário decidir (LGPD: rastrear leitura de pessoa exige
  informar no aviso de privacidade). Precisa de endereço público da API.

### Fase 3 — devoluções e respostas

- Leitura IMAP da caixa do remetente da empresa: devolução muda a situação do
  envio e avisa o vendedor no sino; resposta do cliente entra no histórico.
- Só mensagens ligadas a um envio da plataforma; o resto da caixa não é gravado.
- Hoje a resposta pode ir direto ao e-mail do vendedor (`replyToUsuario`);
  essas não passam pela caixa da empresa.

## Decisões pendentes

1. Abertura em e-mail de cliente: medir ou não.
2. Respostas: só as ligadas a um envio (proposta) ou caixa de e-mail completa.
3. Que serviço de e-mail a empresa usa no envio (define o acesso da fase 3).
