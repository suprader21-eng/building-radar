import { NextResponse } from "next/server";
import { sql } from "@/lib/server/db";

export async function GET() {
  try {
    await sql`select 1`;
    return NextResponse.json({ ok: true, db: "up" });
  } catch {
    return NextResponse.json({ ok: false, db: "down" }, { status: 503 });
  }
}
