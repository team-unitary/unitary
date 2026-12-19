# Unitary backend (API + background workers). Built by `wrangler deploy` from ./app (see bundle.ts).
FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY app/ ./
WORKDIR /app/backend
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
EXPOSE 8080
USER node
CMD ["node", "src/index.ts"]
