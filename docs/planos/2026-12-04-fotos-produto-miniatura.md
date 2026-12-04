# Fotos de produto: padronização e miniatura

## Decisões do usuário (2026-12-04)

1. **Padronizar no envio.** Toda foto sai num quadrado de 1200×1200, em JPEG,
   com a foto inteira centralizada e fundo branco. Isso é feito no navegador,
   em `apps/web/src/lib/padronizar-foto.ts`.
2. **Miniatura gerada pela API.** Foi a opção A, entre três:
   - A: a API gera a miniatura (escolhida);
   - B: o navegador gera a miniatura;
   - C: o Next redimensiona na hora de exibir.

   A miniatura é um quadrado de 160 px com uns 10 kB, para a listagem e o PDF.
   A listagem carregava a foto inteira, entre 150 e 250 kB por linha.
3. **Botão para recriar as miniaturas das fotos existentes.**

## Como ficou

- A API usa a `sharp`, na mesma versão que o Next já usa (0.35.6). O binário
  para Alpine (`linuxmusl-x64`) já estava no lockfile.
- `apps/api/src/modules/produtos/produto-miniatura.ts`:
  - `gerarMiniaturaProduto` grava `<foto>-mini.jpg` ao lado da foto, em
    `uploads/produtos`;
  - `apagarArquivosDaFoto` remove a foto e a miniatura dela.
- A migration `20261204190000_produto_fotos_miniatura` cria a coluna
  `produto_fotos.miniaturaUrl`. Nula quer dizer que a miniatura ainda não foi
  gerada; nesse caso a tela usa a foto inteira.
- A miniatura é gerada em todo caminho de entrada:
  - upload pelo cadastro do produto;
  - importação em lote;
  - foto anexada pelo assistente (`setFotoDeArquivo` passa por `setFoto`).
- Remover a foto, ou uma foto pendente, apaga também a miniatura.
- Recriar: `POST /produto-fotos/miniaturas/recriar?cursor=`, com a permissão
  `produtos.importar`.
  - Cada chamada processa um lote de 100 fotos e devolve o cursor do próximo.
  - A tela Comercial > Produtos > Importar fotos tem o cartão "Miniaturas",
    com o botão e o progresso.
- A miniatura é usada:
  - na listagem de Comercial > Produtos;
  - na fila de fotos pendentes;
  - no PDF do orçamento.
- A galeria do produto continua com a foto inteira.

## Falta

- Conferência visual.
- Publicar. A migration entra sozinha com a imagem, e a `sharp` entra pelo
  lockfile.
- No container de dev da API, rodar o `pnpm install` descrito no runbook
  ("Dependência nova no container de dev da API").
