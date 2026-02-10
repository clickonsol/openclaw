import express from 'express';
import { watch } from 'chokidar';
import * as fs from 'fs/promises';
import * as path from 'path';
import { z } from 'zod';
import Anthropic from '@anthropic-ai/sdk';
type AnthropicClient = InstanceType<typeof Anthropic>;

// Configuration
const AGENT_ID = process.env.AGENT_ID || 'investigation-agent-001';
const SHARED_DIR = process.env.SHARED_DIR || '/shared';
const SOURCE_DIR = process.env.SOURCE_DIR || '/source';
const STATUS_PORT = parseInt(process.env.STATUS_PORT || '3002');
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || '';

// Schemas
const InvestigationRequestSchema = z.object({
  request_id: z.string(),
  run_id: z.string(),
  type: z.literal('investigation'),
  requested_at: z.string(),
  failed_tests: z.array(z.object({
    test_id: z.string(),
    name: z.string(),
    error: z.string().optional(),
  })),
  evidence_path: z.string(),
});

type InvestigationRequest = z.infer<typeof InvestigationRequestSchema>;

interface AgentStatus {
  agent_id: string;
  status: 'idle' | 'investigating';
  current_investigation?: string;
  updated_at: string;
}

interface Finding {
  category: 'bug' | 'flaky_test' | 'environment' | 'data' | 'timing' | 'unknown';
  severity: 'critical' | 'high' | 'medium' | 'low';
  title: string;
  description: string;
  evidence: string[];
  recommendation: string;
  affected_files?: string[];
  suggested_fix?: string;
}

interface InvestigationReport {
  investigation_id: string;
  run_id: string;
  agent_id: string;
  started_at: string;
  completed_at: string;
  failed_tests_analyzed: number;
  findings: Finding[];
  summary: string;
  next_steps: string[];
}

class InvestigationAgent {
  private anthropic: AnthropicClient | null = null;
  private currentStatus: AgentStatus;

  constructor() {
    this.currentStatus = {
      agent_id: AGENT_ID,
      status: 'idle',
      updated_at: new Date().toISOString(),
    };
  }

  async initialize() {
    if (ANTHROPIC_API_KEY) {
      this.anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
    }
    await this.registerAgent();
    console.log(`[${AGENT_ID}] Investigation agent initialized`);
  }

  private async registerAgent() {
    const agentDir = path.join(SHARED_DIR, 'agents', AGENT_ID);
    await fs.mkdir(agentDir, { recursive: true });
    
    const meta = {
      agent_id: AGENT_ID,
      type: 'investigation-agent',
      capabilities: ['failure-analysis', 'code-review', 'recommendation'],
      version: '1.0.0',
      registered_at: new Date().toISOString(),
      has_ai: !!this.anthropic,
    };
    await fs.writeFile(path.join(agentDir, 'meta.json'), JSON.stringify(meta, null, 2));
    await this.updateHeartbeat();
  }

  private async updateHeartbeat() {
    const agentDir = path.join(SHARED_DIR, 'agents', AGENT_ID);
    const heartbeat = {
      ...this.currentStatus,
      timestamp: new Date().toISOString(),
    };
    await fs.writeFile(path.join(agentDir, 'heartbeat.json'), JSON.stringify(heartbeat, null, 2));
  }

  private async updateStatus(status: Partial<AgentStatus>) {
    this.currentStatus = { ...this.currentStatus, ...status, updated_at: new Date().toISOString() };
    await this.updateHeartbeat();
  }

