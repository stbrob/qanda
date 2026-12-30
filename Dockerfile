FROM node:26.13.0-alpine
LABEL org.opencontainers.image.source="https://github.com/stbrob/qanda" \
      org.opencontainers.image.description="Open source question and answer plug-in for PowerPoint" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /app
COPY package.json LICENSE THIRD_PARTY.md ./
COPY server ./server
COPY public ./public
RUN mkdir /data && chown node:node /data
USER node
ENV NODE_ENV=production DATA_DIR=/data PORT=8080
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/health || exit 1
CMD ["node", "server/main.ts"]
