# Moltbot Control Tower

The **Control Tower** is an AI-powered orchestration system that manages multiple agent groups (social media, test, enterprise, research) with centralized command dispatch, approval queues, and human oversight.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    HUMAN OPERATOR                           │
│              (WhatsApp/Email/Slack)                         │
└────────────────────┬────────────────────────────────────────┘
                     │ Approval Decisions
                     ▼
┌─────────────────────────────────────────────────────────────┐
│                  CONTROL TOWER (AI)                         │
│  ┌──────────────┬──────────────┬──────────────┐             │
│  │ AI Core      │ Orchestrator │ Policy Engine│             │
│  ├──────────────┼──────────────┼──────────────┤             │
│  │ Approval Q   │ LLM Router   │ Telemetry    │             │
│  └──────────────┴──────────────┴──────────────┘             │
└────────┬──────────┬──────────────┬──────────────┬────────────┘
         │          │              │              │
    ┌────▼──┐  ┌───▼────┐  ┌──────▼──┐  ┌──────▼──┐
    │Social │  │ Test   │  │Enterprise│  │Research│
    │Media  │  │Agents  │  │Agents    │  │Agents  │
    └───────┘  └────────┘  └──────────┘  └────────┘
```

## Agent Groups

### 1. Social Media Group
- **Agents**: Facebook, Instagram, LinkedIn
- **LLM**: Anthropic Claude (cloud)
- **Mode**: Read-only (monitoring only)
- **Approval**: Not required
- **Use Cases**:
  - Collect posts matching criteria
  - Send digests via WhatsApp/email
  - Monitor engagement metrics
  - Track trends and sentiment

### 2. Test Group
- **Agents**: Test Runner, Test Validator, Test Reporter
- **LLM**: Local (Ollama, llama.cpp)
- **Mode**: Read-write
- **Approval**: Not required
- **Use Cases**:
  - Automated test execution
  - Test result validation
  - CI/CD integration
  - Performance benchmarking

### 3. Enterprise Group
- **Agents**: Salesforce, SAP, Workday
- **LLM**: Azure OpenAI (enterprise)
- **Mode**: Read-write
- **Approval**: **Required** for sensitive operations
- **Use Cases**:
  - CRM record updates
  - ERP transactions
  - HR system integration
  - Financial operations

### 4. Research Group
- **Agents**: RAG Agent, Fine-tuned Model, Local LLM Test
- **LLM**: Mixed (local + cloud)
- **Mode**: Read-write
- **Approval**: Not required
- **Use Cases**:
  - Experimental features
  - Model fine-tuning
  - Knowledge base testing
  - ML research

## CLI Commands

### View Control Tower Status
```bash
moltbot tower status
```

Output:
```
🦞 Control Tower Status
════════════════════════════════════════════════════════════
Timestamp: 2026-02-09T23:35:00.000Z
Health: HEALTHY
Total Agents: 13
Active Agents: 8
Pending Approvals: 2

📊 Agent Groups:
────────────────────────────────────────────────────────────

  Social Media Agents (social-media)
    ID: social-media
    Agents: 3 (2 active)
    Status: healthy
    Pending Approvals: 0

  Test Automation Agents (test)
    ID: test
    Agents: 3 (3 active)
    Status: healthy
    Pending Approvals: 0

  Enterprise Integration Agents (enterprise)
    ID: enterprise
    Agents: 3 (2 active)
    Status: healthy
    Pending Approvals: 2

  Research & Experimentation (research)
    ID: research
    Agents: 4 (1 active)
    Status: degraded
    Pending Approvals: 0