  async processInvestigation(request: InvestigationRequest): Promise<InvestigationReport> {
    const investigationId = `inv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const startedAt = new Date().toISOString();
    
    await this.updateStatus({ status: 'investigating', current_investigation: investigationId });
    console.log(`[${AGENT_ID}] Starting investigation: ${investigationId}`);
    
    const findings: Finding[] = [];
    
    // Gather evidence
    const evidence = await this.gatherEvidence(request);
    
    // Analyze each failed test
    for (const failedTest of request.failed_tests) {
      const testFindings = await this.analyzeFailure(failedTest, evidence);
      findings.push(...testFindings);
    }
    
    // Generate summary and recommendations
    const summary = this.generateSummary(findings);
    const nextSteps = this.generateNextSteps(findings);
    
    const report: InvestigationReport = {
      investigation_id: investigationId,
      run_id: request.run_id,
      agent_id: AGENT_ID,
      started_at: startedAt,
      completed_at: new Date().toISOString(),
      failed_tests_analyzed: request.failed_tests.length,
      findings,
      summary,
      next_steps: nextSteps,
    };
    
    // Save report
    await this.saveReport(request.run_id, report);
    
    await this.updateStatus({ status: 'idle', current_investigation: undefined });
    console.log(`[${AGENT_ID}] Investigation complete: ${investigationId}`);
    
    return report;
  }

  private async gatherEvidence(request: InvestigationRequest): Promise<{
    screenshots: string[];
    logs: string[];
    traces: string[];
    sourceCode: Map<string, string>;
  }> {
    const evidencePath = request.evidence_path;
    const screenshots: string[] = [];
    const logs: string[] = [];
    const traces: string[] = [];
    const sourceCode = new Map<string, string>();
    
    try {
      // Gather screenshots
      const screenshotDir = path.join(evidencePath, 'screenshots');
      try {
        const files = await fs.readdir(screenshotDir);
        screenshots.push(...files.map(f => path.join(screenshotDir, f)));
      } catch { /* ignore */ }
      
      // Gather traces
      const traceDir = path.join(evidencePath, 'traces');
      try {
        const files = await fs.readdir(traceDir);
        traces.push(...files.map(f => path.join(traceDir, f)));
      } catch { /* ignore */ }
      
      // Read event logs
      const runDir = path.dirname(evidencePath);
      try {
        const eventsContent = await fs.readFile(path.join(runDir, 'events.jsonl'), 'utf-8');
        logs.push(eventsContent);
      } catch { /* ignore */ }
      
      // Try to read relevant source code
      try {
        const srcDir = path.join(SOURCE_DIR, 'src');
        await this.collectSourceFiles(srcDir, sourceCode);
      } catch { /* ignore */ }
      
    } catch (error) {
      console.error(`[${AGENT_ID}] Error gathering evidence:`, error);
    }
    
    return { screenshots, logs, traces, sourceCode };
  }

  private async collectSourceFiles(dir: string, sourceCode: Map<string, string>, depth = 0) {
    if (depth > 3) return; // Limit depth
    
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules') {
          await this.collectSourceFiles(fullPath, sourceCode, depth + 1);
        } else if (entry.isFile() && /\.(ts|tsx|js|jsx)$/.test(entry.name)) {
          try {
            const content = await fs.readFile(fullPath, 'utf-8');
            sourceCode.set(fullPath, content);
          } catch { /* ignore */ }
        }
      }
    } catch { /* ignore */ }
  }

  private async analyzeFailure(
    failedTest: { test_id: string; name: string; error?: string },
    evidence: { screenshots: string[]; logs: string[]; traces: string[]; sourceCode: Map<string, string> }
  ): Promise<Finding[]> {
    const findings: Finding[] = [];
    
    // Pattern-based analysis (works without AI)
    const patternFindings = this.patternBasedAnalysis(failedTest, evidence);
    findings.push(...patternFindings);
    
    // AI-powered analysis if available
    if (this.anthropic && ANTHROPIC_API_KEY) {
      try {
        const aiFindings = await this.aiPoweredAnalysis(failedTest, evidence);
        findings.push(...aiFindings);
      } catch (error) {
        console.error(`[${AGENT_ID}] AI analysis failed:`, error);
      }
    }
    
    return findings;
  }

  private patternBasedAnalysis(
    failedTest: { test_id: string; name: string; error?: string },
    evidence: { logs: string[] }
  ): Finding[] {
    const findings: Finding[] = [];
    const error = failedTest.error || '';
    const logs = evidence.logs.join('\n');
    
    // Timeout patterns
    if (error.includes('timeout') || error.includes('Timeout')) {
      findings.push({
        category: 'timing',
        severity: 'medium',
        title: 'Test Timeout Detected',
        description: `Test "${failedTest.name}" failed due to timeout. This could indicate slow page load, missing elements, or network issues.`,
        evidence: [error],
        recommendation: 'Increase timeout values or investigate why the element/page is slow to load. Check network conditions and server response times.',
      });
    }
    
    // Selector not found patterns
    if (error.includes('not found') || error.includes('No element') || error.includes('selector')) {
      findings.push({
        category: 'bug',
        severity: 'high',
        title: 'Element Not Found',
        description: `Test "${failedTest.name}" failed because an expected element was not found. This could indicate a UI change or incorrect selector.`,
        evidence: [error],
        recommendation: 'Verify the selector is correct and the element exists on the page. Consider using data-testid attributes for more stable selectors.',
      });
    }
    
    // Assertion failures
    if (error.includes('Assertion') || error.includes('Expected') || error.includes('expected')) {
      findings.push({
        category: 'bug',
        severity: 'high',
        title: 'Assertion Failed',
        description: `Test "${failedTest.name}" failed an assertion. The actual value did not match the expected value.`,
        evidence: [error],
        recommendation: 'Review the expected vs actual values. This could indicate a genuine bug in the application or an outdated test expectation.',
      });
    }
    
    // Network errors
    if (error.includes('network') || error.includes('ECONNREFUSED') || error.includes('fetch')) {
      findings.push({
        category: 'environment',
        severity: 'critical',
        title: 'Network Error',
        description: `Test "${failedTest.name}" failed due to a network error. The target application may be unreachable.`,
        evidence: [error],
        recommendation: 'Verify the target application is running and accessible. Check network configuration and firewall rules.',
      });
    }
    
    // Authentication issues
    if (error.includes('401') || error.includes('403') || error.includes('unauthorized') || error.includes('forbidden')) {
      findings.push({
        category: 'data',
        severity: 'high',
        title: 'Authentication/Authorization Error',
        description: `Test "${failedTest.name}" failed due to authentication or authorization issues.`,
        evidence: [error],
        recommendation: 'Verify test credentials are valid and have the required permissions. Check if session/token has expired.',
      });
    }
    
    // If no patterns matched, create a generic finding
    if (findings.length === 0) {
      findings.push({
        category: 'unknown',
        severity: 'medium',
        title: 'Unclassified Failure',
        description: `Test "${failedTest.name}" failed with an unrecognized error pattern.`,
        evidence: [error || 'No error message available'],
        recommendation: 'Manual investigation required. Review the test logs and screenshots for more context.',
      });
    }
    
    return findings;
  }

  private async aiPoweredAnalysis(
    failedTest: { test_id: string; name: string; error?: string },
    evidence: { logs: string[]; sourceCode: Map<string, string> }
  ): Promise<Finding[]> {
    if (!this.anthropic) return [];
    
    const prompt = `You are a senior QA engineer analyzing a test failure. Analyze the following information and provide findings.

Test Name: ${failedTest.name}
Test ID: ${failedTest.test_id}
Error: ${failedTest.error || 'No error message'}

Event Logs:
${evidence.logs.slice(0, 5000)}

Relevant Source Files:
${Array.from(evidence.sourceCode.entries()).slice(0, 3).map(([file, content]) => 
  `--- ${file} ---\n${content.slice(0, 2000)}`
).join('\n\n')}

Provide your analysis in the following JSON format:
{
  "findings": [
    {
      "category": "bug|flaky_test|environment|data|timing|unknown",
      "severity": "critical|high|medium|low",
      "title": "Brief title",
      "description": "Detailed description",
      "recommendation": "What to do",
      "affected_files": ["file paths if applicable"],
      "suggested_fix": "Code fix if applicable"
    }
  ]
}

Only output valid JSON, no other text.`;

    try {
      const response = await this.anthropic.messages.create({
        model: 'claude-3-haiku-20240307',
        max_tokens: 2000,
        messages: [{ role: 'user', content: prompt }],
      });
      
      const content = response.content[0];
      if (content.type === 'text') {
        const parsed = JSON.parse(content.text);
        return parsed.findings.map((f: Finding) => ({
          ...f,
          evidence: [failedTest.error || 'AI analysis'],
        }));
      }
    } catch (error) {
      console.error(`[${AGENT_ID}] AI analysis parsing failed:`, error);
    }
    
    return [];
  }

  private generateSummary(findings: Finding[]): string {
    const bySeverity = {
      critical: findings.filter(f => f.severity === 'critical').length,
      high: findings.filter(f => f.severity === 'high').length,
      medium: findings.filter(f => f.severity === 'medium').length,
      low: findings.filter(f => f.severity === 'low').length,
    };
    
    const byCategory = findings.reduce((acc, f) => {
      acc[f.category] = (acc[f.category] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    
    return `Investigation found ${findings.length} issues: ${bySeverity.critical} critical, ${bySeverity.high} high, ${bySeverity.medium} medium, ${bySeverity.low} low. Categories: ${Object.entries(byCategory).map(([k, v]) => `${k}(${v})`).join(', ')}.`;
  }

  private generateNextSteps(findings: Finding[]): string[] {
    const steps: string[] = [];
    
    const critical = findings.filter(f => f.severity === 'critical');
    if (critical.length > 0) {
      steps.push(`URGENT: Address ${critical.length} critical issue(s) immediately`);
    }
    
    const bugs = findings.filter(f => f.category === 'bug');
    if (bugs.length > 0) {
      steps.push(`Fix ${bugs.length} bug(s) identified in the application`);
    }
    
    const flaky = findings.filter(f => f.category === 'flaky_test');
    if (flaky.length > 0) {
      steps.push(`Review and stabilize ${flaky.length} flaky test(s)`);
    }
    
    const env = findings.filter(f => f.category === 'environment');
    if (env.length > 0) {
      steps.push(`Investigate ${env.length} environment issue(s)`);
    }
    
    if (steps.length === 0) {
      steps.push('Review findings and prioritize fixes');
    }
    
    steps.push('Re-run tests after applying fixes');
    
    return steps;
  }

  private async saveReport(runId: string, report: InvestigationReport) {
    const runDir = path.join(SHARED_DIR, 'runs', runId);
    
    // Save JSON report
    await fs.writeFile(
      path.join(runDir, 'investigation.json'),
      JSON.stringify(report, null, 2)
    );
    
    // Save Markdown report
    const mdReport = `# Investigation Report

**Investigation ID:** ${report.investigation_id}
**Run ID:** ${report.run_id}
**Agent:** ${report.agent_id}
**Started:** ${report.started_at}
**Completed:** ${report.completed_at}
**Tests Analyzed:** ${report.failed_tests_analyzed}

## Summary

${report.summary}

## Findings

${report.findings.map((f, i) => `
### ${i + 1}. ${f.title}

- **Category:** ${f.category}
- **Severity:** ${f.severity}
- **Description:** ${f.description}
- **Recommendation:** ${f.recommendation}
${f.affected_files ? `- **Affected Files:** ${f.affected_files.join(', ')}` : ''}
${f.suggested_fix ? `
**Suggested Fix:**
\`\`\`
${f.suggested_fix}
\`\`\`
` : ''}
`).join('\n')}

## Next Steps

${report.next_steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}
`;
    
    await fs.writeFile(path.join(runDir, 'investigation.md'), mdReport);
  }

  async watchInbox() {
    const inboxDir = path.join(SHARED_DIR, 'inbox');
    await fs.mkdir(inboxDir, { recursive: true });
    
    console.log(`[${AGENT_ID}] Watching inbox for investigation requests`);
    
    const watcher = watch(path.join(inboxDir, 'investigation_*.json'), {
      persistent: true,
      ignoreInitial: false,
    });
    
    watcher.on('add', async (filePath: string) => {
      if (this.currentStatus.status === 'investigating') {
        console.log(`[${AGENT_ID}] Busy, will process later: ${filePath}`);
        return;
      }
      
      try {
        const content = await fs.readFile(filePath, 'utf-8');
        const request = InvestigationRequestSchema.parse(JSON.parse(content));
        
        // Move to in-progress
        const inProgressPath = filePath.replace('/inbox/', '/inbox/in-progress/');
        await fs.mkdir(path.dirname(inProgressPath), { recursive: true });
        await fs.rename(filePath, inProgressPath);
        
        await this.processInvestigation(request);
        
        // Move to completed
        const completedPath = filePath.replace('/inbox/', '/inbox/completed/');
        await fs.mkdir(path.dirname(completedPath), { recursive: true });
        await fs.rename(inProgressPath, completedPath);
        
      } catch (error) {
        console.error(`[${AGENT_ID}] Failed to process investigation:`, error);
      }
    });
  }

  getStatus(): AgentStatus {
    return this.currentStatus;
  }
}

// Express API for status
const app = express();
const agent = new InvestigationAgent();

app.get('/health', (req, res) => {
  res.json({ status: 'healthy', agent_id: AGENT_ID });
});

app.get('/status', (req, res) => {
  res.json(agent.getStatus());
});

// Start
async function main() {
  await agent.initialize();
  await agent.watchInbox();
  
  app.listen(STATUS_PORT, () => {
    console.log(`[${AGENT_ID}] Status API listening on port ${STATUS_PORT}`);
  });
  
  // Heartbeat interval
  setInterval(async () => {
    const agentDir = path.join(SHARED_DIR, 'agents', AGENT_ID);
    const heartbeat = {
      ...agent.getStatus(),
      timestamp: new Date().toISOString(),
    };
    await fs.writeFile(path.join(agentDir, 'heartbeat.json'), JSON.stringify(heartbeat, null, 2));
  }, 10000);
}

main().catch(console.error);
