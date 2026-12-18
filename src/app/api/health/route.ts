import { NextResponse } from "next/server";
export function GET() {
  return NextResponse.json({ ok: true, service: "crewdeck", mode: "demo+byok", time: new Date().toISOString() });
}
