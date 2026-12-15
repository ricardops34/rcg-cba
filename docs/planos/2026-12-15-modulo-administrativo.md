# Módulo Administrativo

Pedido do usuário (15/12/2026): "Entregas não é uma rotina para equipe de
vendas, crie um módulo Administrativo", com a aprovação de cadastro, a Central
de Notas, Fretes e as outras rotinas do perfil Administrativo. Depois: "todo o
módulo para Administradores, Gerentes, Diretores e Administrativo".

## Como ficou

- Menus, nesta ordem: Alterações de Cliente, Central de Notas, Notas de Entrada,
  Pedidos de Compra, Fornecedores, Transportadoras, Entregas, Fretes, Amarração
  de Produtos, Aniversariantes, TES, Naturezas, Centros de Custo.
- Ficam em Cadastros: Notas de Saída e Títulos a Receber (a equipe de vendas
  usa), clientes, produtos, preços e tabelas.
- Só Entregas mudou de rota (`/administrativo/entregas`, com redirecionamento) e
  Fretes nasceu em `/administrativo/fretes`. As demais mantêm o endereço.
- Permissões: `MODULO_ADMINISTRATIVO_PERMISSOES` em `catalogo-sistema.ts`.
  Vendedor e Supervisor perderam Entregas; o andamento da entrega dentro do
  orçamento não usa essa permissão e continua.
- Entregas segue a carteira de quem consulta; Fretes, Central e notas de entrada
  mostram a empresa inteira, inclusive ao Gerente.
- Plano e empresa que decidem por módulo herdam o que tinham em Cadastros.

- **Gerente aprova cadastro** (decisão do usuário, 15/12/2026): recebeu
  `clientes.aprovar`. Decide a fila dos clientes que alcança, e a edição dele
  grava direto. O registro é o de sempre: solicitação aprovada por ele mais o
  antes e depois de cada campo, na aba Histórico do cliente.

## Em aberto

- Falta conferência visual e publicar.

Migrations: `20261215233000_modulo_administrativo` e
`20261215235000_perm_modulo_administrativo_gerente`, aplicadas em dev.
