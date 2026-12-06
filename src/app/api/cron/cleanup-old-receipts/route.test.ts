/**
 * @jest-environment node
 *
 * Runs the cleanup route against the real storage module with a mocked
 * UploadThing SDK, so nothing here can reach (or delete from) a real app.
 */
const mockListFiles = jest.fn();
const mockDeleteFiles = jest.fn();

jest.mock("uploadthing/server", () => ({
  UTApi: jest.fn(() => ({
    listFiles: (...args: unknown[]) => mockListFiles(...args),
    deleteFiles: (...args: unknown[]) => mockDeleteFiles(...args),
  })),
  UTFile: jest.fn(),
}));
jest.mock("@/lib/webhook-notifications", () => ({
  sendErrorNotification: jest.fn(),
}));

import { NextRequest } from "next/server";
import { sendErrorNotification } from "@/lib/webhook-notifications";
import { GET } from "./route";

const NOW = new Date("2026-06-15T03:00:00Z").getTime();
const DAY_MS = 24 * 60 * 60 * 1000;

interface StoredFile {
  key: string;
  customId: string | null;
  name: string;
  uploadedAt: number;
}

interface ListOptions {
  limit?: number;
  offset?: number;
}

function makeFiles(
  count: number,
  ageInDays: number,
  prefix = "file"
): StoredFile[] {
  return Array.from({ length: count }, (_, i) => ({
    key: `${prefix}-${i}`,
    customId: `receipts/session/${prefix}-${i}`,
    name: `${prefix}-${i}.jpg`,
    uploadedAt: NOW - ageInDays * DAY_MS,
  }));
}

/**
 * In-memory UploadThing app with real limit/offset paging. Deleting removes
 * files, so deleting between two list calls would shift the later offsets.
 */
function useStore(initial: StoredFile[]) {
  let files = [...initial];

  mockListFiles.mockImplementation(
    async ({ limit = 500, offset = 0 }: ListOptions = {}) => ({
      files: files.slice(offset, offset + limit),
      hasMore: offset + limit < files.length,
    })
  );
  mockDeleteFiles.mockImplementation(async (keys: string[]) => {
    const doomed = new Set(keys);
    files = files.filter((file) => !doomed.has(file.key));
    return { success: true, deletedCount: keys.length };
  });

  return { remainingKeys: () => files.map((file) => file.key) };
}

const deletedKeys = (): string[] =>
  mockDeleteFiles.mock.calls.flatMap(([keys]) => keys as string[]);

async function runCleanup() {
  const response = await GET(
    new NextRequest("http://localhost/api/cron/cleanup-old-receipts", {
      headers: { authorization: "Bearer test-secret" },
    })
  );
  return { status: response.status, body: await response.json() };
}

