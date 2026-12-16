# Transportadoras e Entregas (15/12/2026)

Pedido: relatórios e indicativos de coleta e entrega para os CT-e vinculados às
notas de saída.

## Decisões do usuário

- Sem carro próprio: entrega própria e retirada pelo cliente ficam de fora.
- Cadastro de Transportadoras novo, vindo da **SA4** (tabela nova autorizada).
- Ligado à **SA2** e à nota transportada.

## Como ficou

**Transportadoras** (Cadastros): espelho da SA4 por `/integracao/transportadoras`
(`U_BJMAPTRA` no BJPLA003; linhas novas no BJPLA002 e no BJPLA005). Só
`prazoEntregaDias` é da plataforma, e a integração não o toca.

- Com o fornecedor: pelo CNPJ, na leitura. A SA4 não guarda o código da SA2, e
  assim não há vínculo para ficar velho.
- Com a nota: pelo CNPJ da transportadora na nota; sem ele, pelo nome.
- Com o CT-e: pelas chaves de NF-e referenciadas nele.

**Entregas** (Comercial): notas do período (até um ano; padrão, 90 dias), na
carteira de cada um.

| Regra | Valor |
|---|---|
| Coleta | emissão do CT-e; sem ele, o primeiro andamento |
| Dias | corridos, da emissão à entrega (em aberto, até hoje) |
| Prazo | o do cadastro; sem ele, o dia em que chegaram 9 em cada 10 entregas dos últimos 180 dias (mínimo de 5) |
| Atrasada | passou do prazo **e** há andamento. Nota que o rastreio nunca respondeu não é dada como atrasada |
| Frete | valor do CT-e repartido pelo valor das notas; visível só a quem acessa a Central de Notas |

## Também neste pacote

- **E-mail mensal da Central** (`RESUMO_CENTRAL_MENSAL_ATIVO`, desligado): no
  primeiro dia útil, os documentos emitidos no mês anterior e "Não lançados",
  fora cancelados e ignorados. Mesma hora e pessoas do diário; sem anexos; mês
  todo lançado não gera e-mail. Chave `CM<ano-mês do envio>`.
- **Cadastrar fornecedor** consulta o CNPJ na Receita: o XML vence e a Receita
  completa nome fantasia, telefone, e-mail e CEP, e informa a situação. A
  inclusão na SA2 já era por `MSExecAuto` da `MATA020` (BJPLA004).

## Falta

- Copiar BJPLA002, BJPLA003 e BJPLA005 para o ambiente do ERP, compilar e
  enviar a carga de Transportadoras.
- Ligar o rastreio (`RASTREIO_ENTREGA_ATIVO`): sem ele só a coleta aparece, pelo
  CT-e.
- Conferência visual e publicar.

## Mudança em 16/12/2026

Entregas voltou a abrir na lista, com Atrasadas e Com ocorrência à vista, e ganhou a
coluna CT-e e o motivo da ocorrência (último andamento, sem quem recebeu). O painel é
**Administrativo > Dashboard de Fretes**.
