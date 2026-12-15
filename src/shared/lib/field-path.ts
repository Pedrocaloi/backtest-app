/**
 * Maps dotted form paths ("exits.0.time") to human labels and form sections.
 * A table is an ordered list of rules; the first rule whose pattern matches wins. In a pattern, `*` matches one
 * numeric segment and its value is handed to the label function (0-based).
 */

export interface FieldRule {
  pattern: string;
  /** Section id this field belongs to. */
  section: string;
  label: string | ((indexes: number[]) => string);
}

export interface SectionDef {
  id: string;
  title: string;
}

export interface PathDescription {
  label: string;
  sectionId: string;
  sectionTitle: string;
  /** Position used to order issues inside a section (the rule's position in the table). */
  order: number;
  /** True when no rule matched and the label was derived from the path itself. */
  fallback: boolean;
}

function matchPattern(pattern: string[], segments: string[]): number[] | null {
  if (pattern.length !== segments.length) return null;
  const indexes: number[] = [];
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] === "*") {
      if (!/^\d+$/.test(segments[i])) return null;
      indexes.push(Number(segments[i]));
    } else if (pattern[i] !== segments[i]) {
      return null;
    }
  }
  return indexes;
}

/** "chartInstrumentSnapshot" -> "Chart instrument snapshot". */
export function humanizeKey(key: string): string {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return spaced ? spaced[0].toUpperCase() + spaced.slice(1) : "Value";
}

export function createPathDescriber(sections: readonly SectionDef[], rules: readonly FieldRule[], otherSectionId = "other") {
  const sectionTitle = (id: string) => sections.find((s) => s.id === id)?.title ?? "Other";
  const compiled = rules.map((r, order) => ({ ...r, order, parts: r.pattern.split(".") }));

  return function describe(path: string): PathDescription {
    const segments = path === "" ? [] : path.split(".");
    for (const rule of compiled) {
      const indexes = matchPattern(rule.parts, segments);
      if (!indexes) continue;
      const label = typeof rule.label === "function" ? rule.label(indexes) : rule.label;
      return { label, sectionId: rule.section, sectionTitle: sectionTitle(rule.section), order: rule.order, fallback: false };
    }
    // Unknown path: label it from its segments so the user still sees something readable.
    const words = segments.map((s) => (/^\d+$/.test(s) ? `item ${Number(s) + 1}` : humanizeKey(s)));
    const label = words.length > 0 ? words.join(" · ") : "Trade";
    return { label, sectionId: otherSectionId, sectionTitle: sectionTitle(otherSectionId), order: Number.MAX_SAFE_INTEGER, fallback: true };
  };
}
