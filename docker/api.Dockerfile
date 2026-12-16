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

# Dependências de produção, enxutas e divididas em partes. Três cuidados, todos
# pelo tempo de publicação (docs/runbook-operacao.md, "Tempo de publicação"):
# - nada da pasta prisma entra aqui: com ela, toda migration refazia e
#   REENVIAVA a camada inteira. O schema mínimo só baixa os executáveis;
# - cada parte vira uma camada pequena: numa rede ruim, um envio único de
#   130 MB cai, e a nova tentativa recomeça do zero;
# - data zerada nos arquivos: a parte que não mudou gera a mesma camada, mesmo
#   com o cache perdido, e não sobe de novo.
FROM base AS deps
ENV NODE_ENV=production
RUN --mount=type=secret,id=npm_ca,required=false \
  --mount=type=cache,id=rcgcba-pnpm-store-node20,target=/root/.local/share/pnpm/store,sharing=locked \
  if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
  pnpm install --frozen-lockfile --prod --filter @plataforma/api... \
  && mkdir -p apps/api/prisma \
  && printf 'generator client {\n provider = "prisma-client-js"\n}\ndatasource db {\n provider = "postgresql"\n url = env("DATABASE_URL")\n}\nmodel Vazio {\n id String @id\n}\n' > apps/api/prisma/schema.prisma \
  && pnpm --filter @plataforma/api exec prisma generate
# Fora: mapas e tipos (só servem para desenvolver), os motores de outros bancos
# e a libvips para glibc (a imagem é Alpine, que usa musl).
RUN cd node_modules/.pnpm \
  && find . -type f \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' \) -delete \
  && find ./@prisma+client@*/node_modules/@prisma/client/runtime -type f \( -name '*mysql*' -o -name '*sqlite*' -o -name '*sqlserver*' -o -name '*cockroachdb*' \) -delete \
  && rm -rf ./@img+sharp-linux-x64@* ./@img+sharp-libvips-linux-x64@* \
  && parte() { destino="/partes/$1/app/node_modules/.pnpm"; shift; mkdir -p "$destino"; for d in "$@"; do if [ -d "$d" ] && [ "$d" != node_modules ]; then mv "$d" "$destino/"; fi; done; } \
  && parte 1 @prisma+client@* \
  && parte 2 @prisma+* \
  && parte 3 prisma@* \
  && parte 4 effect@* typescript@* core-js@* fast-check@* \
  && parte 5 @* \
  && parte 6 [a-i]* \
  && parte 7 [j-m]* \
  && parte 8 [n-z]* \
  && mkdir -p /partes/resto/app/apps/api /partes/resto/app/packages/contracts \
  && cd /app && mv node_modules /partes/resto/app/ \
  && mv apps/api/node_modules /partes/resto/app/apps/api/ \
  && mv packages/contracts/node_modules /partes/resto/app/packages/contracts/ \
  && find /partes -exec touch -h -d @0 {} +

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=deps /partes/1/ /
COPY --from=deps /partes/2/ /
COPY --from=deps /partes/3/ /
COPY --from=deps /partes/4/ /
COPY --from=deps /partes/5/ /
COPY --from=deps /partes/6/ /
COPY --from=deps /partes/7/ /
COPY --from=deps /partes/8/ /
COPY --from=deps /partes/resto/ /
COPY apps/api/prisma/schema.prisma apps/api/prisma/schema.prisma
# O cliente do schema de verdade. O motor que o generate copia já está nas
# dependências: vira link, e mudança de schema sobe poucos MB.
RUN --mount=type=secret,id=npm_ca,required=false \
  if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
  pnpm --filter @plataforma/api exec prisma generate \
  && motor=$(ls /app/node_modules/.pnpm/@prisma+engines@*/node_modules/@prisma/engines/libquery_engine-*.node) \
  && cliente=$(ls -d /app/node_modules/.pnpm/@prisma+client@*/node_modules/.prisma/client) \
  && ln -sf "$motor" "$cliente/$(basename "$motor")" \
  && find "$cliente" -name '*.d.ts' -delete \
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
