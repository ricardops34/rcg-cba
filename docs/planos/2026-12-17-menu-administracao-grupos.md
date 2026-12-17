# Menu de Administração em grupos

> **Status (17/12/2026):** etapa 1 implementada, falta conferência visual e
> publicar. Etapa 2 não iniciada.

Eram 21 itens soltos, na ordem em que foram criados. Aprovado pelo usuário:

| Grupo | Itens |
|---|---|
| Empresa e acessos | Grupo Econômico, Empresas, Usuários, Perfis, Acessos, Liberação de Suporte |
| Comunicação | E-mail, E-mails automáticos, SMS, WhatsApp, Comunicados |
| Integrações e IA | Integração, Agente IA, Geolocalização, Base da Receita |
| Sistema | Parâmetros, Estrutura de Menu, Feriados, Contas Bancárias, Backups |

## Etapa 1: menu

- Grupos em `MENU_GRUPOS` (`catalogo-sistema.ts`). Rotas e permissões iguais.
- "Resumo por e-mail" virou **E-mails automáticos**.
- **Campos do Cliente** foi para Cadastros. Passa a poder ser liberada a outros
  perfis; em base existente nenhum a recebe sozinho.
- Grupo não entra em plano: exigi-lo derrubaria as telas que o plano inclui.
- Perfis, Planos e Estrutura da empresa passaram a ler submenus (`achatarMenus`).
- Na produção: rodar `sincronizar-catalogo` depois do deploy.

## Etapa 2: telas

- Grupo Econômico como aba de Empresas, mantendo o endereço antigo.
- Link entre Agente IA e a aba Atendimento IA do WhatsApp.

## Não juntar

- Comunicados (mural, por perfil) e Recado para a equipe (mensagem à hierarquia).
- E-mail e E-mails automáticos: seriam 10 abas numa tela.
- Contas Bancárias fica em Administração: dado errado gera boleto impagável.
