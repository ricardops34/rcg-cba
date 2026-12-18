# Canhoto pelo e-mail de fatura da transportadora (SSW)

Situação em 2026-12-17: **leitura da caixa implementada** (seção 5); falta configurar a caixa, testar com e-mail real e publicar.

## 1. O que descobrimos

- O SSW mostra a foto do canhoto (`/2/comprovante?sigla=..&s=..&img=..`) só ao
  pagador com senha. Sem senha (consulta pela chave, por nota, WebAPI do pagador,
  link `app/tracking/{chave}` com reCAPTCHA) o andamento vem, mas o protocolo
  aparece mascarado e sem link.
- A senha `03715` testada não lista nada; o SSW responde igual a uma senha errada.
- Nenhuma das 122 transportadoras da produção tem "Rastrear com senha" ligado.
- Os links que o usuário tinha vêm do **e-mail de fatura** que a transportadora
  envia pelo SSW ("Segue fatura nº ... referente aos serviços de transporte"):
  - fatura, valor, vencimento e link para imprimir;
  - DACTEs (PDF), CSV e XML dos CT-es da fatura;
  - "Imagem (jpg) dos Comprovantes de Entrega disponíveis": uma linha por CT-e,
    `CGR029517-5 - NF 118391 <cliente>`, com o link do comprovante.
- O link do comprovante não leva a nota; a linha do e-mail leva (`NF 118391`).
- Não montar links por sequência de `s=`/arquivo: abriria canhotos de outras
  empresas (LGPD) e pareceria varredura ao SSW.

## 2. Já feito

- `apps/api/src/modules/rastreio/canhoto-ssw.ts` + `anexarCanhotos` no
  `RastreioService` (commit d8f42d62): link `/2/comprovante` do SSW em evento da
  nota → baixa a foto e grava em `entregaCanhoto` (venda e compra). Só host
  `ssw.inf.br`, foto conferida pelos primeiros bytes, até 20 por varredura.

## 3. Proposta

Ler a caixa que recebe as faturas (IMAP, como `emails-enviados/caixa-email`
já faz), só leitura:

1. Mensagem de fatura do SSW → linhas "NF nnnnnn" com link de comprovante.
2. Liga à nota de saída pelo número **e** pela transportadora (CNPJ do CT-e da
   Central, ou nome), dentro do período; ambíguo não anexa.
3. Baixa a foto com `baixarCanhotoSsw` e grava em `entregaCanhoto` (campo que já
   existe; nenhuma tabela nova).
4. Opcional: aproveitar a fatura (nº, valor, vencimento, CT-es) no módulo de
   Fretes, e o XML dos CT-es na Central (que já recebe pela SEFAZ).

## 4. Decisões

- 2026-12-17: as faturas chegam na caixa de uma pessoa do administrativo,
  diferente da conta de envio da plataforma → parâmetros próprios de leitura.
- Pendente: só o canhoto, ou também a fatura (nº, valor, vencimento, CT-es) no
  módulo de Fretes? Por ora, só o canhoto.

## 5. Implementado

- `rastreio/fatura-email.ts`: lê a mensagem (MIME, base64/quoted-printable),
  pega as linhas `NF nnnn` com link `/2/comprovante` do SSW e o nome da
  transportadora ("realizados por ...").
- `rastreio/fatura-email.service.ts`: a cada 15 min, por empresa com
  `FRETE_EMAIL_ATIVO`, abre a caixa só leitura, busca no servidor só mensagens
  de `sswsistemas.com.br` (remetente no-reply@sswsistemas.com.br; primeira passagem: 45 dias), liga cada linha à nota de saída
  pelo número + transportadora (exatamente uma; senão não anexa) e chama
  `RastreioService.anexarCanhotoDoLink`.
- Parâmetros `FRETE_EMAIL_ATIVO/HOST/PORTA/USUARIO/SENHA` (migration
  `20261218130000_frete_email_caixa`, senha cifrada com `PARAMETROS_CRYPTO_KEY`),
  no botão Parâmetros de Administrativo > Entregas.
- Da mensagem nada é guardado além da foto, na nota a que pertence.

## 6. Consulta com o CNPJ e a senha do site do SSW (2026-12-17)

Decisão do usuário: deixar os dois caminhos prontos; quando vier o acesso,
desliga o e-mail (`FRETE_EMAIL_ATIVO`) e fica a API.

- Parâmetros `RASTREIO_SSW_CNPJ` (vazio = CNPJ da empresa) e
  `RASTREIO_SSW_SENHA` (migration `20261218140000_rastreio_ssw_senha`), no botão
  Parâmetros de Administrativo > Entregas.
- Endereço `SSW_RASTREIO_PAGADOR` (`https://ssw.inf.br/api/trackingpag`) em
  Plataforma > Endereços dos serviços.
- No rastreio: senha por transportadora (cadastro) → senha do SSW como pagador →
  consulta aberta. O link do comprovante que vier é baixado por
  `anexarCanhotos`.
- Com a senha, a nota entregue sem canhoto volta a ser consultada a cada 24 h,
  até 30 dias da entrega (o SSW mostra ao pagador 30 dias).
- Ainda não testado com a senha real.

