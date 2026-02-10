import express from 'express';
import { watch } from 'chokidar';
import { chromium, Browser, Page } from '@playwright/test';
import * as fs from 'fs/promises';
import * as path from 'path';
import { z } from 'zod';
import YAML from 'yaml';

// Configuration
const AGENT_ID = process.env.AGENT_ID || 'test-runner-001';
const SHARED_DIR = process.env.SHARED_DIR || '/shared';
const SOURCE_DIR = process.env.SOURCE_DIR || '/source';
const TARGET_URL = process.env.TARGET_URL || 'http://host.docker.internal:3000';
const STATUS_PORT = parseInt(process.env.STATUS_PORT || '3001');

// Schemas
const TestCaseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  role: z.string().optional(),
  credentials: z.object({
    username: z.string(),
    password: z.string(),
  }).optional(),
  steps: z.array(z.object({
    action: z.enum(['navigate', 'click', 'type', 'wait', 'assert', 'screenshot', 'scroll']),
    selector: z.string().optional(),
    value: z.string().optional(),
    timeout: z.number().optional(),
  })),
  expectedOutcome: z.string().optional(),
});

const JobSchema = z.object({
  job_id: z.string(),
  target_url: z.string().optional(),
  test_cases: z.array(z.string()),
  ttl_seconds: z.number().optional(),
  artifacts: z.array(z.string()).optional(),
});

type TestCase = z.infer<typeof TestCaseSchema>;
type Job = z.infer<typeof JobSchema>;

interface RunStatus {
  run_id: string;
  agent_id: string;
  phase: 'planning' | 'executing' | 'completed' | 'failed';
  state: 'running' | 'passed' | 'failed' | 'blocked';
  started_at: string;
  updated_at: string;
  current_test?: string;
  progress: { completed: number; total: number };
  summary?: string;
}

interface Event {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  metadata?: Record<string, unknown>;
}

class TestRunner {
  private browser: Browser | null = null;
  private currentRun: RunStatus | null = null;
  private events: Event[] = [];

  async initialize() {
    this.browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
    await this.registerAgent();
    console.log(`[${AGENT_ID}] Test runner initialized`);
  }

  private async registerAgent() {
    const agentDir = path.join(SHARED_DIR, 'agents', AGENT_ID);
    await fs.mkdir(agentDir, { recursive: true });
    
    const meta = {
      agent_id: AGENT_ID,
      type: 'test-runner',
      capabilities: ['e2e-testing', 'screenshot', 'trace'],
      version: '1.0.0',
      registered_at: new Date().toISOString(),
    };
    await fs.writeFile(path.join(agentDir, 'meta.json'), JSON.stringify(meta, null, 2));
    await this.updateHeartbeat();
  }

  private async updateHeartbeat() {
    const agentDir = path.join(SHARED_DIR, 'agents', AGENT_ID);
    const heartbeat = {
      agent_id: AGENT_ID,
      timestamp: new Date().toISOString(),
      status: this.currentRun ? 'busy' : 'idle',
      current_run: this.currentRun?.run_id,
    };
    await fs.writeFile(path.join(agentDir, 'heartbeat.json'), JSON.stringify(heartbeat, null, 2));
  }

  private async logEvent(level: Event['level'], message: string, metadata?: Record<string, unknown>) {
    const event: Event = {
      timestamp: new Date().toISOString(),
      level,
      message,
      metadata,
    };
    this.events.push(event);
    console.log(`[${level.toUpperCase()}] ${message}`);
    
    if (this.currentRun) {
      const runDir = path.join(SHARED_DIR, 'runs', this.currentRun.run_id);
      await fs.appendFile(
        path.join(runDir, 'events.jsonl'),
        JSON.stringify(event) + '\n'
      );
    }
  }

