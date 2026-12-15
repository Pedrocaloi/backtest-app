/**
 * Turns raw validation messages (zod 3 and zod 4 wording) into plain English a trader can act on.
 * Messages that are already written for people ("Stop must be below entry for a long") pass through unchanged.
 */

const UNSET = /^(nan|undefined|null)$/i;

function numberBound(op: string, n: string): string {
  switch (op) {
    case ">":
      return n === "0" ? "Must be greater than 0" : `Must be greater than ${n}`;
    case ">=":
      return n === "0" ? "Must be 0 or more" : `Must be at least ${n}`;
    case "<":
      return `Must be less than ${n}`;
    default:
      return `Must be at most ${n}`;
  }
}

export function humanizeZodMessage(raw: string): string {
  const message = raw.trim();
  if (!message) return "This value is not valid";

  // Wrong type. Zod 4: "Invalid input: expected number, received NaN". Zod 3: "Expected number, received nan".
  const type = /^(?:invalid input: )?expected (\w+), received (.+)$/i.exec(message);
  if (type) {
    const expected = type[1].toLowerCase();
    const received = type[2].trim();
    if (expected === "int") return "Use a whole number";
    if (expected === "number" || expected === "bigint") return "Enter a number";
    if (expected === "string") return UNSET.test(received) ? "Required" : "Enter text";
    if (expected === "boolean") return "Choose yes or no";
    if (expected === "array") return UNSET.test(received) ? "Required" : "Pick or add at least one value";
    if (expected === "object") return "Some required details are missing";
    return "This value is not valid";
  }

  if (/^invalid option\b/i.test(message) || /^invalid enum value\b/i.test(message)) return "Pick an option";
  if (/^invalid input: expected ".*"/i.test(message)) return "Pick an option";

  // Too small / too big. "Too small: expected number to be >=0", "Too small: expected string to have >=1 characters".
  const bound = /^too (small|big): expected (number|string|array|set|bigint|date)\b.*?(>=|<=|>|<)\s*([\d.\-]+)\s*(characters?|items?|elements?)?/i.exec(message);
  if (bound) {
    const [, size, kind, op, n] = bound;
    const lower = size.toLowerCase() === "small";
    if (kind === "number" || kind === "bigint") return numberBound(op, n);
    if (kind === "string") {
      if (lower) return n === "1" ? "Required" : `Use at least ${n} characters`;
      return `Use at most ${n} characters`;
    }
    if (lower) return n === "1" ? "Pick at least one" : `Add at least ${n} items`;
    return `Use at most ${n} items`;
  }

  if (/^invalid string: must match pattern/i.test(message) || /^invalid string\b/i.test(message)) return "Use the expected format";
  if (/^invalid input$/i.test(message) || /^invalid_union$/i.test(message)) return "Pick a valid option";
  if (/^required$/i.test(message)) return "Required";
  if (/^string must contain at least 1 character/i.test(message)) return "Required";
  return message;
}
