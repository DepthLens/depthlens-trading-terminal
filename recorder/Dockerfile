# Deployable from this folder alone (Railway: Root Directory = recorder).
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 8080
# SIGTERM is handled: open hours are flushed to R2 before exit.
STOPSIGNAL SIGTERM
CMD ["node", "dist/index.js"]