  private async updateStatus(updates: Partial<RunStatus>) {
    if (!this.currentRun) return;
    
    this.currentRun = { ...this.currentRun, ...updates, updated_at: new Date().toISOString() };
    const runDir = path.join(SHARED_DIR, 'runs', this.currentRun.run_id);
    await fs.writeFile(
      path.join(runDir, 'status.json'),
      JSON.stringify(this.currentRun, null, 2)
    );
    await this.updateHeartbeat();
  }

  async loadTestCase(testCasePath: string): Promise<TestCase | null> {
    try {
      const fullPath = path.join(SOURCE_DIR, 'test-cases', testCasePath);
      const content = await fs.readFile(fullPath, 'utf-8');
      const parsed = testCasePath.endsWith('.yaml') || testCasePath.endsWith('.yml')
        ? YAML.parse(content)
        : JSON.parse(content);
      return TestCaseSchema.parse(parsed);
    } catch (error) {
      await this.logEvent('error', `Failed to load test case: ${testCasePath}`, { error: String(error) });
      return null;
    }
  }

  async executeTestCase(testCase: TestCase, targetUrl: string): Promise<{ passed: boolean; error?: string; screenshots: string[] }> {
    if (!this.browser) throw new Error('Browser not initialized');
    
    const context = await this.browser.newContext({
      viewport: { width: 1280, height: 720 },
      recordVideo: { dir: path.join(SHARED_DIR, 'runs', this.currentRun!.run_id, 'evidence', 'videos') },
    });
    const page = await context.newPage();
    const screenshots: string[] = [];
    
    try {
      await this.logEvent('info', `Starting test: ${testCase.name}`, { test_id: testCase.id });
      
      // Handle login if credentials provided
      if (testCase.credentials) {
        await this.logEvent('info', `Logging in as ${testCase.credentials.username}`);
      }
      
      for (const step of testCase.steps) {
        await this.logEvent('info', `Executing step: ${step.action}`, { step });
        
        switch (step.action) {
          case 'navigate':
            const url = step.value?.startsWith('http') ? step.value : `${targetUrl}${step.value}`;
            await page.goto(url, { timeout: step.timeout || 30000 });
            break;
            
          case 'click':
            if (step.selector) {
              await page.click(step.selector, { timeout: step.timeout || 10000 });
            }
            break;
            
          case 'type':
            if (step.selector && step.value) {
              await page.fill(step.selector, step.value);
            }
            break;
            
          case 'wait':
            if (step.selector) {
              await page.waitForSelector(step.selector, { timeout: step.timeout || 30000 });
            } else if (step.timeout) {
              await page.waitForTimeout(step.timeout);
            }
            break;
            
          case 'assert':
            if (step.selector) {
              const element = await page.$(step.selector);
              if (!element) {
                throw new Error(`Assertion failed: element not found - ${step.selector}`);
              }
              if (step.value) {
                const text = await element.textContent();
                if (!text?.includes(step.value)) {
                  throw new Error(`Assertion failed: expected "${step.value}" but got "${text}"`);
                }
              }
            }
            break;
            
          case 'screenshot':
            const screenshotPath = path.join(
              SHARED_DIR, 'runs', this.currentRun!.run_id, 'evidence', 'screenshots',
              `${testCase.id}_${Date.now()}.png`
            );
            await page.screenshot({ path: screenshotPath, fullPage: true });
            screenshots.push(screenshotPath);
            break;
            
          case 'scroll':
            await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
            break;
        }
      }
      
      // Final screenshot
      const finalScreenshot = path.join(
        SHARED_DIR, 'runs', this.currentRun!.run_id, 'evidence', 'screenshots',
        `${testCase.id}_final.png`
      );
      await page.screenshot({ path: finalScreenshot, fullPage: true });
      screenshots.push(finalScreenshot);
      
      await this.logEvent('info', `Test passed: ${testCase.name}`);
      return { passed: true, screenshots };
      
    } catch (error) {
      const errorScreenshot = path.join(
        SHARED_DIR, 'runs', this.currentRun!.run_id, 'evidence', 'screenshots',
        `${testCase.id}_error.png`
      );
      await page.screenshot({ path: errorScreenshot, fullPage: true });
      screenshots.push(errorScreenshot);
      
      await this.logEvent('error', `Test failed: ${testCase.name}`, { error: String(error) });
      return { passed: false, error: String(error), screenshots };
      
    } finally {
      await context.close();
    }
  }

