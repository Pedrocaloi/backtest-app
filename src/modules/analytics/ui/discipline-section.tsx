"use client";

import * as React from "react";
import { Signed, StatTile } from "@/shared/ui/primitives";
import { formatNumber, formatPercent, formatR } from "@/shared/lib/format";
import type { DisciplineStats, Share } from "../domain/discipline";

const pct = (s: Share) => formatPercent(s.pct);
const count = (s: Share) => (s.of > 0 ? `${s.hit} of ${s.of} live-logged trades` : "No live-logged trades");

interface Kpi {
  label: string;
  hint: string;
  value: (d: DisciplineStats) => React.ReactNode;
  note?: (d: DisciplineStats) => React.ReactNode;
}

const KPIS: Kpi[] = [
  {
    label: "Live-logged trades",
    hint: "Closed trades first saved as open (quick log or Still open), so they carry a frozen plan. Older trades and trades logged after the fact are not live-logged and are left out of the metrics below.",
    value: (d) => formatNumber(d.liveLogged, 0),
    note: (d) => `${formatPercent(d.liveLoggedPct)} of ${d.closed} closed trades`,
  },
  {
    label: "Logged on time",
    hint: "Share of live-logged trades whose log time is within 5 minutes of the entry time: you logged at the click, not later from memory.",
    value: (d) => pct(d.loggedOnTime),
    note: (d) => count(d.loggedOnTime),
  },
  {
    label: "Stop widened",
    hint: "Share of live-logged trades whose final stop is farther from the entry than the planned stop: risk was added after the entry.",
    value: (d) => pct(d.stopWidened),
    note: (d) => count(d.stopWidened),
  },
  {
    label: "Stop tightened / trailed",
    hint: "Share of live-logged trades whose final stop is closer to the entry than the planned stop (trailed or moved to breakeven). Not counted against the plan.",
    value: (d) => pct(d.stopTightened),
    note: (d) => count(d.stopTightened),
  },
  {
    label: "Size increased",
    hint: "Share of live-logged trades whose final position size is larger than the planned size.",
    value: (d) => pct(d.sizeIncreased),
    note: (d) => count(d.sizeIncreased),
  },
  {
    label: "Early exits",
    hint: "Share of live-logged trades closed by hand: the main exit reason is Manual instead of a stop, a target or another rule-based reason.",
    value: (d) => pct(d.earlyExit),
    note: (d) => count(d.earlyExit),
  },
  {
    label: "Early-exit R impact",
    hint: "For each early exit with a known outcome, actual R minus what would have happened: the plan's target R when price then reached the target, or -1R when it reached the stop. Negative = closing early cost you R. Early exits answered neither, did not check or left blank are excluded.",
    value: (d) => <Signed value={d.earlyExitImpact.counted > 0 ? d.earlyExitImpact.netR : null} format={(v) => formatR(v)} />,
    note: (d) => `${d.earlyExitImpact.counted} with a known outcome · ${d.earlyExitImpact.excluded} excluded`,
  },
  {
    label: "Kept the plan",
    hint: "Live-logged, logged on time, stop not widened, size not increased and not closed early, judged against the plan frozen at entry. Trailing the stop or moving the target does not count against it. Not the same as the self-assessed \"Followed my rules\" in the Review.",
    value: (d) => pct(d.followedPlan),
    note: (d) => count(d.followedPlan),
  },
  {
    label: "R lost beyond plan",
    hint: "Sum of (R on planned risk minus R) over live-logged trades whose stop was widened or size increased. R is measured on the final stop and size, so a wider stop hides a bigger loss; R on planned risk measures it against the risk you planned at entry. Negative = the departure cost R that R itself does not show.",
    value: (d) => <Signed value={d.beyondPlan.counted > 0 ? d.beyondPlan.netR : null} format={(v) => formatR(v)} />,
    note: (d) => `${d.beyondPlan.counted} stop-widened or size-increased trades`,
  },
  {
    label: "Expectancy: kept vs did not keep the plan",
    hint: "Mean R per trade of the live-logged trades that kept the plan, against the live-logged trades that did not. The n of each group is shown below.",
    value: (d) => (
      <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
        <Signed value={d.expectancy.followed.expectancyR} format={(v) => formatR(v)} />
        <span className="text-xs font-normal text-muted-foreground">vs</span>
        <Signed value={d.expectancy.notFollowed.expectancyR} format={(v) => formatR(v)} />
      </span>
    ),
    note: (d) => `Kept the plan n=${d.expectancy.followed.n} · did not keep n=${d.expectancy.notFollowed.n}`,
  },
];

/** The discipline KPI tiles. Callers decide whether to render them (only when the filter has live-logged trades). */
export function DisciplineKpis({ stats }: { stats: DisciplineStats }) {
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
      {KPIS.map((k) => (
        <StatTile key={k.label} label={k.label} hint={k.hint} value={k.value(stats)} note={k.note?.(stats)} />
      ))}
    </div>
  );
}
