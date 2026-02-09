/**
 * Control Tower: AI-powered orchestration of multiple agent groups
 * Manages social media, test, enterprise, and other agent clusters
 * with human-in-the-loop approval for sensitive decisions
 */

export type AgentGroupType = "social-media" | "test" | "enterprise" | "research" | "custom";

export interface AgentGroupConfig {
  id: string;
  type: AgentGroupType;
  name: string;
  description?: string;
  agents: string[]; // agent IDs in this group
  llmProvider?: "anthropic" | "openai" | "google" | "local" | "azure" | "bedrock";
  readOnlyMode?: boolean;
  approvalRequired?: boolean; // require human approval for sensitive actions
  tags?: string[];
}

export interface ControlTowerConfig {
  enabled: boolean;
  groups: AgentGroupConfig[];
  approvalQueue?: {
    enabled: boolean;
    channels?: string[]; // notification channels (whatsapp, email, slack)
  };
  telemetry?: {
    enabled: boolean;
    logLevel?: "debug" | "info" | "warn" | "error";
  };
}

export interface ApprovalRequest {
  id: string;
  groupId: string;
  agentId: string;
  action: string;
  description?: string;
  requestedAt: number;
  expiresAt: number;
  status: "pending" | "approved" | "rejected" | "expired";
  approvedBy?: string;
  approvedAt?: number;
  reason?: string;
}

export interface AgentGroupStatus {
  groupId: string;
  type: AgentGroupType;
  name: string;
  agentCount: number;
  activeAgents: number;
  lastActivity?: number;
  status: "healthy" | "degraded" | "error";
  pendingApprovals: number;
}

export interface ControlTowerStatus {
  timestamp: number;
  groups: AgentGroupStatus[];
  totalAgents: number;
  activeAgents: number;
  pendingApprovals: number;
  health: "healthy" | "degraded" | "error";
}

export interface ControlTowerCommand {
  id: string;
  groupId: string;
  agentId?: string;
  command: string;
  params?: Record<string, unknown>;
  requiresApproval: boolean;
  createdAt: number;
  status: "pending" | "executing" | "completed" | "failed";
  result?: unknown;
  error?: string;
}
