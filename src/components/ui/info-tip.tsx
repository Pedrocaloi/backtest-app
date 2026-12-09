import * as React from "react";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

/** Keyboard- and hover-accessible tooltip (CSS only). */
export function InfoTip({ text, className, children }: { text: React.ReactNode; className?: string; children?: React.ReactNode }) {
  return (
    <span className={cn("group relative inline-flex items-center", className)}>
      <button type="button" className="inline-flex cursor-help items-center text-muted-foreground outline-none focus-visible:text-foreground" aria-label="More info">
        {children ?? <Info className="size-3.5" />}
      </button>
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute bottom-full left-1/2 z-50 mb-1.5 w-max max-w-64 -translate-x-1/2 rounded-md border border-border bg-popover px-2.5 py-1.5 text-left text-xs font-normal text-popover-foreground opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}
