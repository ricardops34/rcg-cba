# E-mail de fretes em atraso e com ocorrência (2026-12-15)

Pedido do usuário: um e-mail com os fretes em atraso e com ocorrência, mostrando
transportadora, cliente, notas transportadas, coleta, CT-e e NF-e, no Resumo por
e-mail, com a escolha de quem recebe.

## Como funciona

- Administração > Resumo por e-mail, aba **Fretes**: liga, hora e quem recebe
  (usuários ativos da empresa).
- Todo dia útil, no horário da empresa, enquanto houver pendência. A nota volta
  a cada dia até ser entregue. Dia sem pendência não gera e-mail.
- A conta é a da tela Entregas (`EntregasService.consultarEmpresa`), da empresa
  inteira, sem recorte de carteira. Notas emitidas nos últimos 90 dias.
- Por transportadora: cliente e cidade, coleta, CT-e (número, emissão, chave) e
  cada NF-e (número, emissão, valor, chave, dias de atraso, última ocorrência ou
  andamento). As outras notas do mesmo CT-e aparecem só pelo número.
- Até 80 notas no corpo; o resto é indicado.

## LGPD

O nome do cliente vai por pedido do usuário, exceção à regra geral, e **só de
empresa**. Pessoa física, MEI (a razão social é o nome da pessoa) e transportador
autônomo saem sem o nome; o cliente fica com o código do cadastro. Quem recebeu
a mercadoria não vai.

## Depende de

- Rastreio ligado (`RASTREIO_ENTREGA_ATIVO`): sem ele não há atraso nem ocorrência.
- Prazo no cadastro da transportadora, ou ao menos 5 entregas para o histórico.
- O serviço da FL não marca ocorrência: dela só sai o atraso.

## Implementado

- `resumo-email-fretes.service.ts`; chave `FR<dia>`; tipo `fretes` na prévia, no
  teste, no histórico e no registro de e-mails.
- Parâmetros `RESUMO_FRETES_ATIVO`, `_HORA` e `_USUARIOS` (migration
  `20261215240000_resumo_email_fretes`). Sem tabela nova.

## Falta

Conferência visual, publicar, ligar o rastreio e escolher quem recebe.
