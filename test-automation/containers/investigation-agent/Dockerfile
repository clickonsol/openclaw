# Investigation Agent Container
# AI-powered test failure analysis with CLI integration
FROM node:22-bookworm

LABEL maintainer="moltbot"
LABEL description="Investigation Agent for analyzing test failures"

# Install system dependencies
RUN apt-get update && apt-get install -y \
    curl \
    jq \
    git \
    python3 \
    python3-pip \
    && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Install Node.js dependencies
COPY package.json ./
RUN npm install

# Copy agent code
COPY src/ ./src/
COPY tsconfig.json ./

# Build TypeScript
RUN npm run build

# Create directories for shared volumes
RUN mkdir -p /shared/runs /shared/approvals /shared/agents /shared/inbox /shared/logs

# Environment variables
ENV NODE_ENV=production
ENV AGENT_ID=investigation-agent-001
ENV SHARED_DIR=/shared
ENV SOURCE_DIR=/source
ENV OPENAI_API_KEY=
ENV ANTHROPIC_API_KEY=

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD curl -f http://localhost:3002/health || exit 1

# Expose status API port
EXPOSE 3002

# Start the investigation agent
CMD ["node", "dist/agent.js"]
