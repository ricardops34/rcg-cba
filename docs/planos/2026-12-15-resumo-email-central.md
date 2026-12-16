# Resumo por e-mail da Central de Notas (2026-12-15)

Pedido do usuário: um resumo das NF-e e dos CT-e (com a integração habilitada)
**enviados ao ERP no dia anterior**, com número, série, valor e chave, os DANFEs
e XML anexados, e um lugar para informar quem recebe.

## Mudança de 16/12/2026: um e-mail por tipo, do que foi recebido

Pedido do usuário; **substitui** o critério e o desenho descritos abaixo:

- Um e-mail por tipo de documento (NF-e, CT-e, NFS-e), cada um com os **seus
  destinatários**. Chave do período `CXnfe<dia>`, `CXcte<dia>`, `CXnfse<dia>`.
- Entra o que foi **recebido** (o XML completo chegou à Central) desde o último
  dia útil, e não mais só o enviado ao ERP. O cartão "Já no ERP" mostra quantos
  estão lá. Com isso o CT-e de frete de compra também aparece.
- Só em dia útil; o primeiro depois do fim de semana ou de feriado cobre do
  último dia útil em diante.
- Emitido há mais de 90 dias fica de fora: é carga de histórico, não novidade.
- Parâmetros `RESUMO_CENTRAL_USUARIOS_NFE`, `_CTE` e `_NFSE` (migration
  `20261217120000_central_email_por_tipo`): NF-e e CT-e herdam quem já recebia;
  NFS-e começa sem ninguém. `RESUMO_CENTRAL_USUARIOS` ficou só para o mensal.

## Como funcionava até 16/12/2026

- Fica em Administração > Resumo por e-mail, cartão **Central de Notas**: liga e
  desliga à parte, hora do envio e os usuários que recebem (usuários ativos da
  empresa; quem sai da empresa deixa de receber).
- Entra o documento que o ERP **confirmou** (`envioErp = 'gravado'`) no dia
  anterior, por envio automático ou pela tela. Na segunda, de sexta a domingo.
- Só em dia útil e no horário da empresa, como os outros. Dia sem documento não
  gera e-mail.
- Corpo: total de NF-e e CT-e e a lista com número, série, valor e chave. Sem
  links, e sem o nome do emitente (LGPD: emitente pode ser pessoa física); os
  anexos trazem a nota completa, por pedido do usuário.
- Anexos: **um PDF** com todos os DANFEs/DACTEs e **um zip** com os XML. Limite de
  15 MB e de 200 documentos no PDF; o que não couber fica de fora com aviso.

## Implementado

- API: `resumo-email-central.service.ts`; chave do período `CX<dia>`; tipo
  `central` na prévia, no teste, no histórico e no registro de e-mails.
- Parâmetros `RESUMO_CENTRAL_ATIVO`, `_HORA` e `_USUARIOS` (migration
  `20261215180000_resumo_email_central`, desligado). Sem tabela nova.
- `zipDosXml` saiu do controller da Central para `central-notas/zip-xml.ts` e
  passou a gravar cada XML na codificação que ele declara.

## Limite conhecido

CT-e de **frete de compra** não vai ao ERP pela Central (decisão de 10/12/2026),
então não aparece aqui; entra só o de frete de venda.

## Falta

- Conferência visual, teste com documentos reais e publicar; depois ligar e
  escolher quem recebe em cada empresa.
