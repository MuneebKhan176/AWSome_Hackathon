FROM node:22-bookworm-slim

WORKDIR /app

# Install the locked dependencies for the backend and database migration workspace.
# The frontend is built by its own image and is not needed in this container.
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json
COPY Database/package.json ./Database/package.json
RUN npm ci --omit=dev --workspace=backend --workspace=database --include-workspace-root=false

# Runtime source only. Secrets and the RDS CA bundle are supplied at runtime.
COPY backend ./backend
COPY Database ./Database
# The isolated B2B messaging module is loaded by the API at runtime.
COPY ["Live Chat", "./Live Chat"]

ENV NODE_ENV=production
ENV PORT=5000

EXPOSE 5000

CMD ["node", "backend/server.js"]
