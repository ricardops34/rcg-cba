# Integração com as transportadoras (SSW)

Pedido do usuário em 2026-12-17: receber as ocorrências que a transportadora
manda (SSW2181) e deixar os demais recursos prontos, **desligados**, com tela
para ligar. Alguns são por transportadora. **Situação: implementado em
17/12/2026; nenhum envio ou acesso real testado, porque as transportadoras ainda
não liberaram nada.**

## O que se liga em cada transportadora

Cadastros > Transportadoras, na cortina, cartão **Integração** (permissão
`transportadoras.editar`). Tudo nasce desligado.

| Recurso | O que pedir à transportadora | Onde aparece |
|---|---|---|
| Receber ocorrências | SSW2181, para o endereço da tela | linha do tempo da entrega, canhoto, data agendada |
| Receber o XML do CT-e | SSW3189, para o endereço da tela | Central de Notas, origem "Transportadora" |
| Receber as faturas de frete | SSW2658, para o endereço da tela | detalhe do CT-e, aba Totais |
| Rastrear com senha | senha de rastreamento do CNPJ | comprovante; andamento pela coleta |
| Cotar frete | domínio, usuário e senha | botão Cotar frete no orçamento |
| Pedir coleta | domínio, usuário e senha | nota de saída, bloco Entrega |
| Enviar as notas | domínio, usuário e senha; SSW2173 e SSW1864 | nota de saída, bloco Entrega |

Quem configura o envio é a transportadora, no SSW dela; a plataforma só fornece
o endereço. O rastreio da FL passou a tentar também pelo CT-e, sem configuração.

## Como funciona

- **Recebimento**: `POST /api/v1/transportadora-avisos/<token>/<ocorrencias|cte|faturas>`,
  sem login. O token é um por transportadora, começa pela empresa (a RLS precisa
  dela) e o banco guarda só o hash para achar e o valor cifrado para mostrar.
  Trocar o endereço derruba o anterior na hora. O log de erros não grava o token.
- **Resposta** no formato que o SSW lê. Falha responde 400, para a transportadora
  mandar de novo; o que já entrou não duplica. O cartão mostra o último
  recebimento de cada tipo e o motivo da falha.
- **Achar a nota**: pela chave; sem chave, por número e série, só entre notas dos
  últimos 120 dias da mesma transportadora e se houver uma só. Entrega própria e
  retirada são recusadas.
- **Situação pelo texto** da ocorrência, porque o código muda de transportadora
  para transportadora. O que não se reconhece vira "Ocorrência", para alguém olhar.
- **Aviso e consulta convivem**: a consulta periódica troca o que ela trouxe e
  mantém os avisos (`rastreio/eventos.ts`).
- **Coleta e envio** marcam a nota antes de chamar: dois cliques não pedem duas
  coletas. Recusa clara desmarca; resposta perdida mantém a marca e avisa, porque
  a transportadora pode ter recebido.
- **Cotação** não grava nada nem muda o orçamento. Parte do valor, do peso dos
  produtos (avisa quantos estão sem peso) e dos CEPs.
- **LGPD**: o documento de quem recebeu não é guardado. A foto do canhoto
  (`uploads/canhotos`) só abre com link assinado, dentro do sistema.

Sem tabela nova: colunas em `transportadoras`, `notas_saida` e
`documentos_recebidos` (migration `20261218090000_transportadora_integracao`).

## Conferido

- Testes automáticos de leitura, mescla dos eventos, cotação, coleta e envio.
- Simulação contra a API de dev, com transportadora e nota fictícias, já
  apagadas: ocorrência, agendamento, entrega com canhoto de 3 MB, reenvio,
  recusas e troca de endereço.
- A cotação real do SSW, com acesso fictício, entendeu o pedido e respondeu
  "DOMINIO INVALIDO". **Coleta e envio de notas nunca foram chamados**, porque
  têm efeito na transportadora.

## Falta

- Pedir a liberação às transportadoras e ligar recurso a recurso, começando pelas
  ocorrências de uma só. Na primeira de cada tipo, conferir o texto e os campos
  reais com a leitura (`ssw-avisos.ts`, `ssw-servicos.ts`).
- Conferência visual e publicação.