describe("GET /api/cron/cleanup-old-receipts", () => {
  const originalEnv = process.env;
  let errorLog: jest.SpyInstance;

  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers({ now: NOW });
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    errorLog = jest.spyOn(console, "error").mockImplementation(() => {});
    jest.mocked(sendErrorNotification).mockResolvedValue(undefined);
    process.env = {
      ...originalEnv,
      UPLOADTHING_TOKEN: "test-token",
      CRON_SECRET: "test-secret",
    };
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    process.env = originalEnv;
  });

  it("deletes old files beyond the first 500", async () => {
    const store = useStore(makeFiles(1201, 120));

    const { status, body } = await runCleanup();

    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true, checked: 1201, deleted: 1201 });
    expect(store.remainingKeys()).toEqual([]);
  });

  it("finds old files that only appear on a later page", async () => {
    const store = useStore([
      ...makeFiles(500, 1, "new"),
      ...makeFiles(3, 120, "old"),
    ]);

    const { body } = await runCleanup();

    expect(body).toMatchObject({ checked: 503, deleted: 3 });
    expect(deletedKeys()).toEqual(["old-0", "old-1", "old-2"]);
    expect(store.remainingKeys()).toHaveLength(500);
  });

  it("lists every page before deleting anything", async () => {
    useStore(makeFiles(1201, 120));

    await runCleanup();

    expect(mockListFiles.mock.calls).toEqual([
      [{ limit: 500, offset: 0 }],
      [{ limit: 500, offset: 500 }],
      [{ limit: 500, offset: 1000 }],
    ]);
    expect(Math.max(...mockListFiles.mock.invocationCallOrder)).toBeLessThan(
      Math.min(...mockDeleteFiles.mock.invocationCallOrder)
    );
  });

  it("never deletes a file that is not older than the 90-day cutoff", async () => {
    // Computed the same way as the route (calendar days, so DST-safe).
    const cutoff = new Date(NOW);
    cutoff.setDate(cutoff.getDate() - 90);
    const at = (key: string, uploadedAt: number): StoredFile => ({
      key,
      customId: `receipts/session/${key}`,
      name: key,
      uploadedAt,
    });
    const boundary = [
      at("just-older", cutoff.getTime() - 1),
      at("at-cutoff", cutoff.getTime()),
      at("just-newer", cutoff.getTime() + 1),
    ];
    useStore([
      ...boundary,
      ...makeFiles(600, 1, "new"),
      ...makeFiles(600, 120, "old"),
      ...boundary.map((file) => ({ ...file, key: `late-${file.key}` })),
    ]);

    const { body } = await runCleanup();

    expect(body.deleted).toBe(602);
    expect(deletedKeys().sort()).toEqual(
      [
        "just-older",
        "late-just-older",
        ...makeFiles(600, 120, "old").map((file) => file.key),
      ].sort()
    );
  });

  it("only deletes files carrying the receipt ID prefix", async () => {
    const others = [null, "", "avatars/1", "receipts", "old-receipts/1"].map(
      (customId, i): StoredFile => ({
        key: `other-${i}`,
        customId,
        name: `other-${i}.jpg`,
        uploadedAt: NOW - 120 * DAY_MS,
      })
    );
    const store = useStore([
      ...others,
      ...makeFiles(500, 120, "old"),
      ...others.map((file) => ({ ...file, key: `late-${file.key}` })),
    ]);

    const { body } = await runCleanup();

    expect(body).toMatchObject({ checked: 510, deleted: 500 });
    expect(store.remainingKeys()).toHaveLength(10);
    expect(deletedKeys().every((key) => key.startsWith("old-"))).toBe(true);
  });

  it("does not skip files when a page is shorter than requested", async () => {
    const files = makeFiles(250, 120);
    useStore(files);
    mockListFiles.mockImplementation(async ({ offset = 0 }: ListOptions) => ({
      files: files.slice(offset, offset + 100),
      hasMore: offset + 100 < files.length,
    }));

    const { body } = await runCleanup();

    expect(body).toMatchObject({ checked: 250, deleted: 250 });
  });

  it("counts and deletes a file once when pages overlap", async () => {
    // An upload during listing can push a file onto the next page as well.
    const files = makeFiles(3, 120);
    useStore(files);
    mockListFiles
      .mockResolvedValueOnce({ files: files.slice(0, 2), hasMore: true })
      .mockResolvedValueOnce({ files: files.slice(1), hasMore: false });

    const { body } = await runCleanup();

    expect(body).toMatchObject({ checked: 3, deleted: 3 });
    expect(deletedKeys()).toEqual(["file-0", "file-1", "file-2"]);
  });

  describe("when listing cannot be completed", () => {
    function expectAbortedRun(
      result: Awaited<ReturnType<typeof runCleanup>>,
      message: string
    ) {
      expect(result.status).toBe(500);
      expect(result.body).toMatchObject({
        success: false,
        error: "Cleanup job failed",
        details: expect.stringContaining(message),
      });
      expect(mockDeleteFiles).not.toHaveBeenCalled();
      expect(errorLog).toHaveBeenCalledWith(
        "[Cleanup] Error during cleanup job:",
        expect.stringContaining(message)
      );
      expect(sendErrorNotification).toHaveBeenCalledWith(
        "cleanup_job_failure",
        expect.stringContaining(message)
      );
    }

    it("reports a first-page failure instead of an empty success", async () => {
      mockListFiles.mockRejectedValue(new Error("API error"));

      const result = await runCleanup();

      expectAbortedRun(result, "page 1 (offset 0): API error");
    });

    it("deletes nothing when a later page fails", async () => {
      mockListFiles
        .mockResolvedValueOnce({
          files: makeFiles(500, 120),
          hasMore: true,
        })
        .mockRejectedValueOnce(new Error("API error"));

      const result = await runCleanup();

      expectAbortedRun(result, "page 2 (offset 500): API error");
    });

    it("stops when the API keeps returning the same page", async () => {
      mockListFiles.mockResolvedValue({
        files: makeFiles(500, 120),
        hasMore: true,
      });

      const result = await runCleanup();

      expectAbortedRun(result, "no new files");
      expect(mockListFiles).toHaveBeenCalledTimes(2);
    });

    it("stops on an empty page that claims there is more", async () => {
      mockListFiles.mockResolvedValue({ files: [], hasMore: true });

      const result = await runCleanup();

      expectAbortedRun(result, "no new files");
      expect(mockListFiles).toHaveBeenCalledTimes(1);
    });

    it("stops after the page limit if hasMore never turns false", async () => {
      mockListFiles.mockImplementation(async ({ offset = 0 }: ListOptions) => ({
        files: makeFiles(1, 120, `page-${offset}`),
        hasMore: true,
      }));

      const result = await runCleanup();

      expectAbortedRun(result, "1000 pages");
      expect(mockListFiles).toHaveBeenCalledTimes(1000);
    });
  });
});
