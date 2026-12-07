# Plano: acompanhamento dos e-mails enviados

> **Status (07/12/2026): fases 1 e 3 implementadas** (migrations
> `20261207180000_emails_enviados` e `20261207220000_email_retorno_caixa`), com
> testes automáticos. Migrations aplicadas em dev e leitura testada de ponta a
> ponta num servidor IMAP de teste (lido, respondido, devolvido e sino). Falta
> conferir as telas e testar com a conta do cPanel. Certificado inválido é
> recusado: nesse caso, usar em "Servidor de leitura" o nome do servidor da
> hospedagem. A fase 2 (imagem de
> abertura) também está implementada.

## Pedido (usuário, 07/12/2026)

- Gerente e supervisor acompanham envio e recebimento dos e-mails da equipe
  (resumo e metas).
- O vendedor acompanha envio e recebimento dos e-mails que manda a clientes.
- Se preciso, uma ferramenta de e-mails enviados e recebidos, respeitando a
  hierarquia do vendedor, com filtros para supervisor e gerente.

## Já feito

- Assunto com `[RESUMO]` e `[METAS]`; alta prioridade só em `[METAS]`.
- Fase 1: módulo `emails-enviados` e a tela. Teste e aniversário ficam fora.
- Resposta do cliente (decisão do usuário, opção B): vai ao vendedor da
  carteira, a quem enviou e à caixa da empresa, nessa ordem. Endereço do tipo
  no-reply fica fora. Vale com "Roteamento de Respostas" ligado.
- Situação de cada e-mail no registro do envio em Meus Atendimentos
  (`atividadeId`). **O indicador de lido, quando existir, entra nesse mesmo
  registro** (pedido do usuário).

## O que existe hoje

- Resumo, metas e aniversário: `resumo_email_envios`, visto só pelo
  administrador (Administração > Resumo por e-mail).
- Cliente (DANFE/XML, boleto, cobrança): vira atividade no histórico do
  cliente só quando o envio dá certo. Falha aparece na tela e se perde.
- "Enviado" quer dizer que o servidor SMTP aceitou; devolução posterior
  (endereço inexistente, caixa cheia) cai na caixa do remetente e ninguém vê.
- Nada lia caixa de entrada até a fase 3.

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

### Posição de Cliente (pedido de 07/12)

Aba **E-mails** com os envios ao cliente e a situação de cada um
(`GET /emails-enviados/cliente/:id`, acesso ao cliente). Meus Atendimentos já
mostrava a leitura. "Recebido" = **Respondido**: o texto da resposta não é
guardado.

**O menu Comercial > E-mails Enviados foi removido** (decisão do usuário, 07/12;
migration `20261207230000_remover_menu_emails_enviados`). A tabela fica. Com ele
saiu a visão de supervisor e gerente dos e-mails da equipe: o envio de resumo e
metas continua em Administração > Resumo por e-mail. O aviso de devolução do
sino abre a aba do cliente.

### Fase 2 — abertura (implementada)

Decisão do usuário (07/12/2026): **só a imagem, guardando só data e hora**; sem
link de confirmação.

- Duas chaves em Administração > E-mail, cliente e equipe, desligadas. O recibo
  de leitura também passou a nascer desmarcado.
- Situação **Aberto**, com a primeira abertura. Lido e Respondido valem mais.
- Com a imagem, sai uma mensagem por endereço, para saber quem abriu.
- `GET /api/v1/emails-abertura/<empresa>/<envio>.gif`, sem login; responde
  sempre a mesma imagem. Endereço base: `WEB_URL` ou o primeiro `CORS_ORIGIN`.
- Nada de IP, aparelho ou local na plataforma.

Proposta original:


- Equipe: imagem de abertura no resumo e nas metas, mostrada como "Aberto
  (indicativo)". Não usar para cobrar ninguém: "não aberto" não prova nada.
- Cliente: só se o usuário decidir (LGPD: rastrear leitura de pessoa exige
  informar no aviso de privacidade). Precisa de endereço público da API.

### Fase 3 — lido, respondido e devolvido (implementada)

Cenário do usuário: hospedagem cPanel e uma conta só da plataforma.

- Liga em **Administração > E-mail > Retorno dos E-mails**; nasce desligada.
  Usa o usuário e a senha do envio. Servidor vazio = o de envio; porta 993
  (TLS direto), e qualquer outra exige STARTTLS. Botão "Testar leitura".
- Com a conta do ambiente, o servidor informado pela empresa é ignorado: senão
  a senha da plataforma iria para o servidor que a empresa digitasse.
- A cada 5 minutos, só a caixa de entrada e só leitura: nada é apagado nem
  marcado como lido. Ao subir a API, relê 15 dias. Só grava o que casa com o
  Message-ID de um envio da empresa, e nunca o texto da resposta.
- **Lido**: recibo de leitura. Pedido ao cliente e à equipe, os dois
  desmarcados; só valem com a leitura ativa. A pessoa pode recusar, e
  celular e Gmail costumam ignorar: sem recibo não quer dizer "não leu".
- **Respondido**: resposta de pessoa. Automática e colega do mesmo domínio não
  contam. A caixa entra no Reply-To, depois do vendedor e de quem enviou.
- **Devolvido**: com o motivo, e aviso no sino (`email_devolvido`) ao vendedor
  da carteira e a quem enviou, só nos e-mails a clientes. Aviso de atraso não
  conta. Leitura ou resposta posterior corrige a devolução.
- A devolução volta para o **remetente**: ele precisa ser a mesma conta da
  leitura. O teste avisa quando são diferentes.
- Devolução ou recibo que o servidor jogar no spam não é visto.

## Conferir no cPanel

- "Email Deliverability" (SPF e DKIM) sem pendência.
- Limite de envios por hora da hospedagem.

