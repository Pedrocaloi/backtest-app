import { describe, expect, it, vi } from "vitest";
import { DEFAULT_DATA_SCOPE } from "../domain/scope";
import { DATA_SCOPE_KEY } from "../domain/scope-value";
import { createScopeStore, readStoredScope, type ScopeStorage } from "./scope-store";

function fakeStorage(initial: Record<string, string> = {}): ScopeStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

const throwing: ScopeStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
};

describe("readStoredScope", () => {
  it("reads a valid stored value", () => {
    const storage = fakeStorage({ [DATA_SCOPE_KEY]: '{"type":"forward","sessionIds":["a"],"showMock":true}' });
    expect(readStoredScope(storage)).toEqual({ type: "forward", sessionIds: ["a"], showMock: true });
  });

  it("gives the default for a missing, broken or wrong-typed value", () => {
    expect(readStoredScope(fakeStorage())).toEqual(DEFAULT_DATA_SCOPE);
    expect(readStoredScope(fakeStorage({ [DATA_SCOPE_KEY]: "{broken" }))).toEqual(DEFAULT_DATA_SCOPE);
    expect(readStoredScope(fakeStorage({ [DATA_SCOPE_KEY]: '{"type":3,"sessionIds":{},"showMock":"x"}' }))).toEqual(DEFAULT_DATA_SCOPE);
  });

  it("gives the default when there is no storage or it throws", () => {
    expect(readStoredScope(null)).toEqual(DEFAULT_DATA_SCOPE);
    expect(readStoredScope(throwing)).toEqual(DEFAULT_DATA_SCOPE);
  });
});

describe("createScopeStore", () => {
  it("returns the same snapshot object until the value changes", () => {
    const store = createScopeStore(() => fakeStorage(), null);
    const first = store.getSnapshot();
    expect(store.getSnapshot()).toBe(first);
    store.set({ showMock: false });
    expect(store.getSnapshot()).toBe(first);
    store.set({ showMock: true });
    expect(store.getSnapshot()).not.toBe(first);
    expect(store.getSnapshot()).toBe(store.getSnapshot());
  });

  it("serves the default scope to the server", () => {
    const store = createScopeStore(() => fakeStorage({ [DATA_SCOPE_KEY]: '{"showMock":true}' }), null);
    expect(store.getServerSnapshot()).toEqual(DEFAULT_DATA_SCOPE);
    expect(store.getSnapshot().showMock).toBe(true);
  });

  it("stores changes, merges patches and tells listeners", () => {
    const storage = fakeStorage();
    const store = createScopeStore(() => storage, null);
    const listener = vi.fn();
    const off = store.subscribe(listener);
    store.set({ type: "forward" });
    store.set({ sessionIds: ["a", "a", "b"] });
    expect(store.getSnapshot()).toEqual({ type: "forward", sessionIds: ["a", "b"], showMock: false });
    expect(JSON.parse(storage.data.get(DATA_SCOPE_KEY) ?? "null")).toEqual({ type: "forward", sessionIds: ["a", "b"], showMock: false });
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    store.set({ showMock: true });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("does not notify or write when nothing changes", () => {
    const storage = fakeStorage();
    const store = createScopeStore(() => storage, null);
    const listener = vi.fn();
    store.subscribe(listener);
    store.set({ type: "all", sessionIds: [], showMock: false });
    expect(listener).not.toHaveBeenCalled();
    expect(storage.data.size).toBe(0);
  });

  it("keeps working in memory when storage throws", () => {
    const store = createScopeStore(() => throwing, null);
    expect(store.getSnapshot()).toEqual(DEFAULT_DATA_SCOPE);
    expect(() => store.set({ showMock: true })).not.toThrow();
    expect(store.getSnapshot().showMock).toBe(true);
  });

  it("keeps working when reaching the storage object throws", () => {
    const store = createScopeStore(() => {
      throw new Error("SecurityError");
    }, null);
    expect(store.getSnapshot()).toEqual(DEFAULT_DATA_SCOPE);
    expect(() => store.set({ type: "backtest" })).not.toThrow();
    expect(store.getSnapshot().type).toBe("backtest");
  });

  it("follows changes made in another tab through the storage event", () => {
    const storage = fakeStorage();
    let handler: ((e: Event) => void) | undefined;
    const target = {
      addEventListener: (_: string, h: EventListenerOrEventListenerObject) => void (handler = h as (e: Event) => void),
      removeEventListener: () => void (handler = undefined),
    };
    const store = createScopeStore(() => storage, target);
    const listener = vi.fn();
    const off = store.subscribe(listener);
    expect(store.getSnapshot().showMock).toBe(false);
    storage.data.set(DATA_SCOPE_KEY, '{"showMock":true}');
    handler?.({ key: DATA_SCOPE_KEY } as StorageEvent);
    expect(store.getSnapshot().showMock).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    handler?.({ key: "other" } as StorageEvent);
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    expect(handler).toBeUndefined();
  });
});
