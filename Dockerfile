FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json ./
COPY package-lock.json ./
COPY server/package.json ./server/
COPY server/package-lock.json ./server/
COPY client/package.json ./client/
COPY client/package-lock.json ./client/

RUN npm ci && npm --prefix server ci && npm --prefix client ci

COPY server ./server
COPY client ./client

RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

COPY package.json ./
COPY server/package.json ./server/
COPY server/package-lock.json ./server/
RUN npm --prefix server ci --omit=dev

COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist

EXPOSE 8080
CMD ["node", "server/dist/index.js"]
