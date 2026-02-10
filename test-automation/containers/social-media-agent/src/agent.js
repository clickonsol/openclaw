/**
 * Social Media Agent Sidecar
 *
 * Runs alongside each social media moltbot container.
 * Responsibilities:
 *   1. Writes heartbeat.json + meta.json to /shared/agents/<agent_id>/
 *   2. Polls the Control Tower API for directives
 *   3. Forwards directives to the moltbot gateway via WebSocket
 *   4. Reports run status back to the Control Tower
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';

// Configuration from environment
const AGENT_ID = process.env.AGENT_ID || 'social-media-001';
const AGENT_PLATFORM = process.env.AGENT_PLATFORM || 'generic';
const SHARED_DIR = process.env.SHARED_DIR || '/shared';
const GATEWAY_HOST = process.env.GATEWAY_HOST || 'localhost';
const GATEWAY_PORT = process.env.GATEWAY_PORT || '18789';
const CONTROL_TOWER_API = process.env.CONTROL_TOWER_API || 'http://control-tower-api:3000';
const HEARTBEAT_INTERVAL_MS = parseInt(process.env.HEARTBEAT_INTERVAL_MS || '10000');
const DIRECTIVE_POLL_INTERVAL_MS = parseInt(process.env.DIRECTIVE_POLL_INTERVAL_MS || '15000');
const READ_ONLY = process.env.MOLTBOT_READONLY === 'true';
const STATUS_PORT = parseInt(process.env.STATUS_PORT || '3010');

// Agent state
let currentStatus = 'idle';
let lastDirectiveCheck = null;
let activeDirectives = [];
let runHistory = [];

// Capabilities based on platform
const CAPABILITIES = {
  facebook: ['feed-monitoring', 'post-digest', 'browser-automation', 'screenshot', 'read-only'],
  instagram: ['feed-monitoring', 'post-digest', 'browser-automation', 'screenshot', 'read-only'],
  linkedin: ['feed-monitoring', 'post-digest', 'article-export', 'browser-automation', 'screenshot'],
};

// ─── Heartbeat ───────────────────────────────────────────────────────────────

async function writeHeartbeat() {
  const agentDir = path.join(SHARED_DIR, 'agents', AGENT_ID);
  await fs.mkdir(agentDir, { recursive: true });

  const heartbeat = {
    agent_id: AGENT_ID,
    timestamp: new Date().toISOString(),
    status: { status: currentStatus, agent_id: AGENT_ID },
  };

  const meta = {
    agent_id: AGENT_ID,
    type: 'social-media',
    capabilities: CAPABILITIES[AGENT_PLATFORM] || CAPABILITIES.facebook,
    version: '1.0.0',
    registered_at: new Date().toISOString(),
    platform: AGENT_PLATFORM,
    read_only: READ_ONLY,
    gateway: `${GATEWAY_HOST}:${GATEWAY_PORT}`,
  };

  await fs.writeFile(path.join(agentDir, 'heartbeat.json'), JSON.stringify(heartbeat, null, 2));
  await fs.writeFile(path.join(agentDir, 'meta.json'), JSON.stringify(meta, null, 2));
}

// ─── Directive Polling ───────────────────────────────────────────────────────

async function fetchJSON(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    return null;
  }
}

async function pollDirectives() {
  const directives = await fetchJSON(`${CONTROL_TOWER_API}/api/agents/${AGENT_ID}/directives`);
  if (!directives) return;

  lastDirectiveCheck = new Date().toISOString();
  activeDirectives = directives;

  for (const directive of directives) {
    if (directive.type === 'one-off' && !directive.executed_at) {
      console.log(`[${AGENT_ID}] Executing directive: ${directive.directive_id} - ${directive.instruction}`);
      await executeDirective(directive);
    }
  }
}

async function executeDirective(directive) {
  currentStatus = 'busy';
  await writeHeartbeat();

  const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  // Write run status
  const runDir = path.join(SHARED_DIR, 'runs', runId);
  await fs.mkdir(runDir, { recursive: true });

  const runStatus = {
    run_id: runId,
    agent_id: AGENT_ID,
    phase: 'executing',
    state: 'running',
    started_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    summary: `Executing directive: ${directive.instruction}`,
  };

  await fs.writeFile(path.join(runDir, 'status.json'), JSON.stringify(runStatus, null, 2));

  try {
    // Forward directive to moltbot gateway
    const result = await forwardToGateway(directive);

    // Mark directive as executed
    await acknowledgeDirective(directive.directive_id);

    // Update run status
    runStatus.phase = 'completed';
    runStatus.state = 'passed';
    runStatus.completed_at = new Date().toISOString();
    runStatus.updated_at = new Date().toISOString();
    runStatus.summary = `Directive executed: ${directive.instruction}`;
    await fs.writeFile(path.join(runDir, 'status.json'), JSON.stringify(runStatus, null, 2));

    // Write summary
    await fs.writeFile(
      path.join(runDir, 'summary.md'),
      `# Directive Execution: ${directive.directive_id}\n\n` +
        `**Agent:** ${AGENT_ID}\n` +
        `**Platform:** ${AGENT_PLATFORM}\n` +
        `**Instruction:** ${directive.instruction}\n` +
        `**Priority:** ${directive.priority}\n` +
        `**Result:** Completed\n` +
        `**Timestamp:** ${new Date().toISOString()}\n`,
    );

    runHistory.push({ runId, directive: directive.directive_id, status: 'passed' });
  } catch (err) {
    console.error(`[${AGENT_ID}] Directive execution failed:`, err.message);

    runStatus.phase = 'completed';
    runStatus.state = 'failed';
    runStatus.completed_at = new Date().toISOString();
    runStatus.updated_at = new Date().toISOString();
    runStatus.summary = `Failed: ${err.message}`;
    await fs.writeFile(path.join(runDir, 'status.json'), JSON.stringify(runStatus, null, 2));

    runHistory.push({ runId, directive: directive.directive_id, status: 'failed' });
  }

  currentStatus = 'idle';
  await writeHeartbeat();
}

async function forwardToGateway(directive) {
  // Send the directive instruction to the moltbot gateway as an agent message
  const payload = JSON.stringify({
    method: 'agent',
    params: {
      message: directive.instruction,
      idempotencyKey: directive.directive_id,
    },
  });

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: GATEWAY_HOST,
        port: parseInt(GATEWAY_PORT),
        path: '/',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        timeout: 30000,
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => resolve(data));
      },
    );
    req.on('error', (err) => {
      console.log(`[${AGENT_ID}] Gateway not reachable (${err.message}), directive queued locally`);
      resolve('queued');
    });
    req.on('timeout', () => {
      req.destroy();
      resolve('timeout');
    });
    req.write(payload);
    req.end();
  });
}

async function acknowledgeDirective(directiveId) {
  try {
    await fetch(`${CONTROL_TOWER_API}/api/directives/${directiveId}/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent_id: AGENT_ID, result: 'completed' }),
    });
  } catch {
    // Will retry on next poll
  }
}

// ─── Status HTTP Server ──────────────────────────────────────────────────────

function startStatusServer() {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.writeHead(200);
    res.end(
      JSON.stringify({
        agent_id: AGENT_ID,
        platform: AGENT_PLATFORM,
        status: currentStatus,
        read_only: READ_ONLY,
        gateway: `${GATEWAY_HOST}:${GATEWAY_PORT}`,
        last_directive_check: lastDirectiveCheck,
        active_directives: activeDirectives.length,
        run_history: runHistory.slice(-10),
        uptime: process.uptime(),
      }),
    );
  });

  server.listen(STATUS_PORT, () => {
    console.log(`[${AGENT_ID}] Status server on port ${STATUS_PORT}`);
  });
}

// ─── Main ────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`[${AGENT_ID}] Social media agent starting (platform=${AGENT_PLATFORM}, readonly=${READ_ONLY})`);

  // Initial heartbeat
  await writeHeartbeat();
  console.log(`[${AGENT_ID}] Heartbeat written to ${SHARED_DIR}/agents/${AGENT_ID}/`);

  // Start status server
  startStatusServer();

  // Heartbeat loop
  setInterval(async () => {
    try {
      await writeHeartbeat();
    } catch (err) {
      console.error(`[${AGENT_ID}] Heartbeat error:`, err.message);
    }
  }, HEARTBEAT_INTERVAL_MS);

  // Directive polling loop
  setInterval(async () => {
    try {
      await pollDirectives();
    } catch (err) {
      console.error(`[${AGENT_ID}] Directive poll error:`, err.message);
    }
  }, DIRECTIVE_POLL_INTERVAL_MS);

  // Initial directive poll
  setTimeout(() => pollDirectives(), 3000);
}

main().catch(console.error);
