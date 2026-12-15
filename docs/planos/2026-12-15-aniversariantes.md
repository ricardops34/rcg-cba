# Cadastro de Aniversariantes

Pedido do usuário (15/12/2026): lembrar também os funcionários que não usam o
sistema, com **tabela própria** (autorizada), ligada a vendedor e/ou usuário,
"para manter somente em um lugar a informação". **E-mail de parabéns só para
usuários do sistema.**

## Como ficou

- Tabela `aniversariantes`: dia, mês, setor e um vínculo só — usuário **ou**
  vendedor sem usuário — ou nenhum (aí guarda o nome). Vendedor com usuário é
  achado pelo usuário, e por isso um registro vale em todas as empresas do grupo.
- O ano só existe quando a pessoa informou a data completa (perfil, primeiro
  acesso, cadastro). Não sai na tela nem no cartão.
- Usuário, vendedor, perfil, primeiro acesso, carga do ERP, e-mail de
  aniversário, assistente e WhatsApp leem e gravam nela
  (`apps/api/src/common/usuarios/aniversario.ts`).
- **ERP:** vale para o vendedor sem usuário. A data de quem tem usuário é a que
  a pessoa informou; o ERP só completa a que falta, e vazio não apaga.
- **Tela** Administrativo > Aniversariantes, para administradores, Diretor e
  Administrativo, com importação por planilha (Nome, Data, Setor). Nome igual ao
  de um usuário ou vendedor já entra ligado; quem tem data não muda.
- Sem vínculo, aparece só no cartão da tela inicial. Não se guarda e-mail, CPF
  nem telefone.
- Aniversário de quem usa o sistema não se exclui (seria pedido de novo no
  acesso); os demais são apagados de vez.

## Andamento

- Migration `20261215230000_aniversariantes` aplicada em dev: 12 datas migradas.
- `usuarios.dataNascimento` e `vendedores.dataNascimento` continuam na base, sem
  uso. Falta a migration que as apaga, depois de conferida a produção.
- Falta conferência visual e publicar.
