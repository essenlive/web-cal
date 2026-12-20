import { NextResponse } from "next/server";
import { importConfig, isImportableConfig } from "../../../../server/config/import";
import { authenticate } from "../../../../server/auth";

export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }

  if (!isImportableConfig(body)) {
    return NextResponse.json(
      { error: "Request body does not match the expected settings-export shape" },
      { status: 400 },
    );
  }

  const db = auth.db;
  const result = importConfig(db, body);
  return NextResponse.json(result, { status: 200 });
}
