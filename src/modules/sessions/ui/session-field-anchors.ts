/** DOM ids the validation dialog's Fix button jumps to for a session-form path. The section card is the fallback. */
const SESSION_FIELD_IDS: Record<string, string> = {
  name: "s-name",
  strategyName: "s-strategy",
  strategyVersion: "s-version",
  status: "s-status",
  defaultLogMode: "s-logmode",
  tags: "s-tags",
  hypothesis: "s-hyp",
  instruments: "s-inst-filter",
  defaultSymbol: "s-default",
  timeframes: "s-tfs",
  chartType: "s-chart",
  platform: "s-platform",
  dataFrom: "s-from",
  dataTo: "s-to",
  "forward.accountType": "f-type",
  "forward.broker": "f-broker",
  "forward.accountLabel": "f-label",
  "forward.startedOn": "f-from",
  "forward.endedOn": "f-to",
  "crossTrading.chartSymbol": "s-cross-chart",
  "crossTrading.executionSymbol": "s-cross-exec",
  startingBalance: "s-balance",
  riskModel: "s-risk-model",
  riskValue: "s-risk-value",
  commissionPerContractRT: "s-comm",
  slippageTicksPerSide: "s-slip",
  breakevenThresholdR: "s-be",
  entryRules: "s-entry",
  exitRules: "s-exit",
  checklist: "s-checklist",
  notes: "s-notes",
  "propRules.accountSize": "p-size",
  "propRules.profitTarget": "p-target",
  "propRules.maxTrailingDrawdown": "p-dd",
  "propRules.trailingMode": "p-mode",
  "propRules.dailyLossLimit": "p-dll",
  "propRules.consistencyMaxDayPct": "p-cons",
  "propRules.minTradingDays": "p-days",
};

export const sessionSectionDomId = (sectionId: string) => `sec-${sectionId}`;

/** Fix targets for a session-form path: the field first, then its section. List paths (checklist.2) use the list's id. */
export function sessionAnchors(path: string, sectionId: string): string[] {
  const field = SESSION_FIELD_IDS[path] ?? SESSION_FIELD_IDS[path.replace(/\.\d+$/, "")];
  return [...(field ? [field] : []), sessionSectionDomId(sectionId)];
}
