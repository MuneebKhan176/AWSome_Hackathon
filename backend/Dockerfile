FROM node:22-bookworm-slim

WORKDIR /app

# Install only production dependencies for the backend and shared database workspace.
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json
COPY Database/package.json ./Database/package.json
RUN npm ci --omit=dev

# Copy runtime source. Environment files and RDS certificates are excluded by .dockerignore.
COPY backend ./backend
COPY Database ./Database

ENV NODE_ENV=production
ENV PORT=5000

EXPOSE 5000

CMD ["node", "backend/server.js"]
