"use client";

import * as React from "react";
import { ArrowDownRight, ArrowUpRight, Minus, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge, Skeleton } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/shared/ui/link-button";
import { Dialog } from "@/components/ui/dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { signOf } from "@/shared/lib/format";
import { useFailure } from "@/shared/ui/failure-dialog";
import type { Outcome } from "@/modules/trades/domain/trade-math";
import type { Direction } from "@/modules/trades/domain/types";

/** Colored, signed value: the sign character and an arrow icon carry the polarity, color only reinforces it. */
export function Signed({
  value,
  format,
  className,
  icon = true,
}: {
  value: number | null | undefined;
  format: (v: number | null | undefined) => string;
  className?: string;
  icon?: boolean;
}) {
  const s = signOf(value);
  const Icon = s > 0 ? ArrowUpRight : s < 0 ? ArrowDownRight : Minus;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 tabular whitespace-nowrap",
        s > 0 && "text-pos",
        s < 0 && "text-neg",
        s === 0 && "text-muted-foreground",
        className,
      )}
    >
      {icon && value !== null && value !== undefined && <Icon className="size-3 shrink-0" aria-hidden="true" />}
      {format(value)}
    </span>
  );
}

export function DirectionLabel({ direction, className }: { direction: Direction; className?: string }) {
  const Icon = direction === "long" ? TrendingUp : TrendingDown;
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap", className)}>
      <Icon className="size-3.5" aria-hidden="true" />
      {direction === "long" ? "Long" : "Short"}
    </span>
  );
}

export function OutcomeBadge({ outcome }: { outcome: Outcome | null }) {
  if (!outcome) return <Badge tone="info">Open</Badge>;
  if (outcome === "win")
    return (
      <Badge tone="pos">
        <ArrowUpRight className="size-3" aria-hidden="true" />
        Win
      </Badge>
    );
  if (outcome === "loss")
    return (
      <Badge tone="neg">
        <ArrowDownRight className="size-3" aria-hidden="true" />
        Loss
      </Badge>
    );
  return (
    <Badge>
      <Minus className="size-3" aria-hidden="true" />
      Breakeven
    </Badge>
  );
}

/** Stat tile: label, proportional-figure value, optional note. */
export function StatTile({
  label,
  value,
  note,
  hint,
  tone,
  className,
  size = "md",
}: {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "pos" | "neg" | "neutral";
  className?: string;
  size?: "md" | "lg";
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-card px-3 py-2.5", className)}>
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        <span className="truncate">{label}</span>
        {hint && <InfoTip text={hint} />}
      </div>
      <div
        className={cn(
          "font-semibold leading-tight",
          size === "lg" ? "text-2xl" : "text-lg",
          tone === "pos" && "text-pos",
          tone === "neg" && "text-neg",
        )}
      >
        {value}
      </div>
      {note && <div className="text-xs text-muted-foreground">{note}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actions,
  icon,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border px-6 py-12 text-center",
        className,
      )}
    >
      {icon && <div className="text-muted-foreground">{icon}</div>}
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-4 flex flex-wrap items-start justify-between gap-3", className)}>
      <div className="min-w-0">
        <h1 className="truncate text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Delete",
  destructive = true,
  onConfirm,
  onCancel,
  children,
  confirmDisabled,
  failureAction,
}: {
  open: boolean;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
  children?: React.ReactNode;
  confirmDisabled?: boolean;
  /** What the confirm button does, as a gerund phrase for the failure dialog ("deleting the trade"). */
  failureAction?: string;
}) {
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const { report } = useFailure();
  // While the action runs nothing dismisses the dialog (X, Esc, backdrop, Cancel): it cannot be abandoned half way.
  // Cancel is the safe default (data-autofocus): focus starts there, so Enter never confirms a destructive action by accident.
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      role="alertdialog"
      title={title}
      dismissible={!busy}
      footer={
        <>
          <Button variant="outline" onClick={onCancel} disabled={busy} data-autofocus>
            Cancel
          </Button>
          <Button
            variant={destructive ? "destructive" : "default"}
            disabled={busy || confirmDisabled}
            aria-busy={busy || undefined}
            onClick={async () => {
              if (busyRef.current) return;
              busyRef.current = true;
              setBusy(true);
              try {
                await onConfirm();
              } catch (error) {
                // The dialog stays open so the user can retry or cancel.
                report(error, failureAction ?? confirmLabel.toLowerCase());
              } finally {
                busyRef.current = false;
                setBusy(false);
              }
            }}
          >
            {busy ? "Working..." : confirmLabel}
          </Button>
        </>
      }
    >
      {description && <div className="text-sm text-muted-foreground">{description}</div>}
      {children}
    </Dialog>
  );
}

export function PageSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-56" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-20" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-9" />
      ))}
    </div>
  );
}

export function NotFound({ what, backHref, backLabel }: { what: string; backHref: string; backLabel: string }) {
  return (
    <EmptyState
      title={`${what} not found`}
      description="It may have been deleted, or it lives in a different browser profile."
      actions={
        <LinkButton href={backHref} variant="outline">
          {backLabel}
        </LinkButton>
      }
    />
  );
}
