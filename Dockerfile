FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    PORT=8090 \
    HOST=0.0.0.0 \
    DATA_DIR=/app/data
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src
COPY public ./public

RUN mkdir -p /app/data && chown -R node:node /app
USER node

EXPOSE 8090
CMD ["node", "src/server.js"]
