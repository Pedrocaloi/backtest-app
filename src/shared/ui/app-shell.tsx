"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { BarChart3, FlaskConical, GitCompareArrows, GalleryVerticalEnd, LayoutDashboard, LineChart, ListChecks, Moon, Plus, Settings, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/controls";
import { cn } from "@/lib/utils";
import { isMockSession } from "@/modules/data-scope/domain/mock-session";
import { HiddenMockState } from "@/modules/data-scope/ui/mock-ui";
import { useDataScope } from "@/modules/data-scope/ui/use-data-scope";
import { logTradeHref } from "@/modules/sessions/domain/types";
import { useSessions } from "@/modules/sessions/infrastructure/sessions.repo";
import { FailureProvider, UnhandledRejectionGuard } from "./failure-dialog";
import { LinkButton } from "./link-button";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/sessions", label: "Sessions", icon: ListChecks },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/charts", label: "Charts", icon: LineChart },
  { href: "/gallery", label: "Gallery", icon: GalleryVerticalEnd },
  { href: "/compare", label: "Compare", icon: GitCompareArrows },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const dark = mounted ? resolvedTheme === "dark" : true;
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      onClick={() => setTheme(dark ? "light" : "dark")}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  );
}

/** "Log trade": goes straight to the form inside a session, otherwise asks which session. Opens the session's default form (quick or full). */
function LogTradeButton() {
  const pathname = usePathname();
  const router = useRouter();
  const sessions = useSessions();
  const { showMock } = useDataScope();
  const [open, setOpen] = React.useState(false);
  const [pick, setPick] = React.useState("");
  const inSession = /^\/sessions\/([^/]+)/.exec(pathname);
  const currentId = inSession && inSession[1] !== "new" ? inSession[1] : null;
  const notArchived = (sessions ?? []).filter((s) => s.status !== "archived");
  // Hidden mock sessions are not offered, so a real trade is not logged into demo data by mistake.
  const active = notArchived.filter((s) => showMock || !isMockSession(s));
  // Only when every session there is is mock. Real sessions that are archived get the plain "no sessions" text.
  const onlyHiddenMock = active.length === 0 && (sessions ?? []).length > 0 && (sessions ?? []).every(isMockSession);
  const chosen = active.some((s) => s.id === pick) ? pick : (active[0]?.id ?? "");

  function go(id: string) {
    setOpen(false);
    router.push(logTradeHref((sessions ?? []).find((s) => s.id === id), id));
  }

  return (
    <>
      <Button
        disabled={currentId !== null && sessions === undefined}
        onClick={() => {
          if (currentId) go(currentId);
          else {
            setPick(active[0]?.id ?? "");
            setOpen(true);
          }
        }}
      >
        <Plus data-icon="inline-start" />
        Log trade
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Log a trade"
        description="Pick the session this trade belongs to."
        footer={
          active.length > 0 ? (
            <>
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button disabled={!chosen} onClick={() => go(chosen)}>
                Continue
              </Button>
            </>
          ) : onlyHiddenMock ? (
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          ) : (
            <LinkButton href="/sessions/new" onClick={() => setOpen(false)}>
              Create a session
            </LinkButton>
          )
        }
      >
        {active.length > 0 ? (
          <Select value={chosen} onChange={(e) => setPick(e.target.value)} aria-label="Session">
            {active.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        ) : onlyHiddenMock ? (
          <HiddenMockState compact onNavigate={() => setOpen(false)} />
        ) : (
          <p className="text-sm text-muted-foreground">You have no sessions yet. Create one first, or load demo data from Settings.</p>
        )}
      </Dialog>
    </>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <FailureProvider>
      <UnhandledRejectionGuard />
      <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-14 shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:w-52">
        <Link href="/" className="flex h-12 items-center gap-2 px-3.5 font-semibold tracking-tight">
          <FlaskConical className="size-5 shrink-0 text-primary" aria-hidden="true" />
          <span className="hidden lg:inline">Trading Journal</span>
        </Link>
        <nav aria-label="Main" className="flex flex-col gap-0.5 px-2 py-2">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                title={label}
                className={cn(
                  "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors",
                  active
                    ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                    : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span className="hidden lg:inline">{label}</span>
              </Link>
            );
          })}
        </nav>
        <p className="mt-auto hidden px-4 pb-3 text-[11px] leading-snug text-muted-foreground lg:block">
          Local-first. Data stays in this browser.
        </p>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-12 items-center justify-end gap-2 border-b border-border bg-background/85 px-4 backdrop-blur">
          <LogTradeButton />
          <ThemeToggle />
        </header>
        <main className="min-w-0 flex-1 p-4 lg:p-6">{children}</main>
      </div>
      </div>
    </FailureProvider>
  );
}
