import { NextRequest } from "next/server";
import { POST as parseReceipt } from "@/app/api/parse-receipt/route";

// Stable path for native apps. Same handler and contract as /api/parse-receipt
// (spec/api/parse-receipt.schema.json); change it only in a new version.
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const response = await parseReceipt(request);
  response.headers.set("X-API-Version", "1");
  return response;
}
