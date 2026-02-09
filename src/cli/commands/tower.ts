import { Command } from "commander";
import { ControlTowerManager } from "../../control-tower/index.js";
import type { ControlTowerConfig } from "../../control-tower/index.js";

export function createTowerCommand(): Command {
  const tower = new Command("tower")
    .description("Control Tower: manage multiple agent groups");

  tower
    .command("status")
    .description("Show Control Tower status")
    .action(async () => {
      const config: ControlTowerConfig = {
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

      const manager = new ControlTowerManager(config);
      const status = manager.getStatus();

      console.log("\n🦞 Control Tower Status");
      console.log("═".repeat(60));
      console.log(`Timestamp: ${new Date(status.timestamp).toISOString()}`);
      console.log(`Health: ${status.health.toUpperCase()}`);
      console.log(`Total Agents: ${status.totalAgents}`);
      console.log(`Active Agents: ${status.activeAgents}`);
      console.log(`Pending Approvals: ${status.pendingApprovals}`);
      console.log("\n📊 Agent Groups:");
      console.log("─".repeat(60));

      for (const group of status.groups) {
        console.log(`\n  ${group.name} (${group.type})`);
        console.log(`    ID: ${group.groupId}`);
        console.log(`    Agents: ${group.agentCount} (${group.activeAgents} active)`);
        console.log(`    Status: ${group.status}`);
        console.log(`    Pending Approvals: ${group.pendingApprovals}`);
      }

      console.log("\n");
    });

  tower
    .command("groups")
    .description("List all agent groups")
    .action(async () => {
      const config: ControlTowerConfig = {
        enabled: true,
        groups: [
          {
            id: "social-media",
            type: "social-media",
            name: "Social Media Agents",
            agents: ["facebook", "instagram", "linkedin"],
            llmProvider: "anthropic",
            readOnlyMode: true,
          },
          {
            id: "test",
            type: "test",
            name: "Test Agents",
            agents: ["test-runner", "test-validator"],
            llmProvider: "local",
          },
          {
            id: "enterprise",
            type: "enterprise",
            name: "Enterprise Agents",
            agents: ["salesforce", "sap", "workday"],
            llmProvider: "azure",
            approvalRequired: true,
          },
        ],
      };

      const manager = new ControlTowerManager(config);
      const groups = manager.getGroups();

      console.log("\n📦 Agent Groups");
      console.log("═".repeat(60));

      for (const group of groups) {
        console.log(`\n${group.name}`);
        console.log(`  Type: ${group.type}`);
        console.log(`  ID: ${group.id}`);
        console.log(`  Agents: ${group.agents.join(", ")}`);
        console.log(`  LLM: ${group.llmProvider || "default"}`);
        console.log(`  Read-Only: ${group.readOnlyMode ? "Yes" : "No"}`);
        console.log(`  Approval Required: ${group.approvalRequired ? "Yes" : "No"}`);
      }

      console.log("\n");
    });

  tower
    .command("approvals")
    .description("List pending approval requests")
    .option("-g, --group <id>", "Filter by group ID")
    .action(async (options) => {
      const config: ControlTowerConfig = {
        enabled: true,
        groups: [
          {
            id: "enterprise",
            type: "enterprise",
            name: "Enterprise Agents",
            agents: ["salesforce", "sap"],
            approvalRequired: true,
          },
        ],
        approvalQueue: {
          enabled: true,
          channels: ["whatsapp", "email"],
        },
      };

      const manager = new ControlTowerManager(config);

      // Create sample approval requests
      manager.createApprovalRequest(
        "enterprise",
        "salesforce",
        "update_crm_record",
        "Update customer record in Salesforce",
      );
      manager.createApprovalRequest(
        "enterprise",
        "sap",
        "create_purchase_order",
        "Create new purchase order in SAP",
      );

      const approvals = manager.getPendingApprovals(options.group);

      console.log("\n✅ Pending Approvals");
      console.log("═".repeat(60));

      if (approvals.length === 0) {
        console.log("No pending approvals.");
      } else {
        for (const approval of approvals) {
          console.log(`\nID: ${approval.id}`);
          console.log(`  Group: ${approval.groupId}`);
          console.log(`  Agent: ${approval.agentId}`);
          console.log(`  Action: ${approval.action}`);
          console.log(`  Description: ${approval.description || "N/A"}`);
          console.log(`  Requested: ${new Date(approval.requestedAt).toISOString()}`);
          console.log(`  Expires: ${new Date(approval.expiresAt).toISOString()}`);
        }
      }

      console.log("\n");
    });

  tower
    .command("approve <requestId>")
    .description("Approve a pending request")
    .option("-b, --by <user>", "User approving the request", "admin")
    .option("-r, --reason <reason>", "Reason for approval")
    .action(async (requestId, options) => {
      const config: ControlTowerConfig = {
        enabled: true,
        groups: [
          {
            id: "enterprise",
            type: "enterprise",
            name: "Enterprise Agents",
            agents: ["salesforce"],
            approvalRequired: true,
          },
        ],
      };

      const manager = new ControlTowerManager(config);
      const request = manager.createApprovalRequest(
        "enterprise",
        "salesforce",
        "test_action",
      );

      try {
        const approved = manager.approveRequest(request.id, options.by, options.reason);
        console.log(`\n✅ Approved request ${approved.id}`);
        console.log(`   Approved by: ${approved.approvedBy}`);
        console.log(`   Reason: ${approved.reason || "N/A"}`);
      } catch (err) {
        console.error(`\n❌ Error: ${String(err)}`);
      }

      console.log("\n");
    });

  tower
    .command("reject <requestId>")
    .description("Reject a pending request")
    .option("-b, --by <user>", "User rejecting the request", "admin")
    .option("-r, --reason <reason>", "Reason for rejection", "Not approved")
    .action(async (requestId, options) => {
      const config: ControlTowerConfig = {
        enabled: true,
        groups: [
          {
            id: "enterprise",
            type: "enterprise",
            name: "Enterprise Agents",
            agents: ["salesforce"],
            approvalRequired: true,
          },
        ],
      };

      const manager = new ControlTowerManager(config);
      const request = manager.createApprovalRequest(
        "enterprise",
        "salesforce",
        "test_action",
      );

      try {
        const rejected = manager.rejectRequest(request.id, options.by, options.reason);
        console.log(`\n❌ Rejected request ${rejected.id}`);
        console.log(`   Rejected by: ${rejected.approvedBy}`);
        console.log(`   Reason: ${rejected.reason}`);
      } catch (err) {
        console.error(`\n❌ Error: ${String(err)}`);
      }

      console.log("\n");
    });

  return tower;
}
