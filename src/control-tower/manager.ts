import { randomUUID } from "node:crypto";
import type {
  AgentGroupConfig,
  AgentGroupStatus,
  ApprovalRequest,
  ControlTowerCommand,
  ControlTowerConfig,
  ControlTowerStatus,
} from "./types.js";

export class ControlTowerManager {
  private config: ControlTowerConfig;
  private approvalQueue: Map<string, ApprovalRequest> = new Map();
  private commandQueue: Map<string, ControlTowerCommand> = new Map();
  private groupStatus: Map<string, AgentGroupStatus> = new Map();

  constructor(config: ControlTowerConfig) {
    this.config = config;
    this.initializeGroups();
  }

  private initializeGroups(): void {
    for (const group of this.config.groups) {
      this.groupStatus.set(group.id, {
        groupId: group.id,
        type: group.type,
        name: group.name,
        agentCount: group.agents.length,
        activeAgents: 0,
        status: "healthy",
        pendingApprovals: 0,
      });
    }
  }

  /**
   * Get all configured agent groups
   */
  getGroups(): AgentGroupConfig[] {
    return this.config.groups;
  }

  /**
   * Get a specific agent group by ID
   */
  getGroup(groupId: string): AgentGroupConfig | undefined {
    return this.config.groups.find((g) => g.id === groupId);
  }

  /**
   * Get all agents in a group
   */
  getGroupAgents(groupId: string): string[] {
    const group = this.getGroup(groupId);
    return group?.agents ?? [];
  }

  /**
   * Create an approval request for a sensitive action
   */
  createApprovalRequest(
    groupId: string,
    agentId: string,
    action: string,
    description?: string,
  ): ApprovalRequest {
    const group = this.getGroup(groupId);
    if (!group) {
      throw new Error(`Group not found: ${groupId}`);
    }

    const id = randomUUID();
    const now = Date.now();
    const expiresAt = now + 24 * 60 * 60 * 1000; // 24 hours

    const request: ApprovalRequest = {
      id,
      groupId,
      agentId,
      action,
      description,
      requestedAt: now,
      expiresAt,
      status: "pending",
    };

    this.approvalQueue.set(id, request);

    // Update group pending approvals
    const status = this.groupStatus.get(groupId);
    if (status) {
      status.pendingApprovals = Array.from(this.approvalQueue.values()).filter(
        (r) => r.groupId === groupId && r.status === "pending",
      ).length;
    }

    return request;
  }

  /**
   * Approve a pending request
   */
  approveRequest(requestId: string, approvedBy: string, reason?: string): ApprovalRequest {
    const request = this.approvalQueue.get(requestId);
    if (!request) {
      throw new Error(`Approval request not found: ${requestId}`);
    }

    if (request.status !== "pending") {
      throw new Error(`Request is not pending: ${request.status}`);
    }

    request.status = "approved";
    request.approvedBy = approvedBy;
    request.approvedAt = Date.now();
    request.reason = reason;

    this.approvalQueue.set(requestId, request);

    // Update group pending approvals
    const status = this.groupStatus.get(request.groupId);
    if (status) {
      status.pendingApprovals = Array.from(this.approvalQueue.values()).filter(
        (r) => r.groupId === request.groupId && r.status === "pending",
      ).length;
    }

    return request;
  }

  /**
   * Reject a pending request
   */
  rejectRequest(requestId: string, rejectedBy: string, reason: string): ApprovalRequest {
    const request = this.approvalQueue.get(requestId);
    if (!request) {
      throw new Error(`Approval request not found: ${requestId}`);
    }

    if (request.status !== "pending") {
      throw new Error(`Request is not pending: ${request.status}`);
    }

    request.status = "rejected";
    request.approvedBy = rejectedBy;
    request.approvedAt = Date.now();
    request.reason = reason;

    this.approvalQueue.set(requestId, request);

    // Update group pending approvals
    const status = this.groupStatus.get(request.groupId);
    if (status) {
      status.pendingApprovals = Array.from(this.approvalQueue.values()).filter(
        (r) => r.groupId === request.groupId && r.status === "pending",
      ).length;
    }

    return request;
  }

  /**
   * Get pending approval requests for a group
   */
  getPendingApprovals(groupId?: string): ApprovalRequest[] {
    return Array.from(this.approvalQueue.values()).filter((r) => {
      if (groupId && r.groupId !== groupId) return false;
      return r.status === "pending" && r.expiresAt > Date.now();
    });
  }

  /**
   * Queue a command for execution
   */
  queueCommand(
    groupId: string,
    command: string,
    params?: Record<string, unknown>,
    agentId?: string,
  ): ControlTowerCommand {
    const id = randomUUID();
    const group = this.getGroup(groupId);
    if (!group) {
      throw new Error(`Group not found: ${groupId}`);
    }

    const requiresApproval = group.approvalRequired ?? false;

    const cmd: ControlTowerCommand = {
      id,
      groupId,
      agentId,
      command,
      params,
      requiresApproval,
      createdAt: Date.now(),
      status: "pending",
    };

    this.commandQueue.set(id, cmd);

    if (requiresApproval) {
      this.createApprovalRequest(groupId, agentId || "", command, JSON.stringify(params));
    }

    return cmd;
  }

  /**
   * Execute a queued command
   */
  executeCommand(commandId: string): ControlTowerCommand {
    const cmd = this.commandQueue.get(commandId);
    if (!cmd) {
      throw new Error(`Command not found: ${commandId}`);
    }

    if (cmd.status !== "pending") {
      throw new Error(`Command is not pending: ${cmd.status}`);
    }

    cmd.status = "executing";
    this.commandQueue.set(commandId, cmd);

    // Simulate command execution
    try {
      cmd.status = "completed";
      cmd.result = { success: true, message: `Command ${cmd.command} executed` };
    } catch (err) {
      cmd.status = "failed";
      cmd.error = String(err);
    }

    this.commandQueue.set(commandId, cmd);
    return cmd;
  }

  /**
   * Get status of all groups
   */
  getStatus(): ControlTowerStatus {
    const groups = Array.from(this.groupStatus.values());
    const totalAgents = groups.reduce((sum, g) => sum + g.agentCount, 0);
    const activeAgents = groups.reduce((sum, g) => sum + g.activeAgents, 0);
    const pendingApprovals = this.getPendingApprovals().length;

    const health =
      groups.some((g) => g.status === "error")
        ? "error"
        : groups.some((g) => g.status === "degraded")
          ? "degraded"
          : "healthy";

    return {
      timestamp: Date.now(),
      groups,
      totalAgents,
      activeAgents,
      pendingApprovals,
      health,
    };
  }

  /**
   * Get status of a specific group
   */
  getGroupStatus(groupId: string): AgentGroupStatus | undefined {
    return this.groupStatus.get(groupId);
  }

  /**
   * Update group status
   */
  updateGroupStatus(groupId: string, updates: Partial<AgentGroupStatus>): AgentGroupStatus {
    const status = this.groupStatus.get(groupId);
    if (!status) {
      throw new Error(`Group status not found: ${groupId}`);
    }

    Object.assign(status, updates);
    this.groupStatus.set(groupId, status);
    return status;
  }

  /**
   * Get all approval requests
   */
  getAllApprovals(): ApprovalRequest[] {
    return Array.from(this.approvalQueue.values());
  }

  /**
   * Get all queued commands
   */
  getAllCommands(): ControlTowerCommand[] {
    return Array.from(this.commandQueue.values());
  }
}
