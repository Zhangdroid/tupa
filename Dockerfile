FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN npm install --global pnpm@12.30.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY server ./server
COPY packages ./packages
COPY services ./services
COPY apps ./apps
COPY scripts/build.mjs scripts/build-web.mjs scripts/setup.mjs ./scripts/
COPY scripts/build/version.mjs scripts/build/web-app.ts ./scripts/build/
COPY scripts/ops/recovery-core.mjs scripts/ops/media-recovery.mjs ./scripts/ops/
COPY scripts/start/aws.mjs ./scripts/start/
RUN pnpm install --frozen-lockfile --ignore-scripts && node scripts/build.mjs && node scripts/build-web.mjs

FROM node:24-bookworm-slim
WORKDIR /app
ARG TUPA_FFMPEG=0
RUN if [ "$TUPA_FFMPEG" = "1" ]; then apt-get update && apt-get install -y --no-install-recommends ffmpeg && apt-get clean; fi
COPY --from=build /app/dist/ ./
COPY server/storage/migrations ./server/storage/migrations
RUN mkdir /data && chown node:node /data
USER node
ENV TUPA_DATA=/data TUPA_HOST=0.0.0.0
EXPOSE 8787
CMD ["node","server.mjs"]
