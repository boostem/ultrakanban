# Build the web client
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
# Only what `npm run build` reads (tsc -b and vite), so changes elsewhere (scripts/, docs/, deploy/) reuse this layer.
# A new root config the build reads must be added here.
COPY index.html vite.config.ts tsconfig*.json ./
COPY public ./public
COPY shared ./shared
COPY server ./server
COPY src ./src
RUN npm run build

# Runtime: Node runs the TypeScript server directly, so only the server's dependencies are installed
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4317
# git, for boards with a local repository (server/local-git.ts). It trusts repositories whoever owns them: they are the
# host's, mounted in, and their owner needn't be node's uid, which git would otherwise refuse as "dubious ownership".
RUN apk add --no-cache git && git config --system --add safe.directory '*'
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY shared ./shared
COPY docs/API.md ./docs/API.md
COPY --from=build /app/dist ./dist
RUN mkdir -p data && chown -R node:node /app
# The commit it is built from (the updater passes it), so the app can tell when it runs an older build than the checkout
ARG ULTRAKANBAN_COMMIT=
ENV ULTRAKANBAN_COMMIT=$ULTRAKANBAN_COMMIT
USER node
EXPOSE 4317
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:4317/api > /dev/null || exit 1
CMD ["node", "--experimental-strip-types", "--disable-warning=ExperimentalWarning", "server/index.ts"]
