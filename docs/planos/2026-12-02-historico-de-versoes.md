# Versão visível e histórico de versões

Estado: **implementado em 02/12/2026, sem publicar e sem conferência visual.**

## Decisões do usuário (02/12/2026)

- Versão = tag da imagem gerada pelo `publish.ps1` (`yyyy.MM.dd-HHmm`), a mesma
  do rollback. Antes era `1.0` fixo.
- Histórico em **linha do tempo, só com o que já foi publicado** — nada de
  planejado/em desenvolvimento (os planos apareceriam para todos os clientes).
- **Todos os usuários veem todas as notas** (sem filtro por permissão).
- Aviso de versão nova: **selo discreto** — ponto no avatar e "Novidades" no
  menu da conta até a pessoa abrir o histórico (guardado no navegador).
- Retroativo: **só o pacote atual** (o que entrou depois da tag 2026.12.02-1505).

## Como funciona

- Notas em `apps/web/src/lib/historico-versoes.ts`: tipo (novidade, melhoria,
  correção), módulo e texto para o usuário final, sem nome de cliente/ERP/marca.
- A cada entrega, a nota entra no bloco `versao: "a-publicar"` do topo, junto
  com o commit da entrega.
- O `publish.ps1` carimba o bloco com a tag antes do build e faz o commit
  `Notas da versao <tag>` quando a publicação termina (ver runbook,
  "Publicar imagens").
- Telas: Ajuda > Histórico de versões (`/ajuda/versoes`, filtro por tipo,
  versão em uso destacada); link pela versão no menu da conta e em Ajuda > Sobre.

## Pendente

- Conferência visual (menu da conta, selo, linha do tempo em claro/escuro).
- Publicar (primeiro publish já carimba as três notas atuais).
