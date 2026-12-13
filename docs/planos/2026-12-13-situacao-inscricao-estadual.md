# Situação da Inscrição Estadual dos clientes

Pedido do usuário em 2026-12-13: verificar na SEFAZ irregularidade de Inscrição
Estadual, numa rotina que analisa os clientes. **Situação: analisado, nada
implementado.**

## O serviço

`NfeConsultaCadastro` (`CadConsultaCadastro4`), da SEFAZ de **cada estado**,
com o mesmo certificado A1 que a Central de Notas já usa. Pergunta por UF + CNPJ
e devolve as inscrições do contribuinte no estado:

- `cSit`: 0 não habilitado, 1 habilitado;
- `indCredNFe`: credenciamento para emitir NF-e;
- `dBaixa`, razão social, regime, CNAE e endereço.

| UF | Produção |
|---|---|
| MS | `https://nfe.sefaz.ms.gov.br/ws/CadConsultaCadastro4` |
| MT | `https://nfe.sefaz.mt.gov.br/nfews/v2/services/CadConsultaCadastro4` |

Endereços a confirmar no portal nacional ao implementar. Nem toda UF oferece o
serviço. Há relato de erro no MT por formato do pedido.

## O que os dados mostram (backup da produção de 13/12/2026)

Clientes ativos com CNPJ: 1.335, sendo 910 no MS e 390 no MT (97%).

| UF | Com IE | Sem IE |
|---|---|---|
| MS | 527 | 383 |
| MT | 192 | 198 |

## Proposta

1. **Consulta** por CNPJ na UF do cliente, reaproveitando o certificado e o
   cliente SEFAZ da Central. Primeiro MS e MT.
2. **Resultado por cliente** (colunas em `clientes`, sem tabela nova): situação,
   data da consulta, o que a SEFAZ respondeu. Classificação:
   - **Regular**: a IE do cadastro está habilitada;
   - **Irregular**: a IE do cadastro está não habilitada ou baixada;
   - **Divergente**: a SEFAZ tem outra IE habilitada para o CNPJ;
   - **Falta no cadastro**: cliente sem IE que tem IE habilitada;
   - **Sem inscrição**: não é contribuinte no estado.
3. **Rotina em lote** espaçada (poucos por minuto), com nova consulta periódica,
   e consulta na hora ao abrir a ficha ou cadastrar o cliente.
4. **Telas:** aviso na Posição de Cliente e no orçamento; lista dos clientes com
   problema, para corrigir no cadastro (a correção segue o fluxo que vai ao ERP).
5. **Não bloquear venda** na primeira versão: só avisar.

## Pendências

- Avisar apenas, ou impedir a efetivação do orçamento de cliente irregular?
- De quanto em quanto tempo repetir (sugestão: 30 dias).
- Testar MS e MT em produção com o certificado da empresa, que só existe lá.
