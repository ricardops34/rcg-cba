# XML das notas de entrada, pré-nota e amarração produto × fornecedor

> **Planejado em 2026-12-10.** Nada implementado ainda. Este documento é
> atualizado a cada decisão.

## Contexto

Hoje a plataforma recebe do ERP a nota de entrada como **dados** (SF1 + SD1 →
`notas_entrada` + `notas_entrada_itens`), com a `chaveNfe`, mas **sem o arquivo
XML**. A decisão 4 de [`compras-notas-entrada.md`](compras-notas-entrada.md)
(08/09/2026) deixou o XML de fora porque nada o lia. Agora há um uso para ele:
registrar a nota a partir do XML.

## Decisões do usuário (2026-12-10)

1. **O XML chega pelos três caminhos:** do Protheus (pelo BJPLA003, como o da
   saída), direto da SEFAZ (Distribuição DF-e, com o certificado A1 da empresa)
   e por upload numa tela da plataforma.
2. **A nota é registrada como pré-nota no ERP.** A plataforma lê o XML, troca o
   código do produto do fornecedor pelo nosso (pela amarração) e manda o
   Protheus gerar a pré-nota (MATA140). O ERP continua dono da nota: a
   `NotaEntrada` da plataforma continua nascendo só da SF1/SD1 que o ERP manda
   depois.
3. **Amarração produto × fornecedor (SA5): o ERP manda e a tela edita.** A
   plataforma espelha a SA5. Quando um item do XML não tem amarração, a tela
   deixa ligar o código do fornecedor a um produto nosso, e essa ligação volta
   ao ERP.

Isso muda a decisão 4 de `compras-notas-entrada.md`, que passa a apontar para
este documento.

## Desenho

### O XML existe antes da nota

Um XML baixado da SEFAZ ou anexado na tela chega **antes** de a nota existir no
ERP. Por isso o XML não pode ser filho de `NotaEntrada`, como o da saída é de
`NotaSaida`. Ele vira um registro próprio, identificado pela **chave de acesso
(44 dígitos)**, e se liga à `NotaEntrada` quando a SF1 com a mesma `chaveNfe`
chegar.

Tabela `nfe_entrada` (nome provisório), uma linha por chave de acesso por
empresa:

- chave de acesso, CNPJ e nome do emitente, número, série, emissão, valor total
  — lidos do XML ao gravar, para a lista não precisar abrir o arquivo;
- o XML (`conteudo`) e o tamanho; ou nada além do resumo, enquanto a SEFAZ só
  tiver entregue o `resNFe`;
- `origem`: `erp`, `sefaz` ou `upload` (a primeira que trouxe; as outras não
  duplicam);
- `fornecedorId`, quando o CNPJ do emitente casa com um fornecedor;
- `notaEntradaId`, quando a SF1 com a mesma chave já chegou;
- situação (abaixo).

Os itens do XML (`cProd`, `xProd`, `cEAN`, NCM, CFOP, quantidade, unidade,
valor) ficam numa tabela de itens, cada um com o produto nosso resolvido pela
amarração ou vazio.

### Situação

`recebida` → `conferida` (todos os itens amarrados, alguém aprovou) →
`enviada ao ERP` (está na fila de pendentes) → `pré-nota gerada` (o ERP
devolveu a chave) → `escriturada` (a SF1 chegou pela integração). Mais
`erro` (o ERP recusou, com a mensagem) e `ignorada` (nota que não vai entrar,
ex.: duplicada ou recusada).

### Amarração (SA5)

Tabela `produtos_fornecedor`: fornecedor + produto + código do produto no
fornecedor (`A5_CODPRF`). Entra por `/integracao/produtos-fornecedor`, como
qualquer cadastro, com um mapeador novo no BJPLA003.

Ligação feita na tela: grava a amarração marcada como pendente de envio ao ERP.
O ERP busca as pendentes e grava na SA5, no mesmo molde de
`/integracao/orcamentos/pendentes` (GET lista, PATCH confirma, PATCH `/erro`
recusa). Quando a SA5 volta pela varredura, a linha deixa de ser pendente.

### Pré-nota no ERP

Mesmo molde do orçamento: `GET /integracao/nfe-entrada/pendentes` lista as
conferidas, com cabeçalho, itens já com o nosso código e o XML. O Protheus gera
a pré-nota (MATA140 por MSExecAuto) e responde com `PATCH .../pendentes/{id}`
(chave da SF1) ou `.../erro`. A entrada passa pela SZY/SZZ como as outras.

### SEFAZ (Distribuição DF-e)

A plataforma guarda o certificado A1 da empresa cifrado (mesma
`PARAMETROS_CRYPTO_KEY` do SMTP/SMS) e consulta a SEFAZ periodicamente pelo
último NSU. A SEFAZ entrega primeiro só o **resumo** (`resNFe`); o XML completo
só vem depois que a empresa **manifesta** a nota (Ciência da Operação). A SEFAZ
bloqueia por 1 hora quem consulta de novo sem documento novo (cStat 137): o
intervalo da consulta tem que respeitar isso.

## Fases

1. **Amarração SA5 — espelho.** Tabela, rota de integração, mapeador no
   BJPLA003, tela de consulta.
2. **XML vindo do ERP e upload na tela.** Tabela `nfe_entrada` + itens,
   leitura do XML, ligação com fornecedor e com a `NotaEntrada`, lista e
   detalhe.
3. **Conferência.** Item sem amarração → ligar na tela → amarração pendente →
   ERP grava na SA5.
4. **Pré-nota no ERP.** Fila de pendentes + MATA140 no Protheus.
5. **SEFAZ.** Certificado, consulta por NSU, manifestação, baixa do XML.

## Perguntas abertas

- **Onde o Protheus guarda o XML de entrada hoje?** TOTVS Colaboração
  (`CKO`), importador de XML (`SDS`/`SDT`) ou outro. Sem isso não dá para
  escrever o mapeador da fase 2.
- **A pré-nota ainda vale se o ERP já tiver a nota?** Se o pessoal do
  recebimento já digitou a nota no Protheus, o XML que chega depois só se liga
  a ela, sem gerar pré-nota.
- **Manifestação na SEFAZ:** a plataforma manifesta Ciência da Operação sozinha
  em toda nota nova (para conseguir o XML completo), ou alguém aprova antes?
  Confirmação, Desconhecimento e Operação não realizada ficam no ERP/fiscal?
- **Quem vê e quem confere:** as telas de Notas de Entrada são só de
  Administrador e Diretor (custo de compra). A conferência do XML e a
  amarração seguem o mesmo acesso, ou há um perfil de Compras/Recebimento?
- **Unidade e fator de conversão:** o fornecedor vende em caixa e o estoque é
  em unidade. A SA5 desta base tem unidade/fator na amarração, ou isso fica
  no produto (`B1_SEGUM`/`B1_CONV`)?
