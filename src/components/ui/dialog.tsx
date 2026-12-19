"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  /** "alertdialog" for errors and confirmations: it interrupts the user and expects an answer. */
  role?: "dialog" | "alertdialog";
  /** False while an action is running: the X button, Escape and the backdrop stop closing the dialog. Default true. */
  dismissible?: boolean;
}

/**
 * Modal built on the native <dialog> element: focus is trapped inside while it is open, Escape closes it and the
 * backdrop is inert. Focus goes back to the element that opened it. Put `data-autofocus` on the control that should
 * receive focus first (the safe choice in a destructive confirmation); otherwise the browser picks the first control.
 */
export function Dialog({ open, onClose, title, description, children, footer, className, role = "dialog", dismissible = true }: DialogProps) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const opener = React.useRef<HTMLElement | null>(null);
  const wasOpen = React.useRef(false);
  const titleId = React.useId();
  const descId = React.useId();

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      el.showModal();
      wasOpen.current = true;
      el.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
    if (!open) {
      if (el.open) el.close();
      if (wasOpen.current) {
        wasOpen.current = false;
        const back = opener.current;
        opener.current = null;
        // The browser restores focus on close(); do it explicitly too for engines that do not.
        if (back && back.isConnected && back !== document.body && document.activeElement !== back) back.focus({ preventScroll: true });
      }
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      role={role}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      className={cn("bj-dialog", className)}
      onClose={() => {
        // Chrome delivers `close` on an animation frame. If the dialog was opened again meanwhile, this is the late event of
        // the previous close and must not close the new one.
        if (ref.current?.open) return;
        // Chrome's close watcher can close the dialog on a second Escape without firing `cancel`. While an action is
        // running that must not dismiss it: re-open it and keep the parent state untouched.
        if (!dismissible && open) {
          const el = ref.current;
          if (el && !el.open) el.showModal();
          return;
        }
        onClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (dismissible) onClose();
      }}
      onClick={(e) => {
        if (dismissible && e.target === ref.current) onClose();
      }}
    >
      {open && (
        <div className="flex flex-col gap-3 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={titleId} className="text-base font-semibold">
                {title}
              </h2>
              {description && (
                <p id={descId} className="mt-1 text-sm text-muted-foreground">
                  {description}
                </p>
              )}
            </div>
            <Button variant="ghost" size="icon-sm" onClick={onClose} disabled={!dismissible} aria-label="Close dialog">
              <X />
            </Button>
          </div>
          {children}
          {footer && <div className="mt-1 flex justify-end gap-2">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}
