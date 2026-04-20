FROM node:20-slim AS base
WORKDIR /app
COPY package*.json ./
RUN npm install --production=false
COPY . .
ENV PORT=3000
ENV NODE_ENV=production
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:${PORT}/api/healthz || exit 1
CMD ["node", "src/server.js"]
