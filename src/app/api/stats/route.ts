import { NextResponse } from "next/server";
import { SEED_AGENTS, SEED_RUNS, SEED_TASKS } from "@/lib/seed";
export function GET() {
  const done = SEED_RUNS.filter((r) => r.status === "completed");
  return NextResponse.json({
    agents: SEED_AGENTS.length,
    tasks: SEED_TASKS.length,
    runs: SEED_RUNS.length,
    successRate: Math.round((done.length / SEED_RUNS.length) * 100),
    avgDurationMs: Math.round(SEED_RUNS.reduce((s, r) => s + r.durationMs, 0) / SEED_RUNS.length),
    totalTokens: SEED_RUNS.reduce((s, r) => s + r.steps.reduce((a, x) => a + x.tokens, 0), 0),
  });
}
