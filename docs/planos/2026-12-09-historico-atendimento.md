# Registrar histórico de atendimento na Posição de Cliente

Pedido do usuário (2026-12-09): na aba de atendimento da Posição de Cliente, uma
forma de registrar um atendimento do tipo "Histórico de atendimento": o vendedor
escreve uma observação, que fica salva nos atendimentos do cliente com data,
hora, quem fez e o texto. Tipos: Reclamação, Observação, Não atendimento e Outros.
Depois: "tem que atender bem no computador e no celular, seguindo os padrões de
tela do sistema".

## Como foi feito
- Guardado como **atividade** (o histórico do cliente já é a lista de atividades):
  tipo novo `historico` em `TipoAtividade` e coluna `classificacao`
  (`ClassificacaoHistorico`: reclamacao, observacao, nao_atendimento, outros).
  Migration `20261209200000_historico_atendimento`.
- `POST /atividades/historico` (`atividades.cadastrar`, que o vendedor já tem):
  nasce concluída, título = rótulo do tipo, descrição = observação. Fica na
  agenda do dono da carteira; quem registrou, se for outro vendedor, vai em
  `vendedorAtendimentoId`. Cliente sem vendedor: agenda de quem registrou.
- A listagem de atividades passa a trazer `autorNome` (quem criou).
- Tela: aba "Histórico de atendimento", botão **Registrar atendimento** abre
  janela (padrão de formulário: Cancelar/Salvar no rodapé). No celular a janela
  ocupa a largura, o botão fica em largura total e os botões do rodapé
  empilham. Na lista, o registro mostra o texto, o tipo (Reclamação em
  vermelho) e "por <nome>", com data e hora.
- Em CRM › Atividades o tipo aparece no filtro. Não entra no formulário de
  nova atividade (registra-se pela Posição de Cliente).

## Pendências
- Conferência visual (computador e celular) e publicar.
- Não pedido: editar/excluir o registro pela aba (hoje só por CRM › Atividades).
