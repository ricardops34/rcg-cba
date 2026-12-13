# Acompanhar a entrega pela transportadora

Pedido do usuário em 2026-12-13: usar os fontes `RastrTransp.tlpp` e
`WSTranspFL.prw` (em `docs/integracao/modelo`) para acompanhar a entrega dos
orçamentos que saem por transportadora, trazendo a transportadora do SC5 para os
itens faturados. **Situação: analisado, nada implementado.**

## O que os fontes fazem

Da chave da NF-e, consultam dois serviços, nesta ordem:

| | SSW | FL / Tragetta (Expresso Jundiaí) |
|---|---|---|
| Chamada | `POST https://ssw.inf.br/api/trackingdanfe`, JSON `{ chave_nfe }` | SOAP `trackingByNFe` (`Tracking.asmx`) |
| Acesso | sem senha | CNPJ do cliente + senha |
| Atende | várias transportadoras (sigla em `dominio`): KM, APT, Carvalima, Cruzeiro do Sul, Pantanal | só ela |
| Evento | data/hora, cidade, `tipo`, descrição | data, cidade, descrição |
| Entregue | pelo `tipo` | pelo texto "ENTREGA EFETUADA COM SUCESSO" |
| Comprovante | não lido | link em `ComprovanteEntrega` |

Rodam sob demanda, numa tela do ERP, e não guardam nada. No FL, quando há um
evento só, a entrega não é reconhecida (fica "Informativo").

## O que os dados mostram (backup da produção de 13/12/2026)

3.929 notas de saída com XML, de julho a 11/12:

- O XML da nota, que a plataforma já tem em quase todas (98% ou mais ao mês),
  traz a transportadora com nome e CNPJ em 3.816 (97%).
- 2.056 são "NOSSO CARRO" e 804 "CUIABA DISTR. PROD LIMPEZA", que parece entrega
  própria (a confirmar). 68 são "CLIENTE RETIRA".
- Transportadora de fato: cerca de 870 notas (22%). KM 272, MS Fama 243, Gercadi
  192, Expresso Queiroz 97, Carvalima 34, APT 13, demais abaixo de 10.
- O FL/Tragetta não aparece em nenhuma nota de saída do período.

Das maiores, KM, Carvalima e APT estão na lista do SSW do fonte; MS Fama, Gercadi
e Queiroz (532 notas) não estão, mas respondem (teste abaixo).

## Teste do SSW (2026-12-13, autorizado pelo usuário)

Chaves reais, só de leitura. Detalhe por transportadora na tabela:

| Transportadora | `dominio` | Consultas | Resultado |
|---|---|---|---|
| KM | KMT | 3 | linha do tempo completa até a entrega |
| MS Fama | EM5 | 3 | idem |
| Expresso Queiroz | EXQ | 2 | idem |
| Gercadi | GTR | 2 | idem |

- Nota de setembro ainda responde em dezembro: dá para preencher o passado.
- Sequência: emitido, saída de unidade, chegada em unidade, saída para entrega
  (nem todas usam) e entregue. O fim é `tipo = Entrega`. **O número entre
  parênteses na ocorrência muda de transportadora para transportadora** (85 é
  "saída para entrega" na KM e "emitido" na Gercadi): não usar como código.
- Nenhuma das 10 teve atraso ou recusa: o formato desses casos ainda não foi
  visto.
- Evento traz `data_hora`, `data_hora_efetiva`, `cidade`, `filial`,
  `ocorrencia`, `descricao`, `codigo_ssw`, e ainda **nome e documento de quem
  recebeu**. O documento é dado pessoal: não guardar; o nome, só na tela e
  nunca em e-mail.

## Proposta

1. **Transportadora.** `C5_TRANSP` (com nome e CNPJ da SA4) no mapeador de pedidos,
   para mostrar antes de faturar. Faturado, vale a do XML da nota, que é a que
   saiu. O histórico pode ser preenchido sem reenviar nada do ERP.
2. **Rastreio pela plataforma**, não pelo ERP: consulta ao SSW pela chave, só de
   nota com transportadora externa, ainda não entregue e recente. A cada poucas
   horas, até entregar ou vencer o prazo.
3. **Onde guardar:** colunas em `notas_saida` (transportadora, situação da
   entrega, data, eventos em JSON, última consulta). Sem tabela nova.
4. **Telas:** situação da entrega no acompanhamento do orçamento e nos itens
   faturados, com a linha do tempo; filtro de entregas em aberto e atrasadas.
   Aviso ao vendedor na entrega ou na ocorrência: opcional.
5. **FL/Tragetta:** só se voltar a ser usada; a senha vai para parâmetro cifrado.

## Pendências

- "CUIABA DISTR. PROD LIMPEZA" é entrega própria?
- O SSW não tem documentação pública encontrada: limite de uso e tipos de
  ocorrência serão descobertos no teste.
- `RastrTransp.tlpp` tem a senha do FL escrita no código, e o arquivo está no
  histórico local do git (commit 7fa29590, ainda não enviado ao remoto).
