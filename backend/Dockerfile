FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY sql ./sql
COPY scripts ./scripts

EXPOSE 5000

CMD ["sh", "-c", "node scripts/initDb.js --seed-if-empty && node src/server.js"]
