import type { ControlTowerConfig } from "../control-tower/types.js";

export type ControlTowerConfigSchema = ControlTowerConfig;

export function validateControlTowerConfig(config: unknown): config is ControlTowerConfig {
  if (!config || typeof config !== "object") return false;

  const cfg = config as Record<string, unknown>;

  // Check enabled flag
  if (typeof cfg.enabled !== "boolean") return false;

  // Check groups
  if (!Array.isArray(cfg.groups)) return false;

  for (const group of cfg.groups) {
    if (!group || typeof group !== "object") return false;

    const g = group as Record<string, unknown>;
    if (typeof g.id !== "string" || !g.id.trim()) return false;
    if (typeof g.type !== "string" || !g.type.trim()) return false;
    if (typeof g.name !== "string" || !g.name.trim()) return false;
    if (!Array.isArray(g.agents)) return false;

    for (const agent of g.agents) {
      if (typeof agent !== "string" || !agent.trim()) return false;
    }
  }

  return true;
}
