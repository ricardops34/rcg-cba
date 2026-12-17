# Menu de Administração em grupos

> **Status (17/12/2026):** etapas 1 e 2 implementadas; falta conferência
> visual e publicar.

Eram 21 itens soltos, na ordem em que foram criados. Aprovado pelo usuário:

| Grupo | Itens |
|---|---|
| Empresa e acessos | Empresas, Usuários, Perfis, Acessos, Liberação de Suporte |
| Comunicação | E-mail, SMS, WhatsApp, Comunicados |
| Integrações e IA | Integração, Agente IA, Geolocalização, Base da Receita |
| Sistema | Parâmetros, Estrutura de Menu, Feriados, Contas Bancárias, Backups |

## Etapa 1: menu

- Grupos em `MENU_GRUPOS` (`catalogo-sistema.ts`). Rotas e permissões iguais.
- "Resumo por e-mail" virou a aba **Envios automáticos** da tela de **E-mail**
  (`?aba=automaticos`), ao lado de **Configuração**. A rotina `resumo-email` segue
  a mesma, com as permissões; a migration `20261218100000_email_tela_unica` a
  muda de menu e de nome. `/admin/resumo-email` redireciona.
- **Campos do Cliente** foi para Cadastros. Passa a poder ser liberada a outros
  perfis; em base existente nenhum a recebe sozinho.
- Grupo não entra em plano: exigi-lo derrubaria as telas que o plano inclui.
- Perfis, Planos e Estrutura da empresa passaram a ler submenus (`achatarMenus`).
- Na produção: rodar `sincronizar-catalogo` depois do deploy.

## Etapa 2: telas

- Grupo Econômico virou aba de Empresas (`?aba=grupo`). A rotina segue a mesma; a
  migration `20261218110000_grupo_economico_aba_empresas` a muda de menu.
  `/admin/grupo-economico` redireciona.
- Link nos dois sentidos entre Agente IA e a aba Atendimento IA do WhatsApp.

## Não juntar

- Comunicados (mural, por perfil) e Recado para a equipe (mensagem à hierarquia).
- Contas Bancárias fica em Administração: dado errado gera boleto impagável.
