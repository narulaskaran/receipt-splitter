/**
 * @jest-environment node
 */
import { NextRequest, NextResponse } from "next/server";
import { POST } from "./route";
import { POST as parseReceipt } from "@/app/api/parse-receipt/route";

jest.mock("@/app/api/parse-receipt/route", () => ({ POST: jest.fn() }));

describe("POST /api/v1/parse-receipt", () => {
  it("returns the parse-receipt response with X-API-Version: 1", async () => {
    jest.mocked(parseReceipt).mockResolvedValue(
      NextResponse.json({ error: "Rate limited" }, { status: 429 })
    );
    const request = new NextRequest("http://localhost/api/v1/parse-receipt", { method: "POST" });

    const response = await POST(request);

    expect(parseReceipt).toHaveBeenCalledWith(request);
    expect(response.status).toBe(429);
    expect(response.headers.get("X-API-Version")).toBe("1");
    expect(await response.json()).toEqual({ error: "Rate limited" });
  });
});
