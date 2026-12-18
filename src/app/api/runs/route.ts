import { NextResponse } from "next/server";
import { SEED_RUNS } from "@/lib/seed";
export function GET() {
  return NextResponse.json({
    count: SEED_RUNS.length,
    runs: SEED_RUNS.map(({ steps, deliverable, ...r }) => ({ ...r, stepCount: steps.length })),
  });
}