  async processJob(job: Job) {
    const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const runDir = path.join(SHARED_DIR, 'runs', runId);
    
    // Create run directories
    await fs.mkdir(path.join(runDir, 'evidence', 'screenshots'), { recursive: true });
    await fs.mkdir(path.join(runDir, 'evidence', 'videos'), { recursive: true });
    await fs.mkdir(path.join(runDir, 'evidence', 'traces'), { recursive: true });
    await fs.mkdir(path.join(runDir, 'reports'), { recursive: true });
    
    // Initialize run status
    this.currentRun = {
      run_id: runId,
      agent_id: AGENT_ID,
      phase: 'planning',
      state: 'running',
      started_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      progress: { completed: 0, total: job.test_cases.length },
    };
    this.events = [];
    
    // Save job input
    await fs.writeFile(path.join(runDir, 'job.json'), JSON.stringify(job, null, 2));
    await this.updateStatus({ phase: 'planning' });
    await this.logEvent('info', `Starting job: ${job.job_id}`, { job });
    
    const targetUrl = job.target_url || TARGET_URL;
    const results: Array<{ test_id: string; name: string; passed: boolean; error?: string; screenshots: string[] }> = [];
    
    await this.updateStatus({ phase: 'executing' });
    
    for (let i = 0; i < job.test_cases.length; i++) {
      const testCasePath = job.test_cases[i];
      const testCase = await this.loadTestCase(testCasePath);
      
      if (!testCase) {
        results.push({ test_id: testCasePath, name: testCasePath, passed: false, error: 'Failed to load test case', screenshots: [] });
        continue;
      }
      
      await this.updateStatus({ current_test: testCase.name, progress: { completed: i, total: job.test_cases.length } });
      
      const result = await this.executeTestCase(testCase, targetUrl);
      results.push({ test_id: testCase.id, name: testCase.name, ...result });
      
      await this.updateStatus({ progress: { completed: i + 1, total: job.test_cases.length } });
    }
    
    // Generate summary
    const passed = results.filter(r => r.passed).length;
    const failed = results.filter(r => !r.passed).length;
    const summary = `Completed ${results.length} tests: ${passed} passed, ${failed} failed`;
    
    // Write results
    const resultReport = {
      run_id: runId,
      job_id: job.job_id,
      agent_id: AGENT_ID,
      target_url: targetUrl,
      started_at: this.currentRun.started_at,
      completed_at: new Date().toISOString(),
      summary,
      results,
      passed: failed === 0,
    };
    
    await fs.writeFile(path.join(runDir, 'result.json'), JSON.stringify(resultReport, null, 2));
    
    // Write markdown summary
    const summaryMd = `# Test Run Summary

**Run ID:** ${runId}
**Job ID:** ${job.job_id}
**Agent:** ${AGENT_ID}
**Target:** ${targetUrl}
**Started:** ${this.currentRun.started_at}
**Completed:** ${resultReport.completed_at}

## Results

| Test | Status | Error |
|------|--------|-------|
${results.map(r => `| ${r.name} | ${r.passed ? '✅ PASSED' : '❌ FAILED'} | ${r.error || '-'} |`).join('\n')}

## Summary

- **Total Tests:** ${results.length}
- **Passed:** ${passed}
- **Failed:** ${failed}
- **Pass Rate:** ${((passed / results.length) * 100).toFixed(1)}%

${failed > 0 ? `
## Failed Tests

${results.filter(r => !r.passed).map(r => `
### ${r.name}

**Error:** ${r.error}

**Screenshots:** ${r.screenshots.map(s => path.basename(s)).join(', ')}
`).join('\n')}
` : ''}
`;
    
    await fs.writeFile(path.join(runDir, 'summary.md'), summaryMd);
    
    await this.updateStatus({
      phase: 'completed',
      state: failed === 0 ? 'passed' : 'failed',
      summary,
    });
    
    await this.logEvent('info', summary);
    
    // If tests failed, request investigation
    if (failed > 0) {
      await this.requestInvestigation(runId, results.filter(r => !r.passed));
    }
    
    this.currentRun = null;
    await this.updateHeartbeat();
  }

