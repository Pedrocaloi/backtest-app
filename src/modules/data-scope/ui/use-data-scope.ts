"use client";

import * as React from "react";
import type { BacktestSession } from "@/modules/sessions/domain/types";
import { useSessions } from "@/modules/sessions/infrastructure/sessions.repo";
import { resolveScope, type DataScope, type ResolvedScope } from "../domain/scope";
import { dataScopeStore } from "../infrastructure/scope-store";

/** The stored scope. The server and the first client render use the default scope, so there is no hydration mismatch. */
export function useDataScope(): DataScope {
  return React.useSyncExternalStore(dataScopeStore.subscribe, dataScopeStore.getSnapshot, dataScopeStore.getServerSnapshot);
}

export interface ScopedSessions {
  /** False once the sessions have loaded. */
  loading: boolean;
  scope: DataScope;
  /** Every stored session. */
  all: BacktestSession[];
  resolved: ResolvedScope;
}

export function useScopedSessions(): ScopedSessions {
  const scope = useDataScope();
  const sessions = useSessions();
  return React.useMemo(() => {
    const all = sessions ?? [];
    return { loading: sessions === undefined, scope, all, resolved: resolveScope(all, scope) };
  }, [sessions, scope]);
}
