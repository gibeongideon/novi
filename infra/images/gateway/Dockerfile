# @novi/gateway, with the built web app it serves (D-27: one origin per tenant).
# Built from the monorepo root: docker build -f infra/images/gateway/Dockerfile .
FROM node:20-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm --filter "@novi/gateway..." --filter "@novi/web..." build \
 && pnpm --filter @novi/gateway deploy --prod /out \
 && cp -r apps/web/dist /out/web

FROM node:20-alpine
# HOST: listen on the container's interface; WEB_DIST: the app the gateway serves
ENV NODE_ENV=production HOST=0.0.0.0 WEB_DIST=/app/web
WORKDIR /app
COPY --from=build /out .
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --retries=6 CMD wget -qO- http://127.0.0.1:4000/healthz >/dev/null || exit 1
CMD ["node", "dist/index.js"]
