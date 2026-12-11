FROM node:22-bookworm-slim
WORKDIR /app
COPY support-agent/package.json ./package.json
RUN npm install --omit=dev --no-audit --no-fund
COPY support-agent/server.js ./server.js
COPY support-agent/agent.js ./agent.js
COPY support-agent/knowledge.js ./knowledge.js
COPY support-agent/pdf.js ./pdf.js
RUN mkdir -p /app/Database
ENV NODE_ENV=production
ENV PORT=7100
EXPOSE 7100
CMD ["node", "server.js"]
