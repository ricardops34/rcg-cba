# Movimento e acabamento visual

Pedido do usuário em 2026-12-14: analisar <https://transitions.dev> e
<https://reactbits.dev> para melhorar o visual. **Situação: análise feita;
aguardando o usuário escolher o que entra.**

## Os dois sites

| | transitions.dev | React Bits |
|---|---|---|
| O que é | transições curtas de interface (janela, aba, aviso, número, erro) | componentes e fundos animados, de efeito |
| Técnica | CSS, com pouco JavaScript | depende do componente; não conferido um a um |
| Licença | parte gratuita MIT; parte Pro paga | MIT + Commons Clause: pode usar no produto, não pode vender os componentes |
| Movimento reduzido | respeita a preferência do sistema | sem declaração encontrada |
| Serve para | o sistema inteiro | login e telas de apresentação |

## Recomendação

Base no **transitions.dev**, escrito por nós em CSS no `globals.css` e nos
componentes de `components/ui` — muda em todas as telas sem tocar nelas e sem
biblioteca nova. Do React Bits, no máximo um efeito discreto no login. Nada de
cursor animado, fundo 3D ou texto com efeito nas telas de trabalho: pesam em
computador simples e cansam quem usa o dia todo.

1. **Base:** cortina lateral, janela, menu, aba (marcador que desliza) e aviso,
   com os mesmos tempos em todo lugar.
2. **Retorno das ações:** botão de salvar vira confirmação, campo com erro
   treme de leve, contador do sino pulsa ao chegar aviso novo.
3. **Carregamento:** o esqueleto dá lugar ao conteúdo com transição.
4. **Números dos painéis:** contam até o valor ao abrir e ao trocar o filtro.
5. **Trilha de entrega:** a linha se preenche até a etapa atual.
6. **Login:** fundo discreto com a cor do cliente.

Cuidados: até 200–300 ms; só `transform` e `opacity`; nada de animar linha de
tabela grande. Movimento reduzido: hoje os gráficos ignoram a preferência de
propósito (ver `globals.css`); decidir se o resto segue igual.