  private async requestInvestigation(runId: string, failedTests: Array<{ test_id: string; name: string; error?: string }>) {
    const investigationRequest = {
      request_id: `inv_${Date.now()}`,
      run_id: runId,
      type: 'investigation',
      requested_at: new Date().toISOString(),
      failed_tests: failedTests,
      evidence_path: path.join(SHARED_DIR, 'runs', runId, 'evidence'),
    };
    
    await fs.writeFile(
      path.join(SHARED_DIR, 'inbox', `investigation_${runId}.json`),
      JSON.stringify(investigationRequest, null, 2)
    );
    
    await this.logEvent('info', 'Investigation requested for failed tests', { request: investigationRequest });
  }

  async watchInbox() {
    const inboxDir = path.join(SHARED_DIR, 'inbox');
    await fs.mkdir(inboxDir, { recursive: true });
    
    console.log(`[${AGENT_ID}] Watching inbox: ${inboxDir}`);
    
    const watcher = watch(path.join(inboxDir, 'job_*.json'), {
      persistent: true,
      ignoreInitial: false,
    });
    
    watcher.on('add', async (filePath) => {
      if (this.currentRun) {
        console.log(`[${AGENT_ID}] Busy, skipping job: ${filePath}`);
        return;
      }
      
      try {
        const content = await fs.readFile(filePath, 'utf-8');
        const job = JobSchema.parse(JSON.parse(content));
        
        // Move to in-progress
        const inProgressPath = filePath.replace('/inbox/', '/inbox/in-progress/');
        await fs.mkdir(path.dirname(inProgressPath), { recursive: true });
        await fs.rename(filePath, inProgressPath);
        
        await this.processJob(job);
        
        // Move to completed
        const completedPath = filePath.replace('/inbox/', '/inbox/completed/');
        await fs.mkdir(path.dirname(completedPath), { recursive: true });
        await fs.rename(inProgressPath, completedPath);
        
      } catch (error) {
        console.error(`[${AGENT_ID}] Failed to process job:`, error);
      }
    });
  }

  getStatus(): RunStatus | { status: 'idle'; agent_id: string } {
    return this.currentRun || { status: 'idle', agent_id: AGENT_ID };
  }
}

// Express API for status
const app = express();
const runner = new TestRunner();

app.get('/health', (req, res) => {
  res.json({ status: 'healthy', agent_id: AGENT_ID });
});

app.get('/status', (req, res) => {
  res.json(runner.getStatus());
});

// Start
async function main() {
  await runner.initialize();
  await runner.watchInbox();
  
  app.listen(STATUS_PORT, () => {
    console.log(`[${AGENT_ID}] Status API listening on port ${STATUS_PORT}`);
  });
  
  // Heartbeat interval
  setInterval(async () => {
    try {
      const agentDir = path.join(SHARED_DIR, 'agents', AGENT_ID);
      const heartbeat = {
        agent_id: AGENT_ID,
        timestamp: new Date().toISOString(),
        status: runner.getStatus(),
      };
      await fs.writeFile(path.join(agentDir, 'heartbeat.json'), JSON.stringify(heartbeat, null, 2));
    } catch (error) {
      console.error('Heartbeat failed:', error);
    }
  }, 10000);
}

main().catch(console.error);
