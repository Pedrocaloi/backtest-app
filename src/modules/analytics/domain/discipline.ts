import { mean, ratio } from "@/shared/lib/stats";
import { earlyExitContribution, planFlags, planR } from "@/modules/trades/domain/plan";
import { rOf, type AnalyzedTrade } from "./analyzed";

export interface Share {
  hit: number;
  of: number;
  /** hit / of as a fraction, null when `of` is 0. */
  pct: number | null;
}

export interface GroupExpectancy {
  n: number;
  expectancyR: number | null;
}

export interface DisciplineStats {
  /** Closed trades considered (the whole filter). */
  closed: number;
  /** Closed trades that were live-logged. Everything below is measured over these. */
  liveLogged: number;
  /** liveLogged / closed. */
  liveLoggedPct: number | null;
  loggedOnTime: Share;
  stopWidened: Share;
  stopTightened: Share;
  sizeIncreased: Share;
  earlyExit: Share;
  followedPlan: Share;
  earlyExitImpact: {
    /** Sum of (actual R - hypothetical R) over early exits with a known post-exit outcome. Negative = closing early cost R. */
    netR: number;
    /** Early exits with a known outcome (they feed `netR`). */
    counted: number;
    /** Early exits left out because the outcome is unknown. */
    excluded: number;
  };
  /**
   * Σ (R on planned risk - R) over stop-widened or size-increased trades: what the final stop / size hid from R.
   * Negative = the departure from the plan cost R that R itself does not show.
   */
  beyondPlan: { netR: number; counted: number };
  /** "Kept the plan" (derived from the frozen plan) vs everything else. Not the self-assessed review field. */
  expectancy: { followed: GroupExpectancy; notFollowed: GroupExpectancy };
}

/** Point value (dollars per price point per contract) on the basis the row was analyzed with. */
function pointValueOfRow(r: AnalyzedTrade): number | null {
  const denominator = r.m.riskPoints * r.trade.contracts;
  return denominator > 0 ? r.m.riskDollars / denominator : null;
}

const share = (hit: number, of: number): Share => ({ hit, of, pct: ratio(hit, of) });

/** Discipline aggregates of closed analyzed trades. Only live-logged trades count in every metric but the first. */
export function computeDiscipline(rows: readonly AnalyzedTrade[]): DisciplineStats {
  const live = rows.filter((r) => planFlags(r.trade).liveLogged);
  let onTime = 0;
  let widened = 0;
  let tightened = 0;
  let sized = 0;
  let early = 0;
  let followed = 0;
  let netR = 0;
  let counted = 0;
  let beyondR = 0;
  let beyondCounted = 0;
  const followedR: number[] = [];
  const otherR: number[] = [];
  for (const r of live) {
    const f = planFlags(r.trade);
    if (f.loggedOnTime) onTime += 1;
    if (f.stopWidened) widened += 1;
    if (f.stopTightened) tightened += 1;
    if (f.sizeIncreased) sized += 1;
    if (f.stopWidened || f.sizeIncreased) {
      const pv = pointValueOfRow(r);
      const onPlan = pv === null ? null : planR(r.trade.plan, r.m.netPnl, pv);
      if (onPlan !== null && r.m.rMultiple !== null) {
        beyondR += onPlan - r.m.rMultiple;
        beyondCounted += 1;
      }
    }
    if (f.followedPlan) {
      followed += 1;
      followedR.push(rOf(r));
    } else {
      otherR.push(rOf(r));
    }
    if (f.earlyExit) {
      early += 1;
      const c = earlyExitContribution(r.trade, r.m.rMultiple);
      if (c !== null) {
        netR += c;
        counted += 1;
      }
    }
  }
  const n = live.length;
  return {
    closed: rows.length,
    liveLogged: n,
    liveLoggedPct: ratio(n, rows.length),
    loggedOnTime: share(onTime, n),
    stopWidened: share(widened, n),
    stopTightened: share(tightened, n),
    sizeIncreased: share(sized, n),
    earlyExit: share(early, n),
    followedPlan: share(followed, n),
    earlyExitImpact: { netR, counted, excluded: early - counted },
    beyondPlan: { netR: beyondR, counted: beyondCounted },
    expectancy: {
      followed: { n: followedR.length, expectancyR: mean(followedR) },
      notFollowed: { n: otherR.length, expectancyR: mean(otherR) },
    },
  };
}
