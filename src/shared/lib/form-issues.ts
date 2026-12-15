/**
 * The shape the validation summary dialog renders. Built by pure functions from a form's raw error map
 * (dotted path -> message), so every form shares one dialog and the logic stays testable.
 */

export interface FormIssue {
  /** Dotted path of the field ("exits.0.time"). */
  key: string;
  sectionId: string;
  sectionTitle: string;
  /** Human field label ("Exit leg 1 · Time"). */
  label: string;
  /** Plain-English message. */
  message: string;
  /** Contextual hints, one paragraph each (may be empty). */
  hints: string[];
  /** DOM ids to try, in order, when the Fix button is pressed (the field first, then its section). */
  anchors: string[];
}

export interface IssueGroup {
  sectionId: string;
  sectionTitle: string;
  issues: FormIssue[];
}

/** Groups issues by section, keeping the order in which sections first appear. */
export function groupIssues(issues: readonly FormIssue[]): IssueGroup[] {
  const groups: IssueGroup[] = [];
  for (const issue of issues) {
    let g = groups.find((x) => x.sectionId === issue.sectionId);
    if (!g) {
      g = { sectionId: issue.sectionId, sectionTitle: issue.sectionTitle, issues: [] };
      groups.push(g);
    }
    g.issues.push(issue);
  }
  return groups;
}

/** "3 fields need attention" / "1 field needs attention". */
export function attentionLabel(count: number): string {
  return count === 1 ? "1 field needs attention" : `${count} fields need attention`;
}
