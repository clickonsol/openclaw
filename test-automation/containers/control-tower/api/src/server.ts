import express, { Request, Response } from 'express';
import cors from 'cors';
import { watch } from 'chokidar';
import { WebSocketServer, WebSocket } from 'ws';
import { MongoClient, Db, Collection } from 'mongodb';
import * as fs from 'fs/promises';
import * as path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { createServer } from 'http';
import { SecretsEncryption, EncryptedData } from './crypto.js';
import { ContainerOrchestrator, JobSpec, PackRef, TargetSpec } from './container-orchestrator.js';

// Configuration
const PORT = parseInt(process.env.PORT || '3000');
const SHARED_DIR = process.env.SHARED_DIR || '/shared';
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://mongodb:27017/control-tower';
 const CONTROL_TOWER_INTERNAL_TOKEN = process.env.CONTROL_TOWER_INTERNAL_TOKEN;

 const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

 function isValidId(id: unknown): id is string {
   return typeof id === 'string' && ID_RE.test(id);
 }

 function isPlainRecordOfStrings(value: unknown): value is Record<string, string> {
   if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
   for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
     if (typeof k !== 'string' || k.length === 0) return false;
     if (typeof v !== 'string') return false;
   }
   return true;
 }

 function requireInternalToken(req: Request, res: Response): boolean {
   if (!CONTROL_TOWER_INTERNAL_TOKEN) {
     res.status(503).json({ error: 'Internal token not configured' });
     return false;
   }
   const header = req.header('x-control-tower-token');
   if (!header || header !== CONTROL_TOWER_INTERNAL_TOKEN) {
     res.status(401).json({ error: 'Unauthorized' });
     return false;
   }
   return true;
 }

// Types
interface Agent {
  agent_id: string;
  type: string;
  capabilities: string[];
  version: string;
  registered_at: string;
  last_heartbeat_at?: string;
  status?: string;
}

interface Run {
  run_id: string;
  job_id?: string;
  agent_id: string;
  phase: string;
  state: string;
  started_at: string;
  updated_at: string;
  completed_at?: string;
  summary?: string;
  progress?: { completed: number; total: number };
}

interface Approval {
  approval_id: string;
  run_id: string;
  request_id: string;
  requested_at: string;
  expires_at: string;
  decision?: 'approve' | 'deny';
  decided_at?: string;
  notes?: string;
}

interface Artifact {
  run_id: string;
  type: string;
  path: string;
  name: string;
  created_at: string;
  size?: number;
}

interface Directive {
  directive_id: string;
  agent_id: string | '*';  // '*' means all agents of a type
  agent_type?: string;     // filter by agent type when agent_id is '*'
  type: 'permanent' | 'one-off';
  instruction: string;
  priority: 'low' | 'normal' | 'high' | 'critical';
  created_at: string;
  expires_at?: string;     // optional expiry for one-off
  acknowledged_at?: string; // when agent acknowledged it
  executed_at?: string;    // when agent executed it (for one-off)
  active: boolean;
}

interface RepoRoot {
  root_id: string;
  name: string;
  host_path: string;
  container_mount_path: string;
  created_at: string;
  updated_at: string;
}

interface SecretsProfile {
  profile_id: string;
  name: string;
  description?: string;
  allowed_pack_ids?: string[];
  encrypted_data: EncryptedData;
  created_at: string;
  updated_at: string;
  last_used_at?: string;
}

interface SecretsAuditLog {
  audit_id: string;
  profile_id: string;
  run_id: string;
  accessed_at: string;
  accessed_by?: string;
}

interface Job {
  job_id: string;
  pack_ref: PackRef;
  runbook_id: string;
  test_mode: 'scripted' | 'ai-driven';
  target: TargetSpec;
  secrets_profile_id?: string;
  container_id?: string;
  created_at: string;
  started_at?: string;
  completed_at?: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'timeout';
}

// Database collections
let db: Db;
let agentsCollection: Collection<Agent>;
let runsCollection: Collection<Run>;
let approvalsCollection: Collection<Approval>;
let artifactsCollection: Collection<Artifact>;
let eventsCollection: Collection<{ run_id: string; events: unknown[] }>;
let directivesCollection: Collection<Directive>;
let repoRootsCollection: Collection<RepoRoot>;
let secretsProfilesCollection: Collection<SecretsProfile>;
let secretsAuditCollection: Collection<SecretsAuditLog>;
let jobsCollection: Collection<Job>;

// Secrets encryption
let secretsEncryption: SecretsEncryption;

// Container orchestrator
let containerOrchestrator: ContainerOrchestrator;

// WebSocket clients
const wsClients = new Set<WebSocket>();

