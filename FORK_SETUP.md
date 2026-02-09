# Fork Setup Instructions

Your local repo currently has:
- ✅ `upstream` → https://github.com/openclaw/openclaw.git (read-only)
- ✅ `origin` → https://github.com/clickonsol/openclaw.git (your fork)

## Setup Complete

Your fork is properly configured. Use these commands to sync:

```bash
# Quick sync
./scripts/sync-upstream.sh

# Or manually
git fetch upstream main
git checkout main && git pull upstream main && git push origin main
git checkout work && git merge main && git push origin work
```

See GIT_WORKFLOW.md for detailed instructions.
