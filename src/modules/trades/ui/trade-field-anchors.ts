/**
 * DOM ids the validation dialog's Fix button jumps to, per form path. The first id that exists on the page wins,
 * so each path lists the field first and its section (a collapsible <details>) as the fallback.
 */

const FULL_FIELD_IDS: Record<string, string> = {
  symbol: "t-symbol",
  chartSymbol: "t-chart-symbol",
  entryTime: "t-entry-time",
  timeframe: "t-tf",
  marketSession: "t-msession",
  entryPrice: "t-entry",
  plannedEntryPrice: "t-planned",
  stopLoss: "t-stop",
  takeProfit: "t-target",
  contracts: "t-contracts",
  entryType: "t-etype",
  exits: "t-add-leg",
  exitTime: "t-exit-time",
  exitReason: "t-exit-reason",
  postExit: "t-post-exit",
  maePrice: "t-mae",
  mfePrice: "t-mfe",
  commission: "t-comm",
  slippageTicks: "t-slip",
  setup: "t-setup",
  setupGrade: "t-grade",
  entryTrigger: "t-trigger",
  marketCondition: "t-cond",
  dayType: "t-daytype",
  openType: "t-opentype",
  htfBias: "t-htf",
  locationVsValue: "t-locv",
  locationVsVwap: "t-locw",
  atrPoints: "t-atr",
  newsEvent: "t-news",
  newsType: "t-news-type",
  newsName: "t-news-name",
  emotionalState: "t-emotion",
  tags: "t-tags",
  notes: "t-notes",
};

const QUICK_FIELD_IDS: Record<string, string> = {
  symbol: "q-symbol",
  chartSymbol: "q-chart-symbol",
  entryTime: "q-entry-time",
  entryPrice: "q-entry",
  plannedEntryPrice: "q-planned",
  stopLoss: "q-stop",
  takeProfit: "q-target",
  contracts: "q-contracts",
  setup: "q-setup",
  notes: "q-notes",
};

/** Id of a collapsible section of the full trade form ("sec-basics", "sec-exits", ...). */
export const tradeSectionDomId = (sectionId: string) => `sec-${sectionId}`;

/** Fix targets for a trade-form path, field first, then its section (full form only). */
export function tradeAnchors(path: string, sectionId: string, quick: boolean): string[] {
  if (quick) {
    const id = QUICK_FIELD_IDS[path];
    return id ? [id] : [];
  }
  const leg = /^exits\.(\d+)\.(price|contracts|time|reason)$/.exec(path);
  const legPrefix = { price: "leg-price", contracts: "leg-qty", time: "leg-time", reason: "leg-reason" } as const;
  const fieldId = leg ? `${legPrefix[leg[2] as keyof typeof legPrefix]}-${leg[1]}` : FULL_FIELD_IDS[path];
  return [...(fieldId ? [fieldId] : []), tradeSectionDomId(sectionId)];
}