function broadcast(type: string, data: unknown) {
  const message = JSON.stringify({ type, data, timestamp: new Date().toISOString() });
  wsClients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

// File watchers
async function watchSharedDirectory() {
  // Watch agent heartbeats
  const agentWatcher = watch(path.join(SHARED_DIR, 'agents', '*', 'heartbeat.json'), {
    persistent: true,
    ignoreInitial: false,
  });

  agentWatcher.on('add', handleAgentHeartbeat);
  agentWatcher.on('change', handleAgentHeartbeat);

  // Watch run statuses
  const runWatcher = watch(path.join(SHARED_DIR, 'runs', '*', 'status.json'), {
    persistent: true,
    ignoreInitial: false,
  });

  runWatcher.on('add', handleRunStatus);
  runWatcher.on('change', handleRunStatus);

  // Watch for new artifacts
  const artifactWatcher = watch([
    path.join(SHARED_DIR, 'runs', '*', 'evidence', '**', '*'),
    path.join(SHARED_DIR, 'runs', '*', '*.md'),
    path.join(SHARED_DIR, 'runs', '*', '*.json'),
  ], {
    persistent: true,
    ignoreInitial: false,
  });

  artifactWatcher.on('add', handleNewArtifact);

  console.log('[Control Tower] File watchers initialized');
}

async function handleAgentHeartbeat(filePath: string) {
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    const heartbeat = JSON.parse(content);
    
    // Read agent meta
    const metaPath = path.join(path.dirname(filePath), 'meta.json');
    let meta: Partial<Agent> = {};
    try {
      const metaContent = await fs.readFile(metaPath, 'utf-8');
      meta = JSON.parse(metaContent);
    } catch { /* ignore */ }

    const agent: Agent = {
      agent_id: heartbeat.agent_id,
      type: meta.type || 'unknown',
      capabilities: meta.capabilities || [],
      version: meta.version || '0.0.0',
      registered_at: meta.registered_at || new Date().toISOString(),
      last_heartbeat_at: heartbeat.timestamp,
      status: heartbeat.status || 'unknown',
    };

    await agentsCollection.updateOne(
      { agent_id: agent.agent_id },
      { $set: agent },
      { upsert: true }
    );

    broadcast('agent_update', agent);
  } catch (error) {
    console.error('[Control Tower] Error processing agent heartbeat:', error);
  }
}

async function handleRunStatus(filePath: string) {
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    const status = JSON.parse(content);
    
    const run: Run = {
      run_id: status.run_id,
      job_id: status.job_id,
      agent_id: status.agent_id,
      phase: status.phase,
      state: status.state,
      started_at: status.started_at,
      updated_at: status.updated_at,
      completed_at: status.completed_at,
      summary: status.summary,
      progress: status.progress,
    };

    await runsCollection.updateOne(
      { run_id: run.run_id },
      { $set: run },
      { upsert: true }
    );

    broadcast('run_update', run);

    // Also try to read events
    const eventsPath = path.join(path.dirname(filePath), 'events.jsonl');
    try {
      const eventsContent = await fs.readFile(eventsPath, 'utf-8');
      const events = eventsContent.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
      await eventsCollection.updateOne(
        { run_id: run.run_id },
        { $set: { run_id: run.run_id, events } },
        { upsert: true }
      );
    } catch { /* ignore */ }
  } catch (error) {
    console.error('[Control Tower] Error processing run status:', error);
  }
}

