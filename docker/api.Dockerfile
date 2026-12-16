# Imagem de PRODUÇÃO da API (NestJS). Build em duas etapas: compila tudo e o
# runtime fica só com deps de produção + dist. O código vai DENTRO da imagem
# (diferente do api.Dockerfile.dev, que usa bind mount + hot reload).
#
# Contexto de build: a RAIZ do repositório.
#   docker build -f docker/api.Dockerfile -t rcgcba-api .
#
# No boot o container aplica as migrations pendentes (prisma migrate deploy)
# antes de subir — por isso `prisma` é dependência de produção no package.json.

FROM node:24-alpine AS base
RUN --mount=type=secret,id=npm_ca,required=false \
  if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
  npm install -g pnpm@10.0.0
WORKDIR /app
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/

FROM base AS build
RUN --mount=type=secret,id=npm_ca,required=false \
  --mount=type=cache,id=rcgcba-pnpm-store-node20,target=/root/.local/share/pnpm/store,sharing=locked \
  if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
  pnpm install --frozen-lockfile --filter @plataforma/api...
COPY packages/config packages/config
COPY packages/contracts packages/contracts
COPY apps/api apps/api
RUN --mount=type=secret,id=npm_ca,required=false \
  if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
  pnpm --filter @plataforma/contracts build \
  && pnpm --filter @plataforma/api prisma:generate \
  && pnpm --filter @plataforma/api build \
  && pnpm --filter @plataforma/api exec tsc -p prisma/tsconfig.scripts.json

FROM base AS runtime
ENV NODE_ENV=production
# A ordem importa para o tempo de publicação: as dependências (~500 MB) ficam
# numa camada que só depende do package.json e do lockfile. Com a pasta prisma
# copiada antes delas, toda migration refazia e REENVIAVA a camada inteira.
# O generate com um schema mínimo só baixa os executáveis do Prisma (~80 MB)
# para esta camada; o de verdade vem na seguinte, que é pequena.
RUN --mount=type=secret,id=npm_ca,required=false \
  --mount=type=cache,id=rcgcba-pnpm-store-node20,target=/root/.local/share/pnpm/store,sharing=locked \
  if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
  pnpm install --frozen-lockfile --prod --filter @plataforma/api... \
  && mkdir -p apps/api/prisma \
  && printf 'generator client {\n provider = "prisma-client-js"\n}\ndatasource db {\n provider = "postgresql"\n url = env("DATABASE_URL")\n}\nmodel Vazio {\n id String @id\n}\n' > apps/api/prisma/schema.prisma \
  && pnpm --filter @plataforma/api exec prisma generate \
  && rm -rf /root/.cache /root/.npm
COPY apps/api/prisma/schema.prisma apps/api/prisma/schema.prisma
RUN --mount=type=secret,id=npm_ca,required=false \
  if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
  pnpm --filter @plataforma/api exec prisma generate \
  && rm -rf /root/.cache /root/.npm
COPY apps/api/prisma apps/api/prisma
COPY --from=build /app/packages/contracts/dist packages/contracts/dist
COPY --from=build /app/apps/api/dist apps/api/dist
# Scripts de seed/importação (apps/api/prisma/*.ts) já compilados pra JS puro
# — dá pra rodar com "node prisma/dist/seed-base.js" num serviço avulso na
# mesma stack, sem precisar de imagem/stack separada. Os import-*.js também
# rodam aqui: mysql2 e bcryptjs são dependências de produção. Passe um
# DATABASE_URL com a role DONA (não plataforma_app): os scripts rodam fora do
# Nest e setam o tenant na mão, então precisam contornar a RLS.
COPY --from=build /app/apps/api/prisma/dist apps/api/prisma/dist
# Avatares corporativos: o web os serve à tela, e a API lê os mesmos arquivos
# para aplicar a foto do perfil no WhatsApp (whatsapp/foto-perfil-whatsapp.ts).
# Mesmo caminho relativo do repositório, para dev e produção lerem igual.
COPY apps/web/public/avatares-padrao apps/web/public/avatares-padrao
WORKDIR /app/apps/api
EXPOSE 3001
# As migrations precisam da role DONA; a API, de plataforma_app (sem ela a RLS
# não vale). MIGRATION_DATABASE_URL separa as duas; sem ela, migra com a
# DATABASE_URL, como antes — o que só funciona se esta for a dona.
CMD ["sh", "-c", "DATABASE_URL=\"${MIGRATION_DATABASE_URL:-$DATABASE_URL}\" pnpm exec prisma migrate deploy && node dist/main.js"]
