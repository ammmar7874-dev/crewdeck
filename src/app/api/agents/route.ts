import { NextResponse } from "next/server";
import { SEED_AGENTS } from "@/lib/seed";
export function GET() {
  return NextResponse.json({ count: SEED_AGENTS.length, agents: SEED_AGENTS });
}
