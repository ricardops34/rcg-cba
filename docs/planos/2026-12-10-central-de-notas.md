# Central de Notas — documentos fiscais recebidos, pré-nota e classificação

> **Planejado em 2026-12-10.** Perguntas respondidas em 2026-12-10; nada implementado ainda. Este documento é
> atualizado a cada decisão. Nasceu como "XML das notas de entrada" e virou a
> Central de Notas no mesmo dia.

## O que é

> **A ideia principal:** achar o documento que existe na SEFAZ e não existe no
> ERP. Toda decisão de tela parte daí.

Uma central na plataforma para **todo documento fiscal eletrônico emitido
contra a empresa**: NF-e, CT-e, NFS-e e os demais. Ela:

1. **recebe o XML** — da SEFAZ, do Protheus ou por upload;
2. **lança a pré-nota** — confere o documento, liga os produtos do fornecedor
   aos nossos e escolhe o que a pré-nota precisa;
3. **envia ao Protheus**, que gera a pré-nota;
4. **recebe do Protheus os dados da classificação** — TES, CFOP, natureza,
   impostos, situação — quando a nota é classificada lá;
5. **acompanha cada documento até o fim** — emitido e não lançado, lançado,
   lançado com divergência, cancelado — para nenhum ficar sem lançar. Era o
   "mapa das notas não lançadas"; tudo que existe contra o
   CNPJ e ainda não virou documento de entrada.

O ERP continua dono da nota fiscal: a `NotaEntrada` da plataforma continua
nascendo só da SF1/SD1 que o ERP manda.

## Contexto

Hoje a plataforma recebe do ERP a nota de entrada como **dados** (SF1 + SD1 →
`notas_entrada` + `notas_entrada_itens`), com a `chaveNfe`, mas **sem o
arquivo XML**. A decisão 4 de [`compras-notas-entrada.md`](compras-notas-entrada.md)
(08/09/2026) deixou o XML de fora porque nada o lia. A Central revoga essa
decisão.

Já existem na plataforma, vindos do ERP: **Fornecedor** (SA2), **Produto**
(SB1, com `ncm` e `unidade`), **Condição de pagamento** (SE4), **Armazém**
(NNR), **Cliente** (SA1).

## Decisões do usuário (2026-12-10)

1. **O XML chega pelos três caminhos:** SEFAZ (com o certificado A1 da
   empresa), Protheus (pelo BJPLA003) e upload na tela.
2. **A pré-nota é gerada no ERP** (MATA140), a partir do que foi lançado na
   plataforma.
3. **Amarração: o ERP manda e a tela edita.** Espelho da **SA5** (produto ×
   fornecedor, na compra) e da **SA7** (produto × cliente, na devolução).
   Ligação feita na tela volta ao ERP.
4. **As rotinas `COMMI010`/`COMXI010`/`COMXCTE`/`ImpConhFrete` são modelo**,
   não a solução: referência de onde guardar o XML, quais campos gravar e como
   montar a pré-nota. A integração BJ ganha rotina própria, API e telas.
5. **Documentos:** NF-e, CT-e, NFS-e e demais documentos eletrônicos.
6. **Cadastros necessários:** TES, fornecedor, produto, produto × fornecedor e
   as tabelas acessórias.

## O modelo do Protheus (lido em 2026-12-10)

Em [`docs/integracao/modelo`](../integracao/modelo) (cópia de
`protheusrcg\Compras\Importacao`):

| Fonte | O que faz |
|---|---|
| `COMMI010.PRW` | Tela do importador. Importa XML manual ou em lote (`U_ReadXML`), grava cabeçalho na **SDS** e itens na **SDT**, consulta a SEFAZ pelo TSS (`U_COMXCHV`) e **gera a pré-nota** (`SDTGRAVA` → `MATA140`) |
| `COMXI010.PRW` | `U_BUSCSB1` acha nosso produto pela SA5 (`A5_CODPRF`) ou SA7 (`A7_CODCLI`); `U_SDTSA5` grava a amarração pelo `MATA060`; `U_SDSINCSA2` cadastra fornecedor; `U_SDSINCSB1` cadastra produto; parâmetros `MV_CMXML*` |
| `COMXCTE.prw` / `ImpConhFrete.prw` | CT-e: mesma SDS com `DS_XMOD = 2`; o `ImpConhFrete` gera pelo `MATA140`/`MATA103` |

O que aproveitar:

