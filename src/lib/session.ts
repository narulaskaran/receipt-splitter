import { safeGetItem, safeSetItem } from "@/lib/storage";

const SESSION_KEY = "receiptSplitterSessionId";

// Keeps one ID for the page load when storage is full or blocked.
let pageSessionId: string | undefined;

export function getSessionId(): string {
  if (typeof window === "undefined") return crypto.randomUUID();
  const existing = safeGetItem(SESSION_KEY);
  if (existing) {
    pageSessionId = existing;
    return existing;
  }
  pageSessionId ??= crypto.randomUUID();
  safeSetItem(SESSION_KEY, pageSessionId);
  return pageSessionId;
}
