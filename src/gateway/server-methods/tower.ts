import { ControlTowerManager } from "../../control-tower/index.js";
import type {
  ControlTowerConfig,
  ControlTowerStatus,
  ApprovalRequest,
  AgentGroupConfig,
} from "../../control-tower/index.js";
import {
  ErrorCodes,
  errorShape,
  formatValidationErrors,
} from "../protocol/index.js";
import type { GatewayRequestHandlers } from "./types.js";

// Global Control Tower instance
let towerManager: ControlTowerManager | null = null;

function getTowerManager(): ControlTowerManager {
  if (!towerManager) {
    const defaultConfig: ControlTowerConfig = {
      enabled: true,
      groups: [
        {
          id: "social-media",
          type: "social-media",
          name: "Social Media Agents",
          description: "Facebook, Instagram, LinkedIn automation",
          agents: ["facebook", "instagram", "linkedin"],
          llmProvider: "anthropic",
          readOnlyMode: true,
          approvalRequired: false,
          tags: ["social", "automation"],
        },
        {
          id: "test",
          type: "test",
          name: "Test Agents",
          description: "Test automation and validation",
          agents: ["test-runner", "test-validator"],
          llmProvider: "local",
          readOnlyMode: false,
          approvalRequired: false,
          tags: ["testing", "qa"],
        },
        {
          id: "enterprise",
          type: "enterprise",
          name: "Enterprise Agents",
          description: "Salesforce, SAP, Workday integration",
          agents: ["salesforce", "sap", "workday"],
          llmProvider: "azure",
          readOnlyMode: false,
          approvalRequired: true,
          tags: ["enterprise", "crm"],
        },
      ],
      approvalQueue: {
        enabled: true,
        channels: ["whatsapp", "email", "slack"],
      },
      telemetry: {
        enabled: true,
        logLevel: "info",
      },
    };

    towerManager = new ControlTowerManager(defaultConfig);
  }
  return towerManager;
}

export const towerHandlers: GatewayRequestHandlers = {
  "tower.status": ({ respond }) => {
    try {
      const manager = getTowerManager();
      const status = manager.getStatus();
      respond(true, status, undefined);
    } catch (err) {
      respond(
        false,
        undefined,
        errorShape(ErrorCodes.UNAVAILABLE, String(err)),
      );
    }
  },

  "tower.groups": ({ respond }) => {
    try {
      const manager = getTowerManager();
      const groups = manager.getGroups();
      respond(true, { groups }, undefined);
    } catch (err) {
      respond(
        false,
        undefined,
        errorShape(ErrorCodes.UNAVAILABLE, String(err)),
      );
    }
  },

  "tower.group.get": ({ params, respond }) => {
    try {
      const p = params as Record<string, unknown>;
      const groupId = typeof p.groupId === "string" ? p.groupId.trim() : "";

      if (!groupId) {
        respond(
          false,
          undefined,
          errorShape(ErrorCodes.INVALID_REQUEST, "groupId is required"),
        );
        return;
      }

      const manager = getTowerManager();
      const group = manager.getGroup(groupId);

      if (!group) {
        respond(
          false,
          undefined,
          errorShape(ErrorCodes.INVALID_REQUEST, `Group not found: ${groupId}`),
        );
        return;
      }

      respond(true, group, undefined);
    } catch (err) {
      respond(
        false,
        undefined,
        errorShape(ErrorCodes.UNAVAILABLE, String(err)),
      );
    }
  },

  "tower.approvals.list": ({ params, respond }) => {
    try {
      const p = params as Record<string, unknown>;
      const groupId = typeof p.groupId === "string" ? p.groupId.trim() : undefined;

      const manager = getTowerManager();
      const approvals = manager.getPendingApprovals(groupId);

      respond(true, { approvals }, undefined);
    } catch (err) {
      respond(
        false,
        undefined,
        errorShape(ErrorCodes.UNAVAILABLE, String(err)),
      );
    }
  },

  "tower.approval.create": ({ params, respond }) => {
    try {
      const p = params as Record<string, unknown>;
      const groupId = typeof p.groupId === "string" ? p.groupId.trim() : "";
      const agentId = typeof p.agentId === "string" ? p.agentId.trim() : "";
      const action = typeof p.action === "string" ? p.action.trim() : "";
      const description = typeof p.description === "string" ? p.description.trim() : undefined;

      if (!groupId || !agentId || !action) {
        respond(
          false,
          undefined,
          errorShape(
            ErrorCodes.INVALID_REQUEST,
            "groupId, agentId, and action are required",
          ),
        );
        return;
      }

      const manager = getTowerManager();
      const approval = manager.createApprovalRequest(groupId, agentId, action, description);

      respond(true, approval, undefined);
    } catch (err) {
      respond(
        false,
        undefined,
        errorShape(ErrorCodes.UNAVAILABLE, String(err)),
      );
    }
  },

  "tower.approval.approve": ({ params, respond }) => {
    try {
      const p = params as Record<string, unknown>;
      const requestId = typeof p.requestId === "string" ? p.requestId.trim() : "";
      const approvedBy = typeof p.approvedBy === "string" ? p.approvedBy.trim() : "admin";
      const reason = typeof p.reason === "string" ? p.reason.trim() : undefined;

      if (!requestId) {
        respond(
          false,
          undefined,
          errorShape(ErrorCodes.INVALID_REQUEST, "requestId is required"),
        );
        return;
      }

      const manager = getTowerManager();
      const approval = manager.approveRequest(requestId, approvedBy, reason);

      respond(true, approval, undefined);
    } catch (err) {
      respond(
        false,
        undefined,
        errorShape(ErrorCodes.UNAVAILABLE, String(err)),
      );
    }
  },

  "tower.approval.reject": ({ params, respond }) => {
    try {
      const p = params as Record<string, unknown>;
      const requestId = typeof p.requestId === "string" ? p.requestId.trim() : "";
      const rejectedBy = typeof p.rejectedBy === "string" ? p.rejectedBy.trim() : "admin";
      const reason = typeof p.reason === "string" ? p.reason.trim() : "Not approved";

      if (!requestId) {
        respond(
          false,
          undefined,
          errorShape(ErrorCodes.INVALID_REQUEST, "requestId is required"),
        );
        return;
      }

      const manager = getTowerManager();
      const approval = manager.rejectRequest(requestId, rejectedBy, reason);

      respond(true, approval, undefined);
    } catch (err) {
      respond(
        false,
        undefined,
        errorShape(ErrorCodes.UNAVAILABLE, String(err)),
      );
    }
  },
};
