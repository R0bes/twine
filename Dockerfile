# syntax=docker/dockerfile:1

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    TWINE_DATA=/data \
    TWINE_SESSIONS=1

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force && mkdir /data && chown node:node /data

COPY server ./server
COPY client ./client

USER node
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8787/health >/dev/null || exit 1

CMD ["node", "server/index.js"]
