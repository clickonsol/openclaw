# Generic Test Runner Container
# Playwright-based E2E testing with human-like test execution
FROM mcr.microsoft.com/playwright:v1.58.1-jammy

LABEL maintainer="moltbot"
LABEL description="Generic E2E Test Runner with Playwright"

# Set working directory
WORKDIR /app

# Install additional dependencies
RUN apt-get update && apt-get install -y \
    curl \
    jq \
    && rm -rf /var/lib/apt/lists/*

# Install Node.js dependencies
COPY package.json ./
RUN npm install

# Copy runner code
COPY src/ ./src/
COPY tsconfig.json ./

# Build TypeScript
RUN npm run build

# Create directories for shared volumes
RUN mkdir -p /shared/runs /shared/approvals /shared/agents /shared/inbox /shared/logs

# Environment variables
ENV NODE_ENV=production
ENV AGENT_ID=test-runner-001
ENV SHARED_DIR=/shared
ENV SOURCE_DIR=/source
ENV TARGET_URL=http://host.docker.internal:3000

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD curl -f http://localhost:3001/health || exit 1

# Expose status API port
EXPOSE 3001

# Start the test runner
CMD ["node", "dist/runner.js"]
