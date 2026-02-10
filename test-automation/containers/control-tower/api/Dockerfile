# Control Tower API Container
# Orchestration and observability API for test automation
FROM node:22-bookworm-slim

LABEL maintainer="moltbot"
LABEL description="Control Tower API for test automation orchestration"

# Install system dependencies
RUN apt-get update && apt-get install -y \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Install Node.js dependencies
COPY package.json ./
RUN npm install

# Copy API code
COPY src/ ./src/
COPY tsconfig.json ./

# Build TypeScript
RUN npm run build

# Environment variables
ENV NODE_ENV=production
ENV PORT=3000
ENV SHARED_DIR=/shared
ENV MONGODB_URI=mongodb://mongodb:27017/control-tower

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD curl -f http://localhost:3000/health || exit 1

# Expose API port
EXPOSE 3000

# Start the API server
CMD ["node", "dist/server.js"]