```

### List All Agent Groups
```bash
moltbot tower groups
```

### View Pending Approvals
```bash
moltbot tower approvals
moltbot tower approvals --group enterprise
```

### Approve a Request
```bash
moltbot tower approve <requestId> --by admin --reason "Approved for production"
```

### Reject a Request
```bash
moltbot tower reject <requestId> --by admin --reason "Requires additional validation"
```

## Gateway API

The Control Tower exposes a WebSocket/HTTP API for programmatic access:

### Get Control Tower Status
```json
{
  "method": "tower.status",
  "params": {}
}
```

Response:
```json
{
  "timestamp": 1707500100000,
  "groups": [...],
  "totalAgents": 13,
  "activeAgents": 8,
  "pendingApprovals": 2,
  "health": "healthy"
}
```

### List Agent Groups
```json
{
  "method": "tower.groups",
  "params": {}
}
```

### Get Specific Group
```json
{
  "method": "tower.group.get",
  "params": {
    "groupId": "enterprise"
  }
}
```

### List Pending Approvals
```json
{
  "method": "tower.approvals.list",
  "params": {
    "groupId": "enterprise"
  }
}
```

### Create Approval Request
```json
{
  "method": "tower.approval.create",
  "params": {
    "groupId": "enterprise",
    "agentId": "salesforce",
    "action": "update_crm_record",
    "description": "Update customer record with new contact info"
  }
}
```

### Approve Request
```json
{
  "method": "tower.approval.approve",
  "params": {
    "requestId": "uuid-here",
    "approvedBy": "admin@company.com",
    "reason": "Approved for production deployment"
  }
}
```

### Reject Request
```json
{
  "method": "tower.approval.reject",
  "params": {
    "requestId": "uuid-here",
    "rejectedBy": "admin@company.com",
    "reason": "Requires additional validation before proceeding"
  }
}
```

## Approval Workflow

1. **Request Creation**: Agent group requests approval for sensitive action
2. **Queue**: Request added to approval queue with 24-hour expiration
3. **Notification**: Human operator notified via WhatsApp/Email/Slack
4. **Decision**: Operator approves or rejects with reason
5. **Execution**: Approved commands execute; rejected ones are logged
6. **Audit**: All decisions tracked in telemetry

## Configuration

Edit `moltbot.json` to configure Control Tower:

```json
{
  "controlTower": {
    "enabled": true,
    "groups": [
      {
        "id": "social-media",
        "type": "social-media",
        "name": "Social Media Agents",
        "agents": ["facebook", "instagram", "linkedin"],
        "llmProvider": "anthropic",
        "readOnlyMode": true,
        "approvalRequired": false
      }
    ],
    "approvalQueue": {
      "enabled": true,
      "channels": ["whatsapp", "email", "slack"]
    },
    "telemetry": {
      "enabled": true,
      "logLevel": "info"
    }
  }
}
```

## LLM Routing

The Control Tower routes commands to different LLM providers based on group configuration:

- **Anthropic**: Cloud-based, high-quality reasoning (social media, general)
- **OpenAI**: GPT-4 for complex tasks
- **Google**: Gemini for multimodal tasks
- **Azure OpenAI**: Enterprise-managed, compliance-focused
- **Local (Ollama/llama.cpp)**: Private, low-latency, cost-effective
- **vLLM**: Batch processing, high throughput

## Telemetry & Monitoring

Control Tower logs all operations:

```
[tower] Group: social-media, Status: healthy, Active: 2/3
[tower] Approval created: req-123, Group: enterprise, Expires: 24h
[tower] Approval approved: req-123, By: admin@company.com
[tower] Command executed: facebook-digest, Result: 42 posts collected
```

## Security & Compliance

- **Read-only mode**: Social media agents cannot modify data
- **Approval gates**: Enterprise operations require human approval
- **Audit trail**: All decisions logged with timestamps and user info
- **Expiration**: Approval requests expire after 24 hours
- **Rate limiting**: Prevent abuse with per-group rate limits

## Scaling

The Control Tower can manage:
- **Unlimited agent groups**: Add new groups dynamically
- **Hundreds of agents**: Efficient group-based orchestration
- **Approval queues**: Handle high-volume approval requests
- **Multi-region**: Deploy Control Tower per region or globally

## Troubleshooting

### No pending approvals showing
- Check if group has `approvalRequired: true`
- Verify approval queue is enabled
- Check notification channels are configured

### Agents not responding
- Verify agents are running: `moltbot agents status`
- Check group membership in config
- Review gateway logs for errors

### Approval requests expiring
- Default expiration is 24 hours
- Approve/reject promptly to prevent expiration
- Configure longer expiration in telemetry settings
