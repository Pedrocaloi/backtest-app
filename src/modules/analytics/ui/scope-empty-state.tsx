"use client";

import * as React from "react";
import { Database, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SHOW_ALL_SESSIONS } from "@/modules/data-scope/domain/scope";
import { setDataScope } from "@/modules/data-scope/infrastructure/scope-store";
import { isMockSession } from "@/modules/data-scope/domain/mock-session";
import { HiddenMockState, ShowMockButton } from "@/modules/data-scope/ui/mock-ui";
import { sessionKind } from "@/modules/sessions/domain/types";
import { NoTradesState } from "@/modules/data-transfer/ui/demo-actions";
import { EmptyState } from "@/shared/ui/primitives";
import { LinkButton } from "@/shared/ui/link-button";
import type { AnalysisData } from "./use-analysis-data";

export function showAllSessions(): void {
  setDataScope(SHOW_ALL_SESSIONS);
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/**
 * What a panel shows when the sessions in the data scope have no closed trades. It says why, and offers the way out:
 * show all sessions, show the mock sessions, or create a session. `fallback` replaces the plain "no closed trades" state.
 */
export function AnalysisEmptyState({ data, fallback }: { data: AnalysisData; fallback?: React.ReactNode }) {
  const scope = data.scope;
  if (!scope) return <>{fallback ?? <NoTradesState hasSessions={data.sessions.length > 0} />}</>;
  const { resolved, allSessions, outside } = scope;

  if (allSessions.length === 0) return <>{fallback ?? <NoTradesState hasSessions={false} />}</>;
  if (resolved.onlyHiddenMock) return <HiddenMockState widen />;

  if (resolved.shown.length === 0) {
    const type = scope.value.type;
    const hiddenOfType = scope.value.showMock ? 0 : allSessions.filter((s) => isMockSession(s) && (type === "all" || sessionKind(s) === type)).length;
    return (
      <EmptyState
        icon={<Database className="size-8" aria-hidden="true" />}
        title="No sessions match this selection"
        description={
          hiddenOfType > 0
            ? `There are no ${type} sessions to show, apart from ${count(hiddenOfType, "hidden mock session")}.`
            : `There are no ${type} sessions to show.`
        }
        actions={
          <>
            <Button onClick={showAllSessions}>Show all sessions</Button>
            {hiddenOfType > 0 && <ShowMockButton variant="outline" />}
          </>
        }
      />
    );
  }
  if (outside.elsewhere > 0) {
    return (
      <EmptyState
        icon={<Database className="size-8" aria-hidden="true" />}
        title="No closed trades in the sessions shown"
        description={`Other sessions have ${count(outside.elsewhere, "closed trade")}. Show them to see results here.`}
        actions={<Button onClick={showAllSessions}>Show all sessions</Button>}
      />
    );
  }
  if (outside.inHiddenMock > 0) {
    return (
      <EmptyState
        icon={<Database className="size-8" aria-hidden="true" />}
        title="No closed trades in your sessions yet"
        description={`Hidden mock sessions have ${count(outside.inHiddenMock, "closed trade")}. Log a trade in a real session, or show the mock sessions.`}
        actions={
          <>
            <ShowMockButton widen />
            <LinkButton href="/sessions/new" variant="outline">
              <Plus data-icon="inline-start" />
              Create session
            </LinkButton>
          </>
        }
      />
    );
  }
  return <>{fallback ?? <NoTradesState hasSessions />}</>;
}