- **Arquivo — em disco, no servidor do Protheus, não no banco** (conferido no
  fonte em 2026-12-10). `DS_ARQUIVO` guarda **só o nome**: `<chave>.xml` (o
  nome original só quando o XML não tem chave). A pasta é montada pela rotina,
  não fica gravada na SDS:

  | Documento | Pasta depois de importado |
  |---|---|
  | NF-e | `<StartPath>\NFE\<CNPJ>\ENTRADA\LIDO\<ano>\<mês>\` |
  | CT-e | `<StartPath>\CTE\<CNPJ>\ENTRADA\LIDO\<ano>\<mês>\` |
  | Recusado | `...\ENTRADA\ERRO\` |

  - `<StartPath>` vem do `appserver.ini` do ambiente
    (`GetPvProfString(GetEnvServer(), "StartPath", ...)`), relativo ao
    RootPath — o `MemoRead` do mapeador lê pelo mesmo caminho.
  - `<CNPJ>` é o `M0_CGC` da filial logada na importação.
  - `<ano>`/`<mês>` são da **emissão** (`DS_EMISSA`), e o mês vai **sem zero à
    esquerda** (`Str(Month())` → `1`..`12`).
  - O mapeador monta o caminho com esses quatro dados + `DS_ARQUIVO`. Se o
    arquivo não estiver lá (a troca de nome do modelo é frágil: apaga o
    destino e renomeia antes de copiar), procura em `ENTRADA\` e
    `ENTRADA\ERRO\` pelo mesmo nome e, se não achar, manda a chave **sem XML**
    com o motivo — a Central mostra "XML não encontrado no ERP" em vez de
    silenciar.
- **Situações do modelo (`DS_STATUS`):** apto a gerar pré-nota, pré-nota
  gerada (`P`), ocorrência (`E` + `DS_DOCLOG`), devolução (`D`),
  beneficiamento (`B`), bonificação (`O`), complemento de preço (`C`),
  cancelada (`X`) e não autorizada (`Z`) na SEFAZ. O tipo da nota sai do CFOP
  (`MV_CMXML16..19`).
- **Item sem amarração** fica sem produto e trava a pré-nota.
- **Devolução** amarra pela SA7, e o participante é cliente.

## Desenho

### Documento recebido

Um documento chega **antes** de existir no ERP, então não é filho de
`NotaEntrada`. Tabela própria, **uma linha por chave de acesso por empresa**,
para todos os modelos:

- `modelo`: NF-e (55), CT-e (57), CT-e OS (67), NFS-e e os demais que
  entrarem;
- chave, emitente (CNPJ, nome, ligação com `Fornecedor` ou `Cliente`),
  tomador/destinatário, número, série, emissão, valor total — lidos do XML ao
  gravar;
- o XML e o tamanho — ou só o resumo, enquanto a SEFAZ não entregar o completo;
- `origem`: `sefaz`, `erp` ou `upload` (a primeira; as outras não duplicam);
- situação na SEFAZ (autorizada, cancelada, denegada) e situação na Central
  (abaixo);
- `notaEntradaId`, quando a SF1 com a mesma chave chega.

Itens do XML numa tabela de itens: código e descrição do fornecedor, EAN, NCM,
CFOP, unidade, quantidade, valores e impostos — e, lançados na Central, o nosso
produto, a quantidade convertida, a TES e o pedido de compra.

### Situação na Central

`recebido` → `em lançamento` → `lançado` (pronto para enviar) → `enviado` →
`pré-nota gerada` → `classificado` (a SF1 voltou classificada) — mais `erro`
(o ERP recusou, com a mensagem), `cancelado na SEFAZ` e `ignorado` (com
motivo).

### Acompanhamento completo (decisão do usuário, 2026-12-10)

Objetivo: **nenhum documento emitido contra a empresa fica sem lançar.** A
Central cruza o que a SEFAZ diz que existe com o que o ERP tem (SF1/SD1, pela
chave) e mostra cada documento em um destes grupos:

| Grupo | Regra | Por que importa |
|---|---|---|
| **Emitido e não lançado** | Existe na SEFAZ (autorizado) e não tem SF1 com a chave, ou tem só a **pré-nota** (usuário, 15/12/2026; CT-e e NFS-e não têm pré-nota) | É o que se perde: crédito de imposto, conta a pagar sem nota, estoque errado |
| **Lançado** | Tem SF1 com a chave e bate com o XML | Fechado |
| **Lançado com divergência** | Tem SF1, mas difere do XML (regras abaixo) | Digitado errado ou nota trocada |
| **Cancelado** | A SEFAZ informa cancelamento (ou denegação) | Separado em dois: **cancelado e não lançado** (só arquivar) e **cancelado e lançado no ERP** (alerta: o ERP tem nota que não vale mais — estornar) |
| **Lançado sem documento** | Tem SF1 com chave que a SEFAZ/Central não conhece | Chave digitada errada, ou documento que a coleta não trouxe |

Mais as situações do lançamento pela Central (em lançamento, enviado, pré-nota
gerada, classificado, erro) e **ignorado com motivo** — documento que de fato
não entra (ex.: remessa que não é da empresa), para não ficar eternamente na
lista de não lançados.

**Divergência** — o que se compara entre XML e SF1/SD1 (proposta, a
confirmar): emitente (CNPJ), número/série, emissão, valor total, valor dos
impostos destacados (ICMS, ICMS-ST, IPI) e, item a item, quantidade e valor
(já convertidos pela amarração). Tolerância de centavos por arredondamento.

**Na tela:** contadores por grupo no topo (com valor somado), filtros por
emitente, período, modelo e idade, e **idade em dias desde a emissão** em
destaque — quanto mais velho e não lançado, mais grave. Aviso (sino/resumo)
quando um documento passa de N dias sem lançar, e imediatamente para
**cancelado e lançado**.

A fonte que torna o acompanhamento completo é a **SEFAZ**: upload e ERP só
mostram o que alguém já trouxe. A SEFAZ também é quem avisa o cancelamento
(evento de cancelamento na Distribuição DF-e), inclusive de nota já lançada.

### Classificação vinda do ERP

A `NotaEntrada` (SF1/SD1) passa a trazer o que a classificação grava: TES
(`D1_TES`), CFOP, natureza, situação (`F1_STATUS`: pré-nota × classificada),
impostos por item. A Central casa pela chave e mostra a nota como
`classificado`.

### Cadastros

| Cadastro | ERP | Situação na plataforma |
|---|---|---|
| Fornecedor | SA2 | **existe** |
| Produto | SB1 | **existe** (falta conferir 2ª unidade e fator) |
| Condição de pagamento | SE4 | **existe** |
| Armazém | NNR | **existe** |
| Cliente | SA1 | **existe** |
| TES | SF4 | novo |
| Produto × fornecedor / × cliente | SA5 / SA7 | novo, editável (volta ao ERP) |
| Natureza financeira | SED | novo |
| Centro de custo | CTT | novo — opcional na pré-nota |
| Transportadora | SA4 | novo — para o CT-e |
| Pedido de compra | SC7 | novo — opcional, liga o item ao pedido |
| Unidade de medida | SAH | a confirmar |

### Pré-nota e nota (decisão do usuário, 2026-12-10)

O lançamento na Central grava como **pré-nota** e pode **virar nota**
(classificada, com TES). A integração cobre **os dois casos**:

- **Pré-nota:** `MATA140` — sem TES; a classificação acontece no ERP, e a
  Central recebe o resultado pela SF1/SD1.
- **Nota:** `MATA103` — com TES por item (e o que a classificação exige:
  natureza, condição). Pode partir de uma pré-nota já gerada (classificar) ou
  ir direto.

Mesmo molde do orçamento: `GET /integracao/.../pendentes` lista o que foi
lançado, com cabeçalho, itens já com nosso código, a operação (pré-nota ou
nota) e o XML; rotina BJ nova executa e responde com `PATCH
.../pendentes/{id}` (chave da SF1) ou `.../erro`. Passa pela SZY/SZZ como as
outras entradas. A amarração ligada na tela vai pelo mesmo caminho (`MATA061`
para SA5; SA7 por `RecLock`).

### Unidade (decisão do usuário, 2026-12-10: como está na SA5)

No modelo, `A5_UMNFE` diz **em qual unidade do nosso produto o fornecedor
fatura**: `1` = 1ª unidade (`B1_UM`), `2` = 2ª unidade (`B1_SEGUM`). O fator
vem do produto: `B1_CONV` com `B1_TIPCONV` (`M` multiplica, `D` divide), e o
modelo grava a quantidade na 2ª unidade em `D1_QTSEGUM`. Logo o espelho
precisa de `A5_UMNFE` na amarração e de `B1_SEGUM`, `B1_CONV`, `B1_TIPCONV` no
produto (hoje só há `unidade`).

### CT-e (decisão do usuário, 2026-12-10)

Dois casos, pelo papel da empresa no frete:

- **CT-e de compra** (frete das mercadorias que a empresa comprou): lançado
  **vinculado ao documento de entrada** que transportou — conhecimento de frete
  sobre a nota de entrada.
- **CT-e de venda** (frete da entrega ao cliente): vira **documento de entrada
  próprio**, como pré-nota que pode virar nota — o mesmo fluxo da NF-e.

A Central distingue os dois pelas chaves das NF-e citadas no CT-e
(`infDoc/infNFe`): nota emitida **para** a empresa = compra; nota emitida
**pela** empresa = venda. A rotina do ERP para o conhecimento vinculado
(`MATA116` ou a que a base usa) — a confirmar ao escrever o AdvPL.

### XML vindo do Protheus

A rotina de importação em uso (modelo COMMI010) grava o cabeçalho na SDS e o
arquivo no servidor (ver *O modelo do Protheus*). O mapeador novo no BJPLA003
lê a SDS pela `S_T_A_M_P_` e o arquivo pelo `DS_ARQUIVO`, e manda XML + chave
para a Central, como o `U_BJMAPXML` faz com o da saída.

### Certificado A1 (decisão do usuário, 2026-12-10)

O certificado A1 fica **no cadastro da empresa local** (Admin > Empresas), e é
ele que a plataforma usa para falar com a SEFAZ em nome daquela empresa (CNPJ).

- Upload do `.pfx` + senha. A plataforma abre o arquivo na hora, confere se a
  senha abre, se o CNPJ do certificado é o da empresa e se está na validade —
  certificado que não passa não é gravado.
- Arquivo e senha guardados **cifrados** (`PARAMETROS_CRYPTO_KEY`, como a senha
  do SMTP) no banco, não no MinIO: é segredo, não mídia.
- A tela mostra titular, CNPJ, emissor e validade; **nunca devolve o arquivo
  nem a senha**. Trocar = enviar outro; remover = apagar.
- Aviso antes de vencer (sino para o administrador da empresa), porque
  certificado vencido para a coleta da SEFAZ sem erro visível.
- Quem mexe: só o administrador da empresa. O A1 assina em nome da empresa —
  vazar o arquivo com a senha é entregar a identidade fiscal dela.
- **Um certificado, o da matriz, serve às filiais** (decisão do usuário,
  2026-12-10). A SEFAZ aceita consultar pelo CNPJ da filial com o certificado
  de mesma raiz (8 primeiros dígitos); a conferência do upload compara a
  **raiz** do CNPJ, e a coleta roda uma vez por CNPJ (filial) com o mesmo
  certificado.

### SEFAZ

- **NF-e e CT-e:** Distribuição DF-e por NSU, com o A1 do cadastro da
  empresa. A NF-e vem primeiro como resumo; o XML completo só
  depois da manifestação (Ciência da Operação). Consultar de novo sem documento
  novo bloqueia por 1 hora (cStat 137).
- **NFS-e: portal nacional** (decisão do usuário, 2026-12-10). Coleta pela
  API de distribuição do Ambiente de Dados Nacional (ADN), por NSU, com o
  mesmo certificado. Prefeitura fora do padrão nacional fica de fora.

## Acesso (decisão do usuário, 2026-12-10)

A Central é dos perfis **Administrador**, **Diretor** e **Administrativo** — este
último é novo. Perfil = rotinas (ver a separação perfil × conteúdo): o
Administrativo recebe as rotinas da Central e dos cadastros que ela usa (TES,
amarrações, natureza…), sem as de venda.

O XML mostra o **custo de compra**, que a regra de `docs/regras-de-negocio.md`
guarda da equipe de venda. O Administrativo não é equipe de venda, então a
regra continua de pé; o que ele ganha é acesso ao custo pela Central. Se ele
também deve ver a tela de Notas de Entrada (SF1/SD1) é consequência natural —
a confirmar ao implementar.

O perfil nasce por migration, com as permissões nela, e entra no seed de
perfis — permissão que só vive em migration some no próximo seed.

## Andamento

- **Fase 1a — commitada em 2026-12-10, falta aplicar e testar.** 2ª unidade
  no produto (`segundaUnidade`, `fatorConversao`, `tipoConversao` ←
  `B1_SEGUM`, `B1_CONV`, `B1_TIPCONV`); espelhos de **TES** (SF4),
  **naturezas** (SED) e **centros de custo** (CTT): tabelas com RLS,
  `/integracao/tes|naturezas|centros-custo` (GET, POST, PUT em lote, DELETE —
  sem PATCH), carga por arquivo, telas de consulta em Cadastros, permissão
  `visualizar` para Administrador, Diretor e Administrativo. Mapeadores
  `U_BJMAPTES`, `U_BJMAPNAT`, `U_BJMAPCCU` no BJPLA003 e no catálogo
  (BJPLA002, grupo Cadastros no BJPLA005). Migration
  `20261210120000_central_notas_cadastros_fiscais` não aplicada em dev (os
  containers estavam parados).
- **O perfil Administrativo já existia** (migration
  `20260909120000_perfis_admin_plataforma`): não foi criado de novo; recebe as
  rotinas novas.
- **Fase 1b — amarrações SA5/SA7 — commitada em 2026-12-10, falta aplicar e
  testar.** Tabela única `amarracoes_produto` (`tipo` fornecedor/cliente) com
  RLS; `/integracao/produtos-fornecedor` e `/integracao/produtos-cliente`
  (GET, POST, PUT em lote, DELETE, carga por arquivo) e a **fila de volta**
  `.../pendentes` (GET; PATCH `{id}` com `alteradoEm` + `chave`; PATCH
  `{id}/erro`). Tela Cadastros > Amarração de Produtos: incluir e alterar
  (código, descrição e unidade da NF-e no parceiro; parceiro e produto fixos
  depois de criada), excluir só a que nunca foi ao ERP; situação No ERP /
  Aguardando ERP / Recusada pelo ERP. Rotina `amarracoes-produto` com
  visualizar/cadastrar/editar/excluir para Administrador, Diretor e
  Administrativo. Regras: um código do parceiro aponta para um produto só, e
  um parceiro tem uma amarração por produto; a varredura que chega com
  amarração pendente só grava a chave (não desfaz o usuário) e adota a criada
  na tela com o mesmo parceiro + produto. ERP: `U_BJMAPSA5`/`U_BJMAPSA7`
  (BJPLA003, catálogo BJPLA002, grupo Cadastros BJPLA005); volta no
  `U_BJRETORNO` (BJPLA004, `BJLeAmarr`/`BJAplAmar`): SA5 pelo `MATA061` (MVC,
  como o `U_SDTSA5` do COMXI010), SA7 por `RecLock`. Migration
  `20261210130000_central_notas_amarracoes`.
  **Chave da SA5 confirmada em 2026-12-10:** X2_UNICO =
  `A5_FILIAL+A5_FORNECE+A5_LOJA+A5_PRODUTO+A5_FABR+A5_FALOJA+A5_REFGRD+A5_CODPRF`
  — o código do fornecedor está na chave. Ajustado: vários códigos por
  produto no mesmo fornecedor (a regra "uma por produto" ficou só na SA7);
  código fixo na tela depois de ir ao ERP; linha excluída na SA5 vem como POST
  `ativo=false` (a chave passa dos 60 da `ZZ_CHVORI`); a tela lista só as
  ativas. SA5, SA7 e SC7 têm `S_T_A_M_P_`.
  **SA7 por `RecLock` — decisão do usuário em 2026-12-10.**
- **Fase 1c — pedido de compra (SC7) — commitada em 2026-12-10, falta aplicar
  e testar.** `pedidos_compra` + `pedidos_compra_itens` com RLS;
  `/integracao/pedidos-compra` (GET, POST, PUT em lote, DELETE; itens casados
  pela chave), carga por arquivo. A plataforma calcula saldo por item e a
  situação do pedido (aberto/parcial/atendido). Tela Cadastros > Pedidos de
  Compra (filtros situação e fornecedor; cortina com os itens), rotina
  `pedidos-compra` com visualizar para Administrador, Diretor e
  Administrativo. ERP: `U_BJMAPSC7` (agrupa por `C7_NUM`; qualquer linha
  alterada traz o pedido inteiro) no BJPLA003, catálogo e grupo Notas de
  Entrada. Migration `20261210140000_central_notas_pedidos_compra`.
  **Chave confirmada em 2026-12-10:** X2_UNICO =
  `C7_FILIAL+C7_NUM+C7_ITEM+C7_SEQUEN+C7_ITEMGRD` — é a chave do item.
- **Fase 2a — documento recebido + upload — commitada em 2026-12-11,
  aplicada e testada em dev.** Tabelas `documentos_recebidos`,
  `documentos_recebidos_itens` e `documento_recebido_xml` (XML à parte, como
  `nota_saida_xml`), com RLS. Leitor próprio de NF-e e CT-e/CT-e OS
  (`central-notas/documento-xml.ts`) sobre o parser seguro do DANFE — CT-e
  lido antes da NF-e (ele também tem `infNFe`); recusa NFC-e, evento e
  resumo. Regras: documento **contra a empresa** pela raiz do CNPJ (NF-e:
  destinatária, ou emitente de nota de entrada própria; CT-e: tomadora);
  participante pelo CNPJ do emitente (fornecedor, senão cliente); papel do
  frete pelo CNPJ das NF-e citadas. Ligação com a nota de entrada pela
  `chaveNfe` dos dois lados (`religarNotaEntrada`, chamado também pela
  integração da SF1). Grupos derivados: não lançado, lançado, cancelado
  (com alerta "cancelado e lançado"), ignorado (com motivo, desfazível).
  Tela Cadastros > Central de Notas: contagem e valor por grupo, idade em
  dias, filtros (modelo, fornecedor, emissão), envio de até 50 XML com o
  resultado por arquivo, detalhe com itens e nosso produto pela amarração,
  partes do CT-e, duplicatas, baixar XML. Rotina `central-notas`
  (visualizar/cadastrar/editar) para os quatro perfis. Migration
  `20261211120000_central_notas_documentos_recebidos`. Divergência fica para
  a fase 3.
- **Fase 2b — XML do ERP (SDS) — commitada em 2026-12-11; API testada em
  teste unitário, AdvPL não compilado.** `POST
  /integracao/documentos-recebidos/{chave}/xml` (chave de acesso; `xml`,
  `xmlBase64` ou `resumo` quando o arquivo não foi achado — o documento entra
  sem XML, com `motivoSemXml`, e o XML que chegar depois completa). Mesma
  gravação do upload (`CentralNotasService.gravar`, origem `erp`); 409 para
  XML ilegível, chave divergente ou empresa que não é destinatária/tomadora.
  `U_BJMAPSDS` no BJPLA003 (catálogo `documentos-recebidos` no BJPLA002,
  grupo Notas de Entrada no BJPLA005): lê a SDS pela `S_T_A_M_P_`, acha o
  arquivo em `LIDO\<ano>\<mês>` da emissão (conferido no `ReadXML` e no
  `COMXCTE`: o arquivo vira `<chave>.xml` lá), depois `ENTRADA\` e
  `ENTRADA\ERRO\`; lê com `FOpen`/`FRead` (bytes como estão) e manda em
  base64. Linha excluída da SDS não vira DELETE. Migration
  `20261211150000_central_notas_xml_do_erp`. **Antes de ligar na produção:**
  a chave de API do ERP precisa de `documentos-recebidos` no escopo; conferir
  se a SDS tem `S_T_A_M_P_`.
- **Fase 3a — certificado A1 — commitada em 2026-12-12; migration aplicada
  em dev, rotas no ar.** Tabela `empresa_certificados` (uma por empresa, RLS),
  arquivo e senha cifrados com a `PARAMETROS_CRYPTO_KEY`. Leitura do PFX com
  `node-forge` (o `crypto` do Node não abre PKCS#12 e o OpenSSL 3 recusa os
  PFX antigos): confere senha, chave privada RSA, validade e a **raiz** do
  CNPJ (otherName ICP-Brasil 2.16.76.1.3.3, senão o `:CNPJ` do CN).
  `GET/POST/DELETE /empresas/:id/certificado` (visualizar/editar de
  `empresas`, que só os perfis de administrador têm; escopo pelo
  `garantirEscopo`). Aba Certificado no cadastro da empresa, com situação
  Válido / Vence em N dias (30) / Vencido. `abrir()` entrega o certificado
  aberto para o coletor da 3b. **Aviso de vencimento** (12/12): tipo
  `certificado_vencendo` no sino, pela varredura de 30 min, para os
  administradores da empresa (perfil `sistemaBase` sem `administraPlataforma`,
  vínculo ativo); um aviso a 30 dias e outro ao vencer, cada um uma vez por
  número de série; certificado trocado ou removido apaga o pendente. Testado
  em dev com certificado de mentira (as duas etapas) e apagado. **Falta:**
  teste com um A1 real e conferência visual.
- **Fase 3a publicada** na versão 2026.12.12-2008.
- **Fase 3b — coleta na SEFAZ e Ciência da Operação — commitada em
  2026-12-12; testada em dev sem certificado real.** Parâmetro por empresa
  `SEFAZ_DFE_AMBIENTE` (`producao`, `homologacao` ou vazio = desligado; nasce
  desligado). Varredura a cada 5 min (`sefaz/sefaz-coleta.service.ts`): por
  empresa ligada, Distribuição DF-e da NF-e e do CT-e no Ambiente Nacional,
  por NSU, com o A1 dela ou de outra empresa do grupo com a mesma raiz
  (`EmpresaCertificadoService.abrirParaEmpresa`). Controle em
  `sefaz_dfe_controles` (último NSU, próxima consulta, último cStat, erro);
  sem documento novo (137) ou consumo indevido (656) espera 1 hora; falha de
  rede, 15 min; até 20 páginas por passagem. A trava é o próprio
  `proximaConsultaEm`, empurrado antes de consultar. `resNFe` entra sem XML
  com `manifestacao = 'pendente'` (cancelada/denegada entra sem); `procNFe` e
  `procCTe` gravam pelo `gravar` (completa o resumo); evento 110111 marca
  cancelado (e o XML que chega depois não desfaz). Ciência da Operação em
  lotes de 20, assinada (XMLDSig C14N + RSA-SHA1, sem biblioteca); 135, 136 e
  573 = registrada, o resto vira `erro` com o motivo e pode ser reenviado
  na tela. **Raiz ISRG Root YR embutida** (`sefaz-raizes.ts`): o servidor de
  eventos usa Let's Encrypt geração 2025, que o Node ainda não traz. Tela:
  linha de situação acima da lista, selos Sem XML / Ciência com erro,
  Ciência no detalhe com Reenviar. Testes: unitários (montagem, leitura,
  assinatura conferida com o crypto do Node) e, fora do repositório, a
  assinatura validada com o xml-crypto sobre o `envEvento`; em dev, o ciclo
  sem certificado e com um autoassinado contra a homologação (TLS aceito,
  certificado recusado com 403, registrado). **Falta:** teste com um A1
  real, primeiro em `homologacao` (só confirma o acesso: cStat 137) e depois
  em `producao`; conferência visual. **Limite:** uma consulta por empresa da
  plataforma (o CNPJ dela); filial que não é empresa própria na plataforma
  não é coletada. **Atenção ao ligar em produção:** a primeira consulta
  (NSU 0) traz os últimos 90 dias e manifesta Ciência em todas as NF-e
  autorizadas que ainda não estão na Central com XML.
- **Fase 3b publicada** na versão 2026.12.12-2100.
- **Fase 4 — classificação vinda do ERP — commitada em 2026-12-12; API
  testada em unitário, AdvPL não compilado.** O `U_BJMAPNFE` manda
  `statusErp` (F1_STATUS como está, vazio inclusive), `natureza`
  (F1_NATUREZ, se o campo existir) e por item `tes` (D1_TES), `centroCusto`
  (D1_CC), `pedidoCompra`/`itemPedidoCompra` (D1_PEDIDO/D1_ITEMPC), todos
  com FieldPos. Guardados como código (entram mesmo sem o espelho
  carregado). A plataforma calcula `notas_entrada.classificacao`:
  `classificada` (todo item ativo com TES), `pre_nota` (falta TES) ou null
  (integração que ainda não manda o F1_STATUS) — **pela TES, não pelos
  códigos do F1_STATUS**, que não aparecem nos fontes-modelo. Central: selos
  Pré-nota / Classificada no documento lançado e no detalhe. Migration
  `20261212180000_nota_entrada_classificacao`. **Falta:** compilar o
  BJPLA003, reenviar as notas de entrada (Gerar com período) para preencher
  as já existentes, e conferência visual.
- **Tela virou painel (decisão do usuário, 2026-12-12).** "Está muito feio!
  É uma listagem. Não era para ser uma Central XML?" — escolhido o formato
  **painel + lista** (entre painel + lista, caixa de entrada e quadro por
  etapa). Cartões que filtram a lista: não lançados com a idade em três
  faixas (até 7, 8 a 30, acima de 30 dias), Ciência com erro (e a enviar),
  sem XML, cancelado e lançado, pré-nota a classificar. Abas por modelo com
  contagem, coluna Etapas (XML · Ciência · Lançada · Classificada) com a dica
  de cada uma, emitente com CNPJ/código/UF, baixar XML na linha. Ações nos
  marcados: zip dos XML (`POST /central-notas/lote/xml`, até 200), reenviar
  Ciência (`lote/manifestar`, só as com erro e sem XML) e ignorar com motivo
  (`lote/ignorar`). Filtro `atencao` na lista; `resumo` traz o painel.
  Conferido na base de dev com documentos de teste (apagados). Na produção
  apareceram **103 Ciências com erro** — causa a investigar com a mensagem
  da SEFAZ. A fase 5a (lançamento da pré-nota) ficou guardada num stash até
  a tela fechar.
- **Data inicial da busca (decisão do usuário, 2026-12-12).** Parâmetro
  `SEFAZ_DFE_DATA_INICIAL` (tipo data; vazio = sem limite), para não buscar
  documento antigo que a SEFAZ já não entrega completo. A Distribuição DF-e
  anda por NSU, não por data: a coleta lê tudo e **descarta** o resumo/XML
  emitido antes da data (o evento de cancelamento continua valendo para o
  que já está na Central). Antes da Ciência, as NF-e anteriores à data em
  fila (pendente ou erro) saem dela (`manifestacao` = null) com o motivo
  no lugar do XML; o documento fica na Central, e o XML vem pelo ERP ou
  pela tela. Linha da SEFAZ mostra "Emitidos a partir de" ou o aviso de
  sem data. Migration `20261213100000_central_notas_data_inicial`
  (aplicada em dev). Conferido em dev com documentos de teste (apagados).
- **Facilitar o lançamento (decisões do usuário, 2026-12-12).** "A Central
  tem a finalidade de identificar documentos não lançados e facilitar
  lançar." Três frentes, nesta ordem:
  1. **Pesquisas e filtros:** busca também pelos itens (código, descrição,
     EAN, NCM); situação para lançar (fornecedor sem cadastro, itens sem
     amarração, tudo amarrado = pronto, com pedido de compra citado); valor
     de/até, UF do emitente, data em que chegou à Central; origem e com/sem
     XML.
  2. **Fornecedor sem cadastro:** cadastrar pela Central com os dados do
     XML (razão social, CNPJ, IE, endereço, município, UF, CEP, telefone,
     e-mail) e enviar ao ERP pela fila de pendentes. **O ERP gera o código**
     (numeração do Protheus) e devolve código e loja. Pode cadastrar **quem
     pode enviar XML** (`central-notas.cadastrar`).
  3. **Amarração produto × fornecedor no item:** botão na linha do item do
     documento (hoje só avisa para ir a Cadastros > Amarração), pela mesma
     fila da SA5 que já existe.
  **Feito (2026-12-12):** filtros 15c7ad97; amarração no item 28dd8f5c;
  fornecedor no commit seguinte a este registro:
  - `Fornecedor` ganhou `origem` (erp/plataforma), `situacaoErp`
    (sincronizada/pendente/erro), `erroErp`, `alteradoEm`, `enviadoEm`,
    `codigoMunicipio` (migration `20261213120000_fornecedor_cadastro_central`).
  - Tela: no detalhe, "Cadastrar fornecedor" (emitente sem cadastro e com
    XML) mostra os dados do XML; só e-mail e telefone editáveis. Liga ao novo
    fornecedor todos os documentos sem cadastro do mesmo CNPJ/CPF. Badge
    "Aguardando ERP" / "Recusado pelo ERP" (com o motivo e "Reenviar ao ERP")
    no detalhe e na coluna Emitente da lista.
  - Fila: `GET /integracao/fornecedores/pendentes`, `PATCH .../pendentes/:id`
    {alteradoEm, chave, codigoErp}, `PATCH .../pendentes/:id/erro`. Confirmação
    repetida com a mesma chave é sucesso; se outra linha já tem a chave, os
    documentos e amarrações passam para ela. A varredura da SA2 que chega
    antes da confirmação **adota** a linha da Central pelo CNPJ (não duplica).
    Amarração de fornecedor ainda sem chave fica fora da fila da SA5 até o
    ERP devolver o código.
  - ERP (BJPLA004, etapa 2a do `U_BJRETORNO`, antes das amarrações):
    `BJLeForn`/`BJInclFor`. CNPJ/CPF já na SA2 → devolve a chave do
    existente. CNPJ com a raiz (8 dígitos) de outro fornecedor → mesmo
    código, próxima loja (como o COMXI010). Senão `GetSXENum("SA2")` e loja
    inicial. `MATA020` por `MSExecAuto` e marcação da SZZ na mesma transação.
    **Falta compilar e testar no Protheus.**
  - Produto novo (SB1) pela Central: não entrou — o pedido foi "produto
    fornecedor", atendido pela amarração.
- **XML para o ERP: SDS/SDT (decisão do usuário, 2026-12-13).** "Vamos
  começar pela SDS/SDT para validar." Antes da pré-nota (fase 5), a NF-e da
  Central é gravada no importador de XML do ERP, e a pré-nota continua saindo
  por lá.
  - Manual: botão **Enviar ao ERP** no detalhe e em lote
    (`central-notas.cadastrar`). Só NF-e com XML, não lançada, com emitente
    cadastrado, finalidade normal, complementar ou devolução. CT-e ainda não.
  - `DocumentoRecebido` ganhou `envioErp` (pendente/gravado/erro),
    `envioErpPedidoEm` (a versão), `envioErpEm`, `envioErpMensagem`
    (migration `20261213130000_central_notas_envio_erp`, aplicada em dev).
  - Fila: `GET /integracao/documentos-recebidos/pendentes`,
    `GET .../pendentes/:id/xml`, `PATCH .../pendentes/:id` e `.../erro`.
  - ERP (BJPLA004, etapa 2c do `U_BJRETORNO`): `BJLeDocs`/`BJGrvSDS`. Grava
    `<chave>.xml` em `NFE\<CNPJ>\ENTRADA\LIDO\<ano>\<mês>\`, a SDS e a SDT.
    `DS_STATUS`: `P` se a SF1 já existe, `E` com item sem amarração, branco =
    apto a gerar a pré-nota. Chave já na SDS não é regravada, só confirmada.
    Recusa quando o CNPJ do destinatário não é o da filial do retorno.
  - Diferenças em relação ao modelo COMMI010: `DT_QTSEGUM` é convertida
    quando a nota vem na 1ª unidade; complemento procura o produto na SA5; o
    pedido citado é conferido com o nosso produto; não gera pré-nota sozinho
    (ignora o `MV_CMXML15`).
  - **Falta compilar e testar no Protheus.** A varredura da SDS
    (`U_BJMAPSDS`) devolve o mesmo documento, que a Central já tem: sem efeito.
- **Mês/ano e legenda única (pedidos do usuário, 2026-12-13).** A tela abre
  no mês atual (emissão); "Todos os meses" e o intervalo dos Filtros seguem
  disponíveis, e um aviso conta os não lançados de meses anteriores. A coluna
  Etapas virou ícones coloridos com uma legenda só acima da lista. A etapa não
  iniciada ou que não se aplica fica cinza, com o motivo na dica; antes ficava
  vazia e confundia.
- **Tela no padrão das listagens (decisão do usuário, 2026-12-13).** Saíram os
  cartões do painel de 12/12. Sem XML, Ciência com erro, Cancelado e lançado e
  Pré-nota viraram filtros rápidos com contagem; a faixa de idade e os demais
  filtros ficam na cortina (`FiltersSheet`). A soma em R$ dos não lançados saiu
  da tela.
- **Finalidade da Central (usuário, 2026-12-13): mostrar o documento que existe
  na SEFAZ e não existe no ERP.** "Não lançados" é o que não está no ERP, nem
  como pré-nota.
- **Fluxo (usuário, 2026-12-13): recebemos o XML → enviamos ao ERP na SDS/SDT →
  no ERP vira pré-nota → classifica e vira nota.** As etapas da lista são
  essas: XML, Ciência, Enviada ao ERP, Pré-nota e Nota classificada. Nota sem a
  informação da TES vale como classificada. Pré-nota tem selo e filtro rápido.
- **O que volta do ERP na nota lançada (usuário, 2026-12-13): TES, financeiro,
  natureza, amarração produto × fornecedor etc.** Aba **No ERP** no detalhe, com
  o que a integração já grava (SF1/SD1 e SA5): condição, natureza, se gerou
  contas a pagar e o número do título, impostos; por item TES, CFOP, centro de
  custo, armazém, pedido e código no fornecedor. Depende do BJPLA003 compilado e
  do reenvio das notas. As parcelas do contas a
  pagar (SE2) ficam **dentro da nota**, em `notas_entrada.parcelas` (JSON), sem
  tabela nova (decisão do usuário, 2026-12-14): vencimento, valor, saldo, baixa e
  natureza. O `U_BJMAPNFE` manda `parcelas` (`BJParcSE2`, título ligado por
  F1_PREFIXO + F1_DUPL + fornecedor, só o tipo de nota fiscal) e reenvia a nota
  quando o título muda. Uma tela de contas a pagar, se vier, pede tabela própria.
- **DANFE/DACTE na linha (pedido do usuário, 2026-12-13):** abre numa janela,
  com imprimir e baixar; sem o XML completo o botão fica apagado.
- **"Se a NF já existir nas notas recebidas pelo ERP, marca como lançada"
  (usuário, 2026-12-13):** é a regra que já vale (chave; sem chave, CNPJ +
  número + série). Medido na cópia da produção: das 14.702 NF-e com chave, só
  23 têm número ou série digitados diferentes da chave. Sem mudança.
- **Envio automático ao ERP, separado por tipo (decisão do usuário,
  2026-12-13).** Parâmetros por empresa, desligados (migration
  `20261213140000_central_notas_envio_automatico`): `ERP_ENVIO_AUTO_NFE`,
  `ERP_ENVIO_AUTO_CTE`, `ERP_ENVIO_AUTO_NFSE` (sem efeito até a fase 6) e
  `ERP_ENVIO_AUTO_DESDE` (vazio = últimos 30 dias de emissão).
  - `EnvioErpAutomaticoService` varre a cada 5 minutos e põe na mesma fila do
    botão: XML completo, autorizado, não lançado, não ignorado, emitente
    cadastrado e que não veio do próprio ERP. Com erro não volta sozinho.
  - **CT-e:** só frete de **venda** (o de compra é conhecimento vinculado,
    fase 5). Um item `FRETE`; o produto sai da amarração SA5 da
    transportadora. No ERP: `CTE\...`, `DS_ESPECI = CTE`, `DS_XMOD = 2` e
    situação 3/2/1 quando `MV_CMXML28 = S`. O `COMXCTE` usa o produto do
    Pergunte; aqui não, porque o retorno roda sem tela.
  - Ligar só depois de validar o BJPLA004 no Protheus. O importador (modelo)
    recusa a chave que já está na SDS, então nossa nota não é duplicada.
- **Ciências com erro na produção: respondido (backup de 13/12).** São 100
  NF-e, todas com a rejeição 596: a SEFAZ só aceita a Ciência até 10 dias
  depois. Emitidas de 01/10 a 02/12; `SEFAZ_DFE_DATA_INICIAL` estava em
  2026-10-01. Reenviar não resolve; o XML vem do ERP ou do upload. As outras 147
  Ciências foram registradas.
- **Sem duplicar tabelas (decisão do usuário, 2026-12-13).** Funcionalidade
  nova usa as tabelas que já existem; tabela nova só com justificativa e o ok
  dele. A fase 5a guardada no stash não cria tabela, mas as colunas
  `lancamento*` de situação, versão, data e erro repetem as `envioErp*` de
  13/12: ao retomar, reaproveitar as `envioErp*` e acrescentar só o que falta.
- **DANFE e XML no detalhe (pedido do usuário, 2026-12-12).** Abas DANFE
  (gerado do XML pelo gerador da nota de saída, sem logo) e XML (formatado)
  em qualquer situação. CT-e só XML (não há DACTE). Commit 4e36c603.
- **Casamento da nota sem chave (pedido do usuário, 2026-12-12).** "Se
  temos o XML e a nota de entrada, é nota lançada." Na cópia da produção,
  8.553 de 50.338 notas de entrada (17%) não têm `F1_CHVNFE`. Sem nota com a
  mesma chave, o documento casa com a nota **sem chave** do mesmo emitente
  (CNPJ do fornecedor ou, na devolução, do cliente), número e série —
  comparados sem espaços e sem zeros à esquerda. Nota com outra chave nunca
  casa por número. Lado da integração: `religarDocumentosDaNota` (gravar,
  alterar e excluir a nota). Migration
  `20261213110000_central_notas_casar_sem_chave` religa o que já existe
  (aplicada em dev). Conferido em dev com uma nota real sem chave.
- **Fase 1 completa no código.** Em 2026-12-11 as três migrations foram
  aplicadas em dev (menus, rotinas, RLS e permissões dos 4 perfis conferidos
  no banco; `sincronizar-catalogo` sem nada a fazer; API no ar com as rotas
  novas). Falta compilar os fontes no ERP, carga inicial e
  conferência visual.

- **CT-e na Central (pedido do usuário, 2026-12-13).** Nesta ordem:
  1. **Notas transportadas** — feita: as chaves viram nota de saída, de
     entrada ou da Central (`notas-do-cte.ts`), com valor, link e o % do frete
     sobre as notas. **Ligado às entregas:** o CT-e mostra a situação da
     entrega de cada nota de saída, e a trilha do orçamento, o número do CT-e.
  2. **DACTE** — feito (`cte-xml.ts`, `dacte-pdf.ts`): aba no detalhe e
     impressão em lote junto com DANFE; QR Code do XML (`qrcode`). CT-e OS
     não (outro leiaute). A NT 2025.001 v1.12 não cita o DACTE: IBS/CBS não
     são impressos.
  3. **Frete de compra no ERP:** conhecimento vinculado à nota de entrada.
     AdvPL novo; confirmar a rotina (`MATA116` ou a que a base usa).
     **Respondido em 2026-12-13: MATA116.**
  4. **Controle de fretes** — feito em 2026-12-15: ver
     `2026-12-15-fretes-contratados.md`.
  5. **XML de CT-e que já existem no ERP:** o `U_BJMAPSDS` (BJPLA003) já lê os
     da SDS, com arquivo em `CTE\<CNPJ>\ENTRADA\LIDO`; falta compilar, dar o
     escopo na chave e gerar com período. CT-e sem linha na SDS fica de fora.
  6. **Depois dos CT-e: NFS-e do ambiente nacional** (ADN), a fase 6.

- **NFS-e do portal nacional — fase 6 (usuário, 2026-12-16).** Feita, sem
  tabela nova: `documentos_recebidos` com modelo `NFSE` e o NSU em
  `sefaz_dfe_controles` (serviço `nfse`).
  - **Coleta:** `sefaz/adn-cliente.ts`, `GET /DFe/{NSU}` da API dos
    contribuintes do ADN, com o A1 da empresa e `cnpjConsulta` sempre. Vem com o
    XML completo; não há Ciência. Só fica a nota em que a empresa é a
    **tomadora**. Cancelamento: eventos 101101, 105102, 105104 e 305101.
  - **Liga com** o parâmetro `SEFAZ_DFE_NFSE` (migration
    `20261216100000_central_notas_nfse`, aplicada em dev), desligado; usa o
    ambiente de `SEFAZ_DFE_AMBIENTE` e a `SEFAZ_DFE_DATA_INICIAL`.
  - **Leitura:** `nfse-xml.ts`, esquema oficial 1.02. A chave tem 50 posições
    e pode ter letras. O XML de prefeitura fora do padrão é recusado com o motivo.
  - **Casamento com a nota do ERP:** lá a NFS-e não tem chave, a série é "U" ou
    vazia e o número tem 9 dígitos. Vale CNPJ + 9 últimos dígitos + emissão com
    até 31 dias de diferença, fora as espécies de mercadoria e frete.
  - **Casamento mais rápido, de todos os tipos:** 1,3 s → 7 ms por documento
    (o fornecedor é achado antes, e o índice passa a ser usado).
  - **Conferido em dev** com documento de teste (apagado). O portal responde
    nos dois ambientes; **falta testar com um A1 real**, que é quem confirma o
    formato do JSON (o manual não o traz).
  - **`ECONNRESET` na produção (2026-12-16), em aberto.** Primeira consulta com A1
    real. Da máquina de dev o portal abre o TLS e, sem certificado ou com um
    inválido, responde alerta 40, não queda. A mensagem passou a dizer se caiu
    antes ou depois do canal seguro (antes = rede ou IP bloqueado), e a consulta
    repete uma vez. Falta o teste a partir do servidor.
  - **Impressão (DANFSe), 2026-12-16:** modelo padrão da **NT 008 SE/CGNFS-e
    v1.03** (DANFSe v2.1), em `danfse-dados.ts` (o texto de cada campo) e
    `danfse-pdf.ts` (o desenho, sempre em uma página). Detalhe, linha e lote.
    - Blocos suprimidos viram uma linha, como a norma permite; o espaço vai para
      a descrição do serviço e as informações complementares. Sem canhoto
      (opcional).
    - O nome do município de tomador, destinatário e intermediário vem da tabela
      `municipios`: a nota só traz o código IBGE.
    - Marca d'água "CANCELADA" ou "SUBSTITUÍDA". Para distinguir, a situação
      ganhou o valor `substituida` (evento 105102).
    - Fonte Helvetica: Arial e Microsoft Sans Serif não podem ir embutidas.
    - **Não é impresso** o "DANFSe Especial" (código nacional 99: locação,
      condomínio e outros fatos novos do IBS/CBS), que tem outro modelo.
    - **Conferido em 2026-12-16 com uma nota real** (leiaute 1.01) e o DANFSe
      oficial dela, ainda na v2.0. Os valores bateram; corrigidos a finalidade
      (na 1.01 fica em `IBSCBS/finNFSe`), o país (só o que vem no XML) e os
      formatos. O bloco Simples Nacional e os rótulos novos são da v2.1.
    - **Falta** conferir uma nota do leiaute 1.02 e uma com retenções.
  - **Não entrou:** envio ao ERP. A NFS-e é lançada direto no ERP; enviar pela Central pede a regra do usuário (produto de serviço,
    TES, condição, natureza e retenções).

## Fases (proposta)

1. **Cadastros:** TES, SA5/SA7, natureza e os acessórios confirmados — espelho
   pela integração, telas de consulta.
2. **Documento recebido + upload:** tabelas, leitura do XML (NF-e e CT-e),
   lista e detalhe.
3. **SEFAZ NF-e/CT-e:** certificado A1 no cadastro da empresa, NSU, manifestação, baixa do XML. Liga o
   **acompanhamento** (não lançados, lançados, divergentes, cancelados).
4. **Classificação do ERP:** campos novos na SF1/SD1 e ligação pela chave.
5. **Lançamento da pré-nota:** conferência, amarração, TES, pedido; envio e
   retorno do ERP.
6. **NFS-e** (coleta e acompanhamento feitos em 2026-12-16) e demais documentos.

## Perguntas abertas

- ~~**O modelo COMMI010 roda nesta base?**~~ **Respondida em 2026-12-10:**
  sim — é a rotina de importação de XML em uso, e é dela que se sabe onde
  estão os XML. Ver *XML vindo do Protheus*.
- ~~**Quem usa a Central**~~ **Respondida em 2026-12-10:** Administrador,
  Diretor e **Administrativo**, perfil novo. Ver *Acesso*.
- ~~**Manifestação**~~ **Respondida em 2026-12-10:** a plataforma manifesta
  Ciência da Operação sozinha em toda NF-e nova. Confirmação, Desconhecimento
  e Operação não realizada ficam **no ERP**.
- ~~**O que a pré-nota precisa**~~ **Respondida em 2026-12-10:** grava como
  pré-nota e pode virar nota; integra nos dois casos. Ver *Pré-nota e nota*.
  Pedido de compra e centro de custo: **opcionais** (respondida em
  2026-12-10) — espelhos de SC7 e CTT entram para escolher, sem obrigar.
- ~~**Unidade e fator**~~ **Respondida em 2026-12-10:** como está na SA5.
  Ver *Unidade*.
- ~~**CT-e**~~ **Respondida em 2026-12-10:** ver *CT-e*.
- ~~**NFS-e**~~ **Respondida em 2026-12-10:** do **portal nacional** (ADN).
- ~~**Filiais**~~ **Respondida em 2026-12-10:** certificado **da matriz**
  serve às filiais.
- **Nota já digitada no ERP:** o XML que chega depois só se liga a ela, sem
  pré-nota (proposta).
- ~~**Divergência**~~ **Respondida em 2026-12-10:** a proposta vale —
  emitente, número/série, emissão, valor total, impostos e, item a item,
  quantidade e valor, com tolerância de centavos.
- ~~**Prazo do aviso**~~ **Respondida em 2026-12-10:** **parâmetro** da
  empresa (dias e quem recebe).
