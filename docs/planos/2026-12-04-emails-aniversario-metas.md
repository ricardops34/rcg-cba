# E-mails automáticos: aniversário e acompanhamento de metas

Pedido de 2026-12-04:

- e-mail de felicitação de aniversário, enviado sempre na manhã do aniversário;
- e-mail de acompanhamento do cumprimento de metas, no meio do mês e diário na
  última semana, sempre às 08:00.

## Decisões do usuário (2026-12-04)

1. **Aniversário: todo usuário ativo com a data informada** (revisto em
   2026-12-06; antes eram só vendedor, supervisor e gerente). A data vem do
   cadastro de Vendedores e, sem ela, do usuário. Vale no e-mail e no quadro
   "Próximos aniversários", **uma vez por pessoa**. Clientes não recebem; o
   perfil de suporte da plataforma também não.
2. **Metas: vendedor e supervisão.** O vendedor recebe a própria meta;
   supervisor e gerente recebem a equipe abaixo deles (total e linha de cada
   vendedor).
3. **Calendário das metas:** dia 15 (ou o dia útil seguinte, se cair em fim de
   semana ou feriado) e um por dia nos **5 últimos dias úteis** do mês, às
   08:00. Dia útil = calendário de feriados da empresa.
4. **Configuração em Administração > Resumo por e-mail**, com prévia, teste e
   histórico, aproveitando o que existe.

## Como fica

- Os dois e-mails usam a mesma máquina do resumo: SMTP da empresa, varredura a
  cada 15 minutos e o histórico `resumo_email_envios`, que impede envio em
  dobro pela chave (pessoa + público + período). Chaves próprias, sem migration:
  - aniversário: `A2026` (uma vez por ano por pessoa);
  - metas: `MT2026-12-15` (uma por dia de envio).
- Ligam e desligam **independentes** do resumo (cada um tem o seu "ativo").
- Parâmetros novos (Administração > Parâmetros também os mostra):
  `RESUMO_ANIV_ATIVO`, `RESUMO_ANIV_HORA` (08:00), `RESUMO_ANIV_MENSAGEM`,
  `RESUMO_METAS_ATIVO`, `RESUMO_METAS_HORA` (08:00), `RESUMO_METAS_DIA_MEIO`
  (15), `RESUMO_METAS_DIAS_FINAIS` (5).
- Aniversário em 29/02 é lembrado em 28/02 nos anos que não são bissextos.
- Destinatários: os mesmos do resumo (vendedor com usuário vinculado, ativo,
  não desligado). Vendedor sem usuário não recebe.
- Conteúdo das metas: realizado × meta do mês até ontem, quanto falta, dias
  úteis que restam e quanto vender por dia útil para fechar; na equipe, a linha
  de cada vendedor. Só números internos, nenhum dado de cliente (LGPD).
- Sem links no e-mail (decisão de 03/12/2026), como o resumo.

## Implementado (2026-12-04)

- Contrato: `packages/contracts/src/resumo-email.ts` (`aniversario`, `metas`,
  `tipo` na prévia/teste/histórico, `proximos.metas`, `aniversariantes`).
- API, em `apps/api/src/modules/resumo-email/`:
  - config: parâmetros, `diasDasMetas`, `diasUteisRestantes`,
    `ehAniversario`, `metasDevido`, `proximoMetas`; `Destinatario.aniversario`
    ("MM-DD" de `Vendedor.dataNascimento`);
  - montagem: `montarAniversario` (`{nome}` vira o primeiro nome) e
    `montarMetas` (`dashboardGerencial` do mês; ritmo esperado pela fração
    dos dias úteis já passados);
  - envio: as três varreduras independentes; o tipo do histórico sai da chave
    do período (`tipoDoPeriodo`); teste com chave `teste:<tipo>:<iso>`.
- Migration `20261204210000_emails_aniversario_metas` (só parâmetros,
  desligados) e o espelho no `seed-base.ts`. Aplicada em dev.
- Tela: cartões Aniversário e Acompanhamento de metas na Configuração; seletor
  de e-mail na prévia/teste; coluna E-mail no histórico.
- Testes: datas das metas (dezembro com Natal, dia 15 em domingo), hora,
  29/02, próximos aniversários, tipo pelo período, montagem dos dois e-mails.

## Revisão de 2026-12-06: todos os usuários ativos

- `ResumoEmailConfigService.aniversariantes`: os destinatários do resumo com
  data (público de lá) + os outros usuários ativos da empresa com
  `dataNascimento` (público novo `usuario`, só do aniversário), um por pessoa;
  fora `administraPlataforma`.
- Contrato: `RESUMO_DESTINOS`/`ResumoDestino` (prévia, teste e histórico) e
  `ResumoEmailEstado.aniversario` (a lista do seletor quando o tipo é Aniversário).
- Diretoria e quem tem vendedor também usam a data do usuário quando o cadastro
  de Vendedores está sem ela.

## Falta

- Conferência visual da tela e das prévias com dados reais.
- Publicar; depois, ligar em cada empresa (nascem desligados).
