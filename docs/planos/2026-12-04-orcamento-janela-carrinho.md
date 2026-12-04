# Orçamento em janela flutuante, minimizável no carrinho

Pedido de 2026-12-04: deixar o orçamento minimizável num ícone de carrinho,
parecido com o do WhatsApp, para o vendedor consultar outras telas no meio do
orçamento sem perder o que já digitou.

## Decisões do usuário (2026-12-04)

1. **Sempre na janela.** Novo, Editar e Copiar abrem o orçamento numa janela
   flutuante sobre a tela atual. Não existe mais página cheia de edição.
2. **Um orçamento por vez.** Se já houver um aberto com alterações não salvas,
   abrir outro pergunta se pode descartar o atual. Abrir o mesmo orçamento só
   traz a janela de volta.
3. **F5 ou fechar a aba avisam.** Com alteração não salva, o navegador pergunta
   antes de sair. Nada fica guardado no navegador.
4. **Semelhante ao ícone do WhatsApp.** Mesma moldura (`JanelaFlutuante`), com
   um carrinho na topbar e um botão redondo no canto quando a janela está
   minimizada.

## Como ficou

- `stores/orcamento-janela-store.ts` guarda o orçamento aberto, se a janela
  está minimizada, o número de itens e se há alteração não salva. É estado só
  do momento: nada é persistido.
- `components/crud/orcamento-janela.tsx`:
  - `OrcamentoJanela` é montada uma vez no shell (`app/(app)/layout.tsx`) e
    sobrevive à navegação.
  - `OrcamentoCarrinhoTopbar` mostra o carrinho na topbar, só com orçamento
    aberto. O número em cima é a quantidade de itens; o ponto âmbar indica
    alteração não salva. Clicar minimiza ou traz a janela de volta.
- Na janela, o hífen minimiza para o carrinho redondo no canto, que fica ao
  lado do ícone do assistente e não em cima dele. O X fecha; com alteração não
  salva, pergunta antes. Salvar e fechar e Cancelar, no formulário, fecham a
  janela.
- O formulário (`OrcamentoFormContent`) ganhou `onEstado`: avisa a quantidade
  de itens e se há alteração não salva. Contam o que a pessoa digita ou escolhe
  e a inclusão ou remoção de item; o preenchimento automático não conta.
  Salvar zera o aviso.
- Os endereços continuam valendo: `/crm/orcamentos/novo` (`?clienteId=`,
  `?lead=`) e `/crm/orcamentos/<id>` (`?copiar=1`, `?aba=`) abrem a janela com
  a listagem por baixo. Por isso os links do sino, da agenda, do lead e do
  assistente, e o tour do orçamento novo, continuam funcionando. Ao fechar a
  janela, o endereço volta para `/crm/orcamentos`.
- A listagem abre direto na janela, sem trocar de endereço.
- `OrcamentoSheet`, a cortina da Posição de Cliente, passou a só abrir a
  janela.
- As cortinas (`Sheet`) abrem não modais também com orçamento aberto, mesmo
  minimizado, para a janela e o carrinho continuarem clicáveis por cima delas.
- O painel de orçamento dentro do atendimento de WhatsApp
  (`comercial/atendimento`) continua como estava: é parte daquela tela.

## Carrinho sempre na barra (decisão do usuário, 2026-12-04)

Para quem tem `orcamentos.cadastrar`, o carrinho fica sempre na topbar.

- Sem orçamento aberto, o clique começa um orçamento novo, de qualquer tela.
- Com um aberto, o clique minimiza a janela ou a traz de volta.
- Sem a permissão, o carrinho só aparece com um orçamento aberto (por
  exemplo, aberto pelo link de um aviso).

## Falta

- Conferência visual (desktop e celular).
- Publicar.
