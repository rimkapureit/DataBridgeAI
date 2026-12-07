# ─── DataBridge AI Backend ───────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund

COPY prisma ./prisma
RUN npx prisma generate

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ─── Production image ───────────────────────────────────────
FROM node:20-alpine

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3001

RUN apk add --no-cache openssl wget

COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

COPY prisma ./prisma
RUN npx prisma generate

COPY --from=builder /app/dist ./dist

# Uploads + SQLite data (persist via volume)
RUN mkdir -p /app/uploads /app/data

EXPOSE 3001

# Apply schema then start
CMD ["sh", "-c", "npx prisma db push --skip-generate && node dist/index.js"]