async function handleNewArtifact(filePath: string) {
  try {
    const stats = await fs.stat(filePath);
    if (!stats.isFile()) return;

    // Extract run_id from path
    const match = filePath.match(/runs\/([^/]+)\//);
    if (!match) return;

    const runId = match[1];
    const fileName = path.basename(filePath);
    const ext = path.extname(fileName).toLowerCase();

    let type = 'unknown';
    if (['.png', '.jpg', '.jpeg', '.gif'].includes(ext)) type = 'screenshot';
    else if (ext === '.zip') type = 'trace';
    else if (ext === '.webm' || ext === '.mp4') type = 'video';
    else if (ext === '.md') type = 'markdown';
    else if (ext === '.json') type = 'json';
    else if (ext === '.xml') type = 'report';

    const artifact: Artifact = {
      run_id: runId,
      type,
      path: filePath,
      name: fileName,
      created_at: new Date().toISOString(),
      size: stats.size,
    };

    await artifactsCollection.updateOne(
      { run_id: runId, path: filePath },
      { $set: artifact },
      { upsert: true }
    );

    broadcast('artifact_new', artifact);
  } catch (error) {
    console.error('[Control Tower] Error processing artifact:', error);
  }
}

// Express app
const app = express();
app.use(cors());
app.use(express.json());

// Health check
app.get('/health', (req: Request, res: Response) => {
  res.json({ status: 'healthy', timestamp: new Date().toISOString() });
});

// Dashboard stats
app.get('/api/dashboard', async (req: Request, res: Response) => {
  try {
    const agentsRaw = await agentsCollection.find().toArray();
    // Normalize agent status to handle both string and object formats
    const agents = agentsRaw.map(a => {
      const status = typeof a.status === 'object' && a.status !== null 
        ? ((a.status as { status?: string }).status || 'unknown')
        : String(a.status || 'unknown');
      return { ...a, status };
    });
    const runs = await runsCollection.find().sort({ started_at: -1 }).limit(50).toArray();
    const pendingApprovals = await approvalsCollection.find({ decision: { $exists: false } }).toArray();

    const activeRuns = runs.filter(r => r.state === 'running');
    const failedRuns = runs.filter(r => r.state === 'failed');
    const passedRuns = runs.filter(r => r.state === 'passed');

    res.json({
      agents: {
        total: agents.length,
        healthy: agents.filter(a => a.status !== 'unhealthy').length,
        list: agents,
      },
      runs: {
        total: runs.length,
        active: activeRuns.length,
        passed: passedRuns.length,
        failed: failedRuns.length,
        recent: runs.slice(0, 10),
      },
      approvals: {
        pending: pendingApprovals.length,
        list: pendingApprovals,
      },
    });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Agents
app.get('/api/agents', async (req: Request, res: Response) => {
  try {
    const agents = await agentsCollection.find().toArray();
    res.json(agents);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

app.get('/api/agents/:id', async (req: Request, res: Response) => {
  try {
    const agent = await agentsCollection.findOne({ agent_id: req.params.id });
    if (!agent) return res.status(404).json({ error: 'Agent not found' });
    res.json(agent);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Runs
app.get('/api/runs', async (req: Request, res: Response) => {
  try {
    const limit = parseInt(req.query.limit as string) || 50;
    const state = req.query.state as string;
    
    const filter: Record<string, unknown> = {};
    if (state) filter.state = state;

    const runs = await runsCollection.find(filter).sort({ started_at: -1 }).limit(limit).toArray();
    res.json(runs);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

app.get('/api/runs/:id', async (req: Request, res: Response) => {
  try {
    const run = await runsCollection.findOne({ run_id: req.params.id });
    if (!run) return res.status(404).json({ error: 'Run not found' });

    // Get events
    const eventsDoc = await eventsCollection.findOne({ run_id: req.params.id });
    
    // Get artifacts
    const artifacts = await artifactsCollection.find({ run_id: req.params.id }).toArray();

    res.json({ ...run, events: eventsDoc?.events || [], artifacts });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Delete a single run
app.delete('/api/runs/:id', async (req: Request, res: Response) => {
  try {
    const runId = req.params.id;
    const result = await runsCollection.deleteOne({ run_id: runId });
    // Also clean up related events and artifacts
    await eventsCollection.deleteMany({ run_id: runId });
    await artifactsCollection.deleteMany({ run_id: runId });
    // Try to remove run directory from shared filesystem
    try {
      const runDir = path.join(SHARED_DIR, 'runs', runId);
      await fs.rm(runDir, { recursive: true, force: true });
    } catch { /* ignore if dir doesn't exist */ }
    res.json({ deleted: result.deletedCount > 0, run_id: runId });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Bulk delete runs by filter
app.post('/api/runs/cleanup', async (req: Request, res: Response) => {
  try {
    const { state, before, run_ids } = req.body;
    const filter: Record<string, unknown> = {};

    if (run_ids && Array.isArray(run_ids) && run_ids.length > 0) {
      // Delete specific runs by ID
      filter.run_id = { $in: run_ids };
    } else {
      if (state) filter.state = state;
      if (before) filter.started_at = { $lt: before };
    }

    if (Object.keys(filter).length === 0) {
      res.status(400).json({ error: 'Must specify state, before, or run_ids filter' });
      return;
    }

    // Find runs to delete (for filesystem cleanup)
    const runsToDelete = await runsCollection.find(filter).toArray();
    const runIds = runsToDelete.map((r: Record<string, unknown>) => r.run_id as string);

    // Delete from DB
    const result = await runsCollection.deleteMany(filter);
    await eventsCollection.deleteMany({ run_id: { $in: runIds } });
    await artifactsCollection.deleteMany({ run_id: { $in: runIds } });

    // Clean up filesystem
    for (const runId of runIds) {
      try {
        const runDir = path.join(SHARED_DIR, 'runs', runId);
        await fs.rm(runDir, { recursive: true, force: true });
      } catch { /* ignore */ }
    }

    res.json({ deleted: result.deletedCount, run_ids: runIds });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Artifacts
app.get('/api/runs/:id/artifacts', async (req: Request, res: Response) => {
  try {
    const artifacts = await artifactsCollection.find({ run_id: req.params.id }).toArray();
    res.json(artifacts);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

app.get('/api/artifacts/file', async (req: Request, res: Response) => {
  try {
    const filePath = req.query.path as string;
    if (!filePath || !filePath.startsWith(SHARED_DIR)) {
      return res.status(400).json({ error: 'Invalid path' });
    }

    const content = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();

    if (['.png', '.jpg', '.jpeg', '.gif'].includes(ext)) {
      res.contentType(`image/${ext.slice(1)}`);
      res.send(content);
    } else if (ext === '.md') {
      res.contentType('text/markdown');
      res.send(content.toString());
    } else if (ext === '.json') {
      res.contentType('application/json');
      res.send(content.toString());
    } else {
      res.contentType('application/octet-stream');
      res.send(content);
    }
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Legacy jobs endpoint removed - now using container orchestration endpoint below

// Approvals
app.get('/api/approvals', async (req: Request, res: Response) => {
  try {
    const pending = req.query.pending === 'true';
    const filter: Record<string, unknown> = {};
    if (pending) filter.decision = { $exists: false };

    const approvals = await approvalsCollection.find(filter).sort({ requested_at: -1 }).toArray();
    res.json(approvals);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

app.post('/api/approvals/:id/decide', async (req: Request, res: Response) => {
  try {
    const { decision, notes } = req.body;
    if (!['approve', 'deny'].includes(decision)) {
      return res.status(400).json({ error: 'Invalid decision' });
    }

    const approval = await approvalsCollection.findOne({ approval_id: req.params.id });
    if (!approval) return res.status(404).json({ error: 'Approval not found' });

    const update = {
      decision,
      decided_at: new Date().toISOString(),
      notes,
    };

    await approvalsCollection.updateOne(
      { approval_id: req.params.id },
      { $set: update }
    );

    // Write approval result to shared folder
    const approvalPath = path.join(SHARED_DIR, 'approvals', `${approval.request_id}.json`);
    await fs.mkdir(path.dirname(approvalPath), { recursive: true });
    await fs.writeFile(approvalPath, JSON.stringify({ ...approval, ...update }, null, 2));

    broadcast('approval_decided', { ...approval, ...update });
    res.json({ ...approval, ...update });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Test cases (read from source)
app.get('/api/test-cases', async (req: Request, res: Response) => {
  try {
    const testCasesDir = path.join(SHARED_DIR, '..', 'source', 'test-cases');
    const files: string[] = [];
    
    async function scanDir(dir: string, prefix = '') {
      try {
        const entries = await fs.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isDirectory()) {
            await scanDir(path.join(dir, entry.name), `${prefix}${entry.name}/`);
          } else if (entry.name.endsWith('.yaml') || entry.name.endsWith('.yml') || entry.name.endsWith('.json')) {
            files.push(`${prefix}${entry.name}`);
          }
        }
      } catch { /* ignore */ }
    }

    await scanDir(testCasesDir);
    res.json(files);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Test case - get full content by filename
app.get('/api/test-cases/:filename', async (req: Request, res: Response) => {
  try {
    const filename = req.params.filename;
    const testCasesDir = path.join(SHARED_DIR, '..', 'source', 'test-cases');
    const filePath = path.join(testCasesDir, filename);
    // Prevent path traversal
    if (!filePath.startsWith(testCasesDir)) {
      res.status(400).json({ error: 'Invalid filename' });
      return;
    }
    const content = await fs.readFile(filePath, 'utf-8');
    res.json({ filename, content });
  } catch (error) {
    res.status(404).json({ error: `Test case not found: ${req.params.filename}` });
  }
});

// Test case - update content
app.put('/api/test-cases/:filename', async (req: Request, res: Response) => {
  try {
    const filename = req.params.filename;
    const { content } = req.body;
    if (typeof content !== 'string') {
      res.status(400).json({ error: 'content must be a string' });
      return;
    }
    const testCasesDir = path.join(SHARED_DIR, '..', 'source', 'test-cases');
    const filePath = path.join(testCasesDir, filename);
    if (!filePath.startsWith(testCasesDir)) {
      res.status(400).json({ error: 'Invalid filename' });
      return;
    }
    await fs.writeFile(filePath, content, 'utf-8');
    res.json({ filename, saved: true });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Test case - get parsed details for all test cases
app.get('/api/test-cases-detail', async (req: Request, res: Response) => {
  try {
    const testCasesDir = path.join(SHARED_DIR, '..', 'source', 'test-cases');
    const results: Array<{ filename: string; id?: string; name?: string; description?: string; steps?: number; error?: string }> = [];

    async function scanDir(dir: string, prefix = '') {
      try {
        const entries = await fs.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isDirectory()) {
            await scanDir(path.join(dir, entry.name), `${prefix}${entry.name}/`);
          } else if (entry.name.endsWith('.yaml') || entry.name.endsWith('.yml')) {
            const filename = `${prefix}${entry.name}`;
            try {
              const raw = await fs.readFile(path.join(dir, entry.name), 'utf-8');
              // Simple YAML header parse (avoid full YAML dep in API)
              const idMatch = raw.match(/^id:\s*(.+)$/m);
              const nameMatch = raw.match(/^name:\s*(.+)$/m);
              const descMatch = raw.match(/^description:\s*(.+)$/m);
              const stepsCount = (raw.match(/^\s+- action:/gm) || []).length;
              results.push({
                filename,
                id: idMatch?.[1]?.trim(),
                name: nameMatch?.[1]?.trim(),
                description: descMatch?.[1]?.trim(),
                steps: stepsCount,
              });
            } catch (e) {
              results.push({ filename, error: String(e) });
            }
          }
        }
      } catch { /* ignore */ }
    }

    await scanDir(testCasesDir);
    res.json(results);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Run a test case immediately by submitting a job to the inbox
app.post('/api/test-cases/:filename/run', async (req: Request, res: Response) => {
  try {
    const filename = req.params.filename;
    const { target_url } = req.body;
    const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const job = {
      job_id: jobId,
      target_url: target_url || undefined,
      test_cases: [filename],
      ttl_seconds: 3600,
    };
    const inboxDir = path.join(SHARED_DIR, 'inbox');
    await fs.mkdir(inboxDir, { recursive: true });
    await fs.writeFile(path.join(inboxDir, `job_${jobId}.json`), JSON.stringify(job, null, 2));
    res.json({ job_id: jobId, status: 'submitted', test_case: filename });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Directives - list all
app.get('/api/directives', async (req: Request, res: Response) => {
  try {
    const activeOnly = req.query.active === 'true';
    const agentId = req.query.agent_id as string;
    const agentType = req.query.agent_type as string;

    const filter: Record<string, unknown> = {};
    if (activeOnly) filter.active = true;
    if (agentId) filter.agent_id = { $in: [agentId, '*'] };
    if (agentType) filter.$or = [{ agent_type: agentType }, { agent_type: { $exists: false } }];

    const directives = await directivesCollection.find(filter).sort({ priority: -1, created_at: -1 }).toArray();
    res.json(directives);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Directives - get for specific agent (used by agents to poll)
app.get('/api/agents/:id/directives', async (req: Request, res: Response) => {
  try {
    const agentId = req.params.id;
    const agent = await agentsCollection.findOne({ agent_id: agentId });
    
    // Find directives for this agent or all agents of this type
    const filter: Record<string, unknown> = {
      active: true,
      $or: [
        { agent_id: agentId },
        { agent_id: '*', agent_type: agent?.type },
        { agent_id: '*', agent_type: { $exists: false } },
      ],
    };

    const directives = await directivesCollection.find(filter).sort({ priority: -1, created_at: -1 }).toArray();
    
    // Filter out expired one-offs
    const now = new Date();
    const validDirectives = directives.filter(d => {
      if (d.expires_at && new Date(d.expires_at) < now) return false;
      if (d.type === 'one-off' && d.executed_at) return false;
      return true;
    });

    res.json(validDirectives);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Directives - create new
app.post('/api/directives', async (req: Request, res: Response) => {
  try {
    const { agent_id, agent_type, type, instruction, priority, expires_at } = req.body;

    if (!instruction) {
      return res.status(400).json({ error: 'instruction is required' });
    }

    const directive: Directive = {
      directive_id: `dir_${Date.now()}_${uuidv4().slice(0, 8)}`,
      agent_id: agent_id || '*',
      agent_type,
      type: type || 'one-off',
      instruction,
      priority: priority || 'normal',
      created_at: new Date().toISOString(),
      expires_at,
      active: true,
    };

    await directivesCollection.insertOne(directive);

    // Write to shared folder for agents to pick up
    const directivePath = path.join(SHARED_DIR, 'directives', `${directive.directive_id}.json`);
    await fs.mkdir(path.dirname(directivePath), { recursive: true });
    await fs.writeFile(directivePath, JSON.stringify(directive, null, 2));

    broadcast('directive_new', directive);
    res.json(directive);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Directives - acknowledge (agent marks it as received)
app.post('/api/directives/:id/acknowledge', async (req: Request, res: Response) => {
  try {
    const { agent_id } = req.body;
    
    const result = await directivesCollection.updateOne(
      { directive_id: req.params.id },
      { $set: { acknowledged_at: new Date().toISOString(), acknowledged_by: agent_id } }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ error: 'Directive not found' });
    }

    res.json({ status: 'acknowledged' });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Directives - mark as executed (for one-off directives)
app.post('/api/directives/:id/execute', async (req: Request, res: Response) => {
  try {
    const { agent_id, result } = req.body;
    
    const update: Record<string, unknown> = {
      executed_at: new Date().toISOString(),
      executed_by: agent_id,
      execution_result: result,
    };

    // For one-off directives, also mark as inactive
    const directive = await directivesCollection.findOne({ directive_id: req.params.id });
    if (directive?.type === 'one-off') {
      update.active = false;
    }

    const updateResult = await directivesCollection.updateOne(
      { directive_id: req.params.id },
      { $set: update }
    );

    if (updateResult.matchedCount === 0) {
      return res.status(404).json({ error: 'Directive not found' });
    }

    broadcast('directive_executed', { directive_id: req.params.id, ...update });
    res.json({ status: 'executed' });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Directives - deactivate (for permanent directives)
app.delete('/api/directives/:id', async (req: Request, res: Response) => {
  try {
    const result = await directivesCollection.updateOne(
      { directive_id: req.params.id },
      { $set: { active: false, deactivated_at: new Date().toISOString() } }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ error: 'Directive not found' });
    }

    // Remove from shared folder
    const directivePath = path.join(SHARED_DIR, 'directives', `${req.params.id}.json`);
    try { await fs.unlink(directivePath); } catch { /* ignore */ }

    broadcast('directive_deactivated', { directive_id: req.params.id });
    res.json({ status: 'deactivated' });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Repo Roots - list all
app.get('/api/repo-roots', async (req: Request, res: Response) => {
  try {
    const roots = await repoRootsCollection.find().sort({ created_at: -1 }).toArray();
    res.json(roots);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Repo Roots - get by ID
app.get('/api/repo-roots/:id', async (req: Request, res: Response) => {
  try {
    const root = await repoRootsCollection.findOne({ root_id: req.params.id });
    if (!root) return res.status(404).json({ error: 'Repo root not found' });
    res.json(root);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Repo Roots - create new
app.post('/api/repo-roots', async (req: Request, res: Response) => {
  try {
    const { root_id, name, host_path, container_mount_path } = req.body;

    if (!root_id || !name || !host_path || !container_mount_path) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

     if (!isValidId(root_id)) {
       return res.status(400).json({ error: 'Invalid root_id' });
     }
     if (typeof name !== 'string' || typeof host_path !== 'string' || typeof container_mount_path !== 'string') {
       return res.status(400).json({ error: 'Invalid field types' });
     }
     if (!path.isAbsolute(host_path) || !path.isAbsolute(container_mount_path)) {
       return res.status(400).json({ error: 'Paths must be absolute' });
     }

    const existing = await repoRootsCollection.findOne({ root_id });
    if (existing) {
      return res.status(409).json({ error: 'Repo root with this ID already exists' });
    }

    const now = new Date().toISOString();
    const repoRoot: RepoRoot = {
      root_id,
      name,
      host_path,
      container_mount_path,
      created_at: now,
      updated_at: now,
    };

    await repoRootsCollection.insertOne(repoRoot);
    broadcast('repo_root_created', repoRoot);
    res.status(201).json(repoRoot);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Repo Roots - update
app.put('/api/repo-roots/:id', async (req: Request, res: Response) => {
  try {
    const { name, host_path, container_mount_path } = req.body;
    const root_id = req.params.id;

     if (!isValidId(root_id)) {
       return res.status(400).json({ error: 'Invalid root_id' });
     }
     if (name !== undefined && typeof name !== 'string') {
       return res.status(400).json({ error: 'Invalid name' });
     }
     if (host_path !== undefined) {
       if (typeof host_path !== 'string' || !path.isAbsolute(host_path)) {
         return res.status(400).json({ error: 'Invalid host_path' });
       }
     }
     if (container_mount_path !== undefined) {
       if (typeof container_mount_path !== 'string' || !path.isAbsolute(container_mount_path)) {
         return res.status(400).json({ error: 'Invalid container_mount_path' });
       }
     }

    const existing = await repoRootsCollection.findOne({ root_id });
    if (!existing) {
      return res.status(404).json({ error: 'Repo root not found' });
    }

    const updates: Partial<RepoRoot> = {
      updated_at: new Date().toISOString(),
    };
    if (name !== undefined) updates.name = name;
    if (host_path !== undefined) updates.host_path = host_path;
    if (container_mount_path !== undefined) updates.container_mount_path = container_mount_path;

    await repoRootsCollection.updateOne({ root_id }, { $set: updates });
    
    const updated = await repoRootsCollection.findOne({ root_id });
    broadcast('repo_root_updated', updated);
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Repo Roots - delete
app.delete('/api/repo-roots/:id', async (req: Request, res: Response) => {
  try {
    const root_id = req.params.id;
    const result = await repoRootsCollection.deleteOne({ root_id });
    
    if (result.deletedCount === 0) {
      return res.status(404).json({ error: 'Repo root not found' });
    }

    broadcast('repo_root_deleted', { root_id });
    res.json({ status: 'deleted', root_id });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Secrets Profiles - list all (with masked secrets)
app.get('/api/secrets-profiles', async (req: Request, res: Response) => {
  try {
    if (!secretsEncryption) {
      return res.status(503).json({ error: 'Secrets management not initialized' });
    }
    
    const profiles = await secretsProfilesCollection.find().toArray();
    const masked = profiles.map(p => ({
      profile_id: p.profile_id,
      name: p.name,
      description: p.description,
      allowed_pack_ids: p.allowed_pack_ids,
      created_at: p.created_at,
      updated_at: p.updated_at,
      last_used_at: p.last_used_at,
      has_secrets: true,
    }));
    res.json(masked);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Secrets Profiles - get by ID (with masked secrets)
app.get('/api/secrets-profiles/:id', async (req: Request, res: Response) => {
  try {
    if (!secretsEncryption) {
      return res.status(503).json({ error: 'Secrets management not initialized' });
    }
    
    const profile = await secretsProfilesCollection.findOne({ profile_id: req.params.id });
    if (!profile) return res.status(404).json({ error: 'Secrets profile not found' });
    
    const masked = {
      profile_id: profile.profile_id,
      name: profile.name,
      description: profile.description,
      allowed_pack_ids: profile.allowed_pack_ids,
      created_at: profile.created_at,
      updated_at: profile.updated_at,
      last_used_at: profile.last_used_at,
      has_secrets: true,
    };
    res.json(masked);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Secrets Profiles - create new
app.post('/api/secrets-profiles', async (req: Request, res: Response) => {
  try {
    if (!secretsEncryption) {
      return res.status(503).json({ error: 'Secrets management not initialized' });
    }
    
    const { profile_id, name, description, allowed_pack_ids, secrets } = req.body;

    if (!profile_id || !name || !secrets) {
      return res.status(400).json({ error: 'Missing required fields: profile_id, name, secrets' });
    }

     if (!isValidId(profile_id)) {
       return res.status(400).json({ error: 'Invalid profile_id' });
     }
     if (typeof name !== 'string') {
       return res.status(400).json({ error: 'Invalid name' });
     }
     if (description !== undefined && typeof description !== 'string') {
       return res.status(400).json({ error: 'Invalid description' });
     }
     if (allowed_pack_ids !== undefined) {
       if (!Array.isArray(allowed_pack_ids) || !allowed_pack_ids.every((x: unknown) => typeof x === 'string')) {
         return res.status(400).json({ error: 'Invalid allowed_pack_ids' });
       }
     }
     if (!isPlainRecordOfStrings(secrets)) {
       return res.status(400).json({ error: 'Invalid secrets payload (expected object of string->string)' });
     }

    const existing = await secretsProfilesCollection.findOne({ profile_id });
    if (existing) {
      return res.status(409).json({ error: 'Secrets profile with this ID already exists' });
    }

    const encrypted_data = secretsEncryption.encrypt(secrets);
    const now = new Date().toISOString();
    
    const profile: SecretsProfile = {
      profile_id,
      name,
      description,
      allowed_pack_ids,
      encrypted_data,
      created_at: now,
      updated_at: now,
    };

    await secretsProfilesCollection.insertOne(profile);
    
    const masked = {
      profile_id: profile.profile_id,
      name: profile.name,
      description: profile.description,
      allowed_pack_ids: profile.allowed_pack_ids,
      created_at: profile.created_at,
      updated_at: profile.updated_at,
      has_secrets: true,
    };
    
    broadcast('secrets_profile_created', masked);
    res.status(201).json(masked);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Secrets Profiles - update
app.put('/api/secrets-profiles/:id', async (req: Request, res: Response) => {
  try {
    if (!secretsEncryption) {
      return res.status(503).json({ error: 'Secrets management not initialized' });
    }
    
    const { name, description, allowed_pack_ids, secrets } = req.body;
    const profile_id = req.params.id;

     if (!isValidId(profile_id)) {
       return res.status(400).json({ error: 'Invalid profile_id' });
     }
     if (name !== undefined && typeof name !== 'string') {
       return res.status(400).json({ error: 'Invalid name' });
     }
     if (description !== undefined && typeof description !== 'string') {
       return res.status(400).json({ error: 'Invalid description' });
     }
     if (allowed_pack_ids !== undefined) {
       if (!Array.isArray(allowed_pack_ids) || !allowed_pack_ids.every((x: unknown) => typeof x === 'string')) {
         return res.status(400).json({ error: 'Invalid allowed_pack_ids' });
       }
     }
     if (secrets !== undefined && !isPlainRecordOfStrings(secrets)) {
       return res.status(400).json({ error: 'Invalid secrets payload (expected object of string->string)' });
     }

    const existing = await secretsProfilesCollection.findOne({ profile_id });
    if (!existing) {
      return res.status(404).json({ error: 'Secrets profile not found' });
    }

    const updates: Partial<SecretsProfile> = {
      updated_at: new Date().toISOString(),
    };
    
    if (name !== undefined) updates.name = name;
    if (description !== undefined) updates.description = description;
    if (allowed_pack_ids !== undefined) updates.allowed_pack_ids = allowed_pack_ids;
    if (secrets !== undefined) {
      updates.encrypted_data = secretsEncryption.encrypt(secrets);
    }

    await secretsProfilesCollection.updateOne({ profile_id }, { $set: updates });
    
    const updated = await secretsProfilesCollection.findOne({ profile_id });
    const masked = {
      profile_id: updated!.profile_id,
      name: updated!.name,
      description: updated!.description,
      allowed_pack_ids: updated!.allowed_pack_ids,
      created_at: updated!.created_at,
      updated_at: updated!.updated_at,
      last_used_at: updated!.last_used_at,
      has_secrets: true,
    };
    
    broadcast('secrets_profile_updated', masked);
    res.json(masked);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Secrets Profiles - delete
app.delete('/api/secrets-profiles/:id', async (req: Request, res: Response) => {
  try {
    if (!secretsEncryption) {
      return res.status(503).json({ error: 'Secrets management not initialized' });
    }
    
    const profile_id = req.params.id;
    const result = await secretsProfilesCollection.deleteOne({ profile_id });
    
    if (result.deletedCount === 0) {
      return res.status(404).json({ error: 'Secrets profile not found' });
    }

    broadcast('secrets_profile_deleted', { profile_id });
    res.json({ status: 'deleted', profile_id });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Secrets Profiles - decrypt (internal use only, for run execution)
app.post('/api/secrets-profiles/:id/decrypt', async (req: Request, res: Response) => {
  try {
    if (!secretsEncryption) {
      return res.status(503).json({ error: 'Secrets management not initialized' });
    }

     if (!requireInternalToken(req, res)) {
       return;
     }
    
    const { run_id } = req.body;
    const profile_id = req.params.id;

     if (!isValidId(profile_id)) {
       return res.status(400).json({ error: 'Invalid profile_id' });
     }
     if (run_id !== undefined && typeof run_id !== 'string') {
       return res.status(400).json({ error: 'Invalid run_id' });
     }

    const profile = await secretsProfilesCollection.findOne({ profile_id });
    if (!profile) {
      return res.status(404).json({ error: 'Secrets profile not found' });
    }

    const decrypted = secretsEncryption.decrypt(profile.encrypted_data);
    
    const audit: SecretsAuditLog = {
      audit_id: uuidv4(),
      profile_id,
      run_id: run_id || 'unknown',
      accessed_at: new Date().toISOString(),
    };
    await secretsAuditCollection.insertOne(audit);
    
    await secretsProfilesCollection.updateOne(
      { profile_id },
      { $set: { last_used_at: audit.accessed_at } }
    );

    res.json({ secrets: decrypted });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Secrets Audit - get logs for a profile
app.get('/api/secrets-profiles/:id/audit', async (req: Request, res: Response) => {
  try {
    const profile_id = req.params.id;
    const limit = parseInt(req.query.limit as string) || 50;
    
    const logs = await secretsAuditCollection
      .find({ profile_id })
      .sort({ accessed_at: -1 })
      .limit(limit)
      .toArray();
    
    res.json(logs);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Jobs - create new job and launch container
app.post('/api/jobs', async (req: Request, res: Response) => {
  try {
    if (!containerOrchestrator) {
      return res.status(503).json({ error: 'Container orchestrator not initialized' });
    }

    const jobSpec: JobSpec = req.body;

    if (!jobSpec.job_id || !jobSpec.pack_ref || !jobSpec.runbook_id || !jobSpec.test_mode || !jobSpec.target) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const existing = await jobsCollection.findOne({ job_id: jobSpec.job_id });
    if (existing) {
      return res.status(409).json({ error: 'Job with this ID already exists' });
    }

    let repoRoot: any = null;
    if (jobSpec.pack_ref.type === 'local' && jobSpec.pack_ref.repo_root_id) {
      repoRoot = await repoRootsCollection.findOne({ root_id: jobSpec.pack_ref.repo_root_id });
      if (!repoRoot) {
        return res.status(404).json({ error: 'Repo root not found' });
      }
    }

    let secrets: Record<string, string> = {};
    if (jobSpec.secrets_profile_id && secretsEncryption) {
      const profile = await secretsProfilesCollection.findOne({ profile_id: jobSpec.secrets_profile_id });
      if (!profile) {
        return res.status(404).json({ error: 'Secrets profile not found' });
      }
      secrets = secretsEncryption.decrypt(profile.encrypted_data);

      const audit = {
        audit_id: uuidv4(),
        profile_id: jobSpec.secrets_profile_id,
        run_id: jobSpec.job_id,
        accessed_at: new Date().toISOString(),
      };
      await secretsAuditCollection.insertOne(audit);
    }

    const containerId = await containerOrchestrator.launchTestRunner(jobSpec, repoRoot, secrets);

    const now = new Date().toISOString();
    const job: Job = {
      job_id: jobSpec.job_id,
      pack_ref: jobSpec.pack_ref,
      runbook_id: jobSpec.runbook_id,
      test_mode: jobSpec.test_mode,
      target: jobSpec.target,
      secrets_profile_id: jobSpec.secrets_profile_id,
      container_id: containerId,
      created_at: now,
      started_at: now,
      status: 'running',
    };

    await jobsCollection.insertOne(job);

    const run: Run = {
      run_id: jobSpec.job_id,
      job_id: jobSpec.job_id,
      agent_id: 'test-runner-v2',
      phase: 'execution',
      state: 'running',
      started_at: now,
      updated_at: now,
    };

    await runsCollection.insertOne(run);

    broadcast('job_created', job);
    broadcast('run_started', run);

    res.status(201).json(job);
  } catch (error) {
    console.error('[API] Failed to create job:', error);
    res.status(500).json({ error: String(error) });
  }
});

// Jobs - list all
app.get('/api/jobs', async (req: Request, res: Response) => {
  try {
    const jobs = await jobsCollection.find().sort({ created_at: -1 }).limit(100).toArray();
    res.json(jobs);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Jobs - get by ID
app.get('/api/jobs/:id', async (req: Request, res: Response) => {
  try {
    const job = await jobsCollection.findOne({ job_id: req.params.id });
    if (!job) return res.status(404).json({ error: 'Job not found' });
    res.json(job);
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

// Start server
async function main() {
  // Connect to MongoDB
  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  db = client.db();
  
  agentsCollection = db.collection('agents');
  runsCollection = db.collection('runs');
  approvalsCollection = db.collection('approvals');
  artifactsCollection = db.collection('artifacts');
  eventsCollection = db.collection('events');
  directivesCollection = db.collection('directives');
  repoRootsCollection = db.collection('repo_roots');
  secretsProfilesCollection = db.collection('secrets_profiles');
  secretsAuditCollection = db.collection('secrets_audit');
  jobsCollection = db.collection('jobs');

  // Initialize secrets encryption
  const masterKey = process.env.CONTROL_TOWER_SECRETS_MASTER_KEY;
  if (!masterKey) {
    console.warn('[Control Tower] WARNING: CONTROL_TOWER_SECRETS_MASTER_KEY not set. Secrets management disabled.');
    console.warn('[Control Tower] Generate a key with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
  } else {
    secretsEncryption = new SecretsEncryption(masterKey);
    console.log('[Control Tower] Secrets encryption initialized');
  }

  // Create indexes
  await agentsCollection.createIndex({ agent_id: 1 }, { unique: true });
  await runsCollection.createIndex({ run_id: 1 }, { unique: true });
  await runsCollection.createIndex({ started_at: -1 });
  await approvalsCollection.createIndex({ approval_id: 1 }, { unique: true });
  await artifactsCollection.createIndex({ run_id: 1 });
  await directivesCollection.createIndex({ directive_id: 1 }, { unique: true });
  await directivesCollection.createIndex({ agent_id: 1, active: 1 });
  await repoRootsCollection.createIndex({ root_id: 1 }, { unique: true });
  await secretsProfilesCollection.createIndex({ profile_id: 1 }, { unique: true });
  await secretsAuditCollection.createIndex({ audit_id: 1 }, { unique: true });
  await secretsAuditCollection.createIndex({ profile_id: 1, accessed_at: -1 });
  await jobsCollection.createIndex({ job_id: 1 }, { unique: true });
  await jobsCollection.createIndex({ created_at: -1 });

  console.log('[Control Tower] Connected to MongoDB');

  // Initialize container orchestrator
  if (secretsEncryption && CONTROL_TOWER_INTERNAL_TOKEN) {
    containerOrchestrator = new ContainerOrchestrator(
      SHARED_DIR,
      CONTROL_TOWER_INTERNAL_TOKEN,
      'test-automation_test-automation',
      jobsCollection
    );
    console.log('[Control Tower] Container orchestrator initialized');
  } else {
    console.warn('[Control Tower] WARNING: Container orchestrator disabled (no internal token)');
  }

  // Start file watchers
  await watchSharedDirectory();

  // Create HTTP server
  const server = createServer(app);

  // WebSocket server
  const wss = new WebSocketServer({ server });
  wss.on('connection', (ws) => {
    wsClients.add(ws);
    console.log('[Control Tower] WebSocket client connected');
    
    ws.on('close', () => {
      wsClients.delete(ws);
      console.log('[Control Tower] WebSocket client disconnected');
    });
  });

  server.listen(PORT, () => {
    console.log(`[Control Tower] API server listening on port ${PORT}`);
  });
}

main().catch(console.error);
