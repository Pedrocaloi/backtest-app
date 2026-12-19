import { DEFAULT_DATA_SCOPE, type DataScope } from "../domain/scope";
import { DATA_SCOPE_KEY, normalizeDataScope, parseDataScope, sameDataScope, serializeDataScope } from "../domain/scope-value";

export type ScopeStorage = Pick<Storage, "getItem" | "setItem">;

export interface ScopeStore {
  subscribe: (listener: () => void) => () => void;
  /** Same object until the stored value changes, as `useSyncExternalStore` requires. */
  getSnapshot: () => DataScope;
  /** What the server renders: the default scope. */
  getServerSnapshot: () => DataScope;
  set: (patch: Partial<DataScope>) => void;
}

/** Reads the stored scope. A missing key, broken value or storage that throws gives the default. */
export function readStoredScope(storage: ScopeStorage | null): DataScope {
  if (!storage) return DEFAULT_DATA_SCOPE;
  try {
    return parseDataScope(storage.getItem(DATA_SCOPE_KEY));
  } catch {
    return DEFAULT_DATA_SCOPE;
  }
}

/**
 * The scope lives in memory and is mirrored to storage. Storage that is blocked or full never raises: the choice
 * still works until the tab closes. Other tabs reach this one through the `storage` event.
 */
export function createScopeStore(getStorage: () => ScopeStorage | null, target: Pick<Window, "addEventListener" | "removeEventListener"> | null): ScopeStore {
  let current: DataScope | undefined;
  const listeners = new Set<() => void>();
  const storage = (): ScopeStorage | null => {
    try {
      return getStorage();
    } catch {
      return null;
    }
  };
  const emit = () => listeners.forEach((l) => l());
  const onStorage = (event: Event) => {
    const key = (event as StorageEvent).key;
    if (key !== null && key !== DATA_SCOPE_KEY) return;
    const next = readStoredScope(storage());
    if (current && sameDataScope(current, next)) return;
    current = next;
    emit();
  };
  return {
    subscribe(listener) {
      if (listeners.size === 0) target?.addEventListener("storage", onStorage);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) target?.removeEventListener("storage", onStorage);
      };
    },
    getSnapshot() {
      current ??= readStoredScope(storage());
      return current;
    },
    getServerSnapshot: () => DEFAULT_DATA_SCOPE,
    set(patch) {
      const base = current ?? readStoredScope(storage());
      const next = normalizeDataScope({ ...base, ...patch });
      if (sameDataScope(base, next)) {
        current = base;
        return;
      }
      current = next;
      try {
        storage()?.setItem(DATA_SCOPE_KEY, serializeDataScope(next));
      } catch {
        // Blocked or full: keep the choice in memory.
      }
      emit();
    },
  };
}

function browserStorage(): ScopeStorage | null {
  return typeof window === "undefined" ? null : window.localStorage;
}

/** The app-wide store. */
export const dataScopeStore: ScopeStore = createScopeStore(browserStorage, typeof window === "undefined" ? null : window);

export function setDataScope(patch: Partial<DataScope>): void {
  dataScopeStore.set(patch);
}
