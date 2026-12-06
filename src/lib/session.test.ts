const SESSION_KEY = "receiptSplitterSessionId";

const randomUUID = crypto.randomUUID as unknown as jest.Mock;
const defaultRandomUUID = randomUUID.getMockImplementation()!;
const originalStorage = Object.getOwnPropertyDescriptor(window, "localStorage")!;
const originalGetItem = localStorage.getItem;
const originalSetItem = localStorage.setItem;

// A fresh module per call stands in for a new page load.
function loadSession() {
  let session!: typeof import("./session");
  jest.isolateModules(() => {
    session = jest.requireActual<typeof import("./session")>("./session");
  });
  return session.getSessionId;
}

function storageError(name: "QuotaExceededError" | "SecurityError") {
  return () => {
    throw new DOMException(name, name);
  };
}

beforeEach(() => {
  let count = 0;
  randomUUID.mockImplementation(() => `id-${++count}`);
});

afterEach(() => {
  randomUUID.mockImplementation(defaultRandomUUID);
  Object.defineProperty(window, "localStorage", originalStorage);
  localStorage.getItem = originalGetItem;
  localStorage.setItem = originalSetItem;
});

describe("getSessionId", () => {
  it("creates and persists a session ID on first call", () => {
    const id = loadSession()();
    expect(id).toBe("id-1");
    expect(localStorage.setItem).toHaveBeenCalledWith(SESSION_KEY, id);
  });

  it("returns the same ID on subsequent calls", () => {
    const getSessionId = loadSession();
    const first = getSessionId();
    const second = getSessionId();
    expect(second).toBe(first);
    expect(localStorage.setItem).toHaveBeenCalledTimes(1);
  });

  it("keeps an ID that is already stored", () => {
    localStorage.setItem(SESSION_KEY, "existing-id");
    jest.clearAllMocks();

    expect(loadSession()()).toBe("existing-id");
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });
});

describe("getSessionId when storage fails", () => {
  it("returns a stable ID when the quota is exceeded", () => {
    localStorage.setItem = jest.fn(storageError("QuotaExceededError"));
    const getSessionId = loadSession();

    expect(getSessionId()).toBe("id-1");
    expect(getSessionId()).toBe("id-1");
  });

  it("returns a stable ID when reads and writes are blocked", () => {
    localStorage.getItem = jest.fn(storageError("SecurityError"));
    localStorage.setItem = jest.fn(storageError("SecurityError"));
    const getSessionId = loadSession();

    expect(getSessionId()).toBe("id-1");
    expect(getSessionId()).toBe("id-1");
  });

  it("returns a stable ID when accessing localStorage itself throws", () => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get: storageError("SecurityError"),
    });
    const getSessionId = loadSession();

    expect(getSessionId()).toBe("id-1");
    expect(getSessionId()).toBe("id-1");
  });

  it("keeps a stored ID if later reads fail", () => {
    localStorage.setItem(SESSION_KEY, "existing-id");
    const getSessionId = loadSession();
    expect(getSessionId()).toBe("existing-id");

    localStorage.getItem = jest.fn(storageError("SecurityError"));

    expect(getSessionId()).toBe("existing-id");
  });

  it("persists the same ID once writes succeed again", () => {
    localStorage.setItem = jest.fn(storageError("QuotaExceededError"));
    const getSessionId = loadSession();
    const id = getSessionId();

    localStorage.setItem = originalSetItem;

    expect(getSessionId()).toBe(id);
    expect(localStorage.getItem(SESSION_KEY)).toBe(id);
  });
});
