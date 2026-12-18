# Central de Notas: NF-e de emissão própria

Situação em 2026-12-17: **saída e entrada própria implementadas** (seções 5 e 6). Falta compilar BJPLA002/003/005, Gerar com período de `notas-entrada-xml`, visual e publicar.

## 1. Pedido

"Colocar as NF-e de emissão própria (saída e entrada) na Central de Notas,
separadas em um filtro rápido, já que temos estes XML na plataforma."

## 2. O que existe hoje

- **Saída:** `notas_saida`, com o XML autorizado em `nota_saida_xml`
  (`xmlRecebidoEm` não nulo = tem XML). Na base de 17/12, desde 01/11: 1.110
  NF-e (SPED) de venda, 1.096 com XML, e 4 devoluções de compra (tipo D), todas
  com XML. DANFE, XML e a régua de entrega já existem na Nota de Saída.
- **Entrada própria** (nota de entrada emitida pela empresa, formulário próprio:
  devolução de venda, entrada de produtor etc.): `notas_entrada` **não tem XML**
  nem a marca de formulário próprio (`F1_FORMUL`). O ERP não envia esse XML, e a
  busca na SEFAZ não devolve nota que a própria empresa emitiu.
- A Central lista `documentos_recebidos` (o que veio da SEFAZ, do ERP ou de
  upload), com filtros rápidos de pendências.

## 3. Proposta

- **Sem copiar as notas** (regra: não duplicar tabelas). A lista da Central
  ganha o filtro rápido **"Emitidas pela empresa"**, que lê direto de
  `notas_saida` (com XML) — e, depois, das entradas próprias.
- Nessas linhas, só o que cabe a nota própria: DANFE, XML, situação na SEFAZ
  (autorizada/cancelada) e a entrega. Sem pré-nota, classificação nem envio ao
  ERP, que são da nota recebida.
- **Entrada própria:** o ERP passa a mandar `F1_FORMUL` e o XML autorizado das
  notas de entrada de formulário próprio (BJPLA003, pela skill AdvPL), gravado
  numa tabela acessória como `nota_saida_xml` (tabela nova: precisa de ok).

## 4. Decisões (2026-12-17)

1. Saída: ler direto das Notas de Saída e do `nota_saida_xml` que já existe, sem
   copiar, no mesmo padrão das notas já tratadas pela Central.
2. Um filtro só, "Emitidas pela empresa", com a coluna Tipo.
3. Entrada própria: pensar junto (seção 6).

## 5. Implementado (saída)

- Central de Notas: filtro rápido **Recebidas | Emitidas pela empresa**, com
  contagem. Emitidas = `GET /notas-saida?comXml=true&emissaoDe&emissaoAte`,
  mesmas colunas e botões (DANFE, XML), lote (zip de XML, DANFEs num PDF) e o
  detalhe da Nota de Saída na cortina.
- `notas-saida`: filtros `comXml`, `emissaoDe`, `emissaoAte`; `POST lote/xml` e
  `lote/danfe`; as rotas de leitura aceitam também `central-notas.visualizar`.
  O recorte da carteira continua valendo (quem não alcança a nota não a vê).

## 6. Entrada própria (implementada em 2026-12-17; tabela nova autorizada pelo usuário)

Base de dev (cópia da produção): 2.144 notas de entrada de formulário próprio
(`F1_FORMUL = 'S'`), 2.109 devoluções (tipo D) e 35 normais, todas com chave de
acesso. Nenhuma tem XML na plataforma: a SEFAZ não devolve pela distribuição
(DF-e) a nota que a própria empresa emitiu, então o XML só vem do TSS do ERP,
como o da saída.

Mesmo padrão da saída:

1. **ERP (BJPLA003, pela skill AdvPL):**
   - `BJMAPNFE` passa a mandar `formularioProprio` (F1_FORMUL = 'S').
   - Novo `BJMAPXNE`, irmão do `BJMAPXML`: notas de entrada de formulário
     próprio com chave, XML autorizado pelo `BJXmlTSS` (mesma função da saída).
2. **Plataforma:**
   - `notas_entrada.formularioProprio` (coluna, preenchida a partir da chave
     nas notas que já estão na base).
   - `nota_entrada_xml`, igual à `nota_saida_xml` (1:1 com a nota). **Tabela
     nova: precisa do ok do usuário.**
   - Rota de integração do XML de entrada, DANFE e XML da Nota de Entrada.
3. **Central:** as entradas próprias entram no filtro "Emitidas pela empresa",
   coluna Tipo = "Devolução de venda" / "Entrada", mesmos botões e lote.
4. **Carga:** "Gerar com período" do XML de entrada depois de compilar.

### Como ficou

- `BJMAPNFE` não mudou: o formulário próprio vem da chave (6ª parte), na
  integração e na migration para as notas que já estavam na base.
- `U_BJMAPXNE` + entidade `notas-entrada-xml` (BJPLA002, grupo Notas de
  Entrada no BJPLA005) → `POST /integracao/notas-entrada/{chave}/xml`.
- `GET /central-notas/emitidas` junta saída e entrada (UNION) numa lista;
  lote em `/central-notas/emitidas/lote/xml|danfe`. DANFE e XML da entrada em
  `/notas-entrada/:id/danfe|xml`. Saída no recorte da carteira; entrada no da
  Central.
