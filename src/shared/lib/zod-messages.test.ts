import { describe, expect, it } from "vitest";
import { z } from "zod";
import { humanizeZodMessage } from "./zod-messages";

describe("humanizeZodMessage", () => {
  it("maps a NaN or missing number to 'Enter a number'", () => {
    expect(humanizeZodMessage("Invalid input: expected number, received NaN")).toBe("Enter a number");
    expect(humanizeZodMessage("Invalid input: expected number, received undefined")).toBe("Enter a number");
    expect(humanizeZodMessage("Expected number, received nan")).toBe("Enter a number");
  });

  it("maps a missing string to Required and a wrong type to a hint", () => {
    expect(humanizeZodMessage("Invalid input: expected string, received undefined")).toBe("Required");
    expect(humanizeZodMessage("Invalid input: expected string, received number")).toBe("Enter text");
    expect(humanizeZodMessage("Invalid input: expected boolean, received string")).toBe("Choose yes or no");
    expect(humanizeZodMessage("Invalid input: expected int, received number")).toBe("Use a whole number");
  });

  it("maps invalid enum values to 'Pick an option'", () => {
    expect(humanizeZodMessage('Invalid option: expected one of "long"|"short"')).toBe("Pick an option");
    expect(humanizeZodMessage('Invalid input: expected "app"')).toBe("Pick an option");
    expect(humanizeZodMessage("Invalid input")).toBe("Pick a valid option");
  });

  it("maps bounds", () => {
    expect(humanizeZodMessage("Too small: expected number to be >0")).toBe("Must be greater than 0");
    expect(humanizeZodMessage("Too small: expected number to be >=0")).toBe("Must be 0 or more");
    expect(humanizeZodMessage("Too small: expected number to be >=2")).toBe("Must be at least 2");
    expect(humanizeZodMessage("Too big: expected number to be <=100")).toBe("Must be at most 100");
    expect(humanizeZodMessage("Too small: expected string to have >=1 characters")).toBe("Required");
    expect(humanizeZodMessage("Too small: expected string to have >=3 characters")).toBe("Use at least 3 characters");
    expect(humanizeZodMessage("Too small: expected array to have >=1 items")).toBe("Pick at least one");
  });

  it("leaves messages that are already plain English alone", () => {
    expect(humanizeZodMessage("Stop must be below entry for a long")).toBe("Stop must be below entry for a long");
    expect(humanizeZodMessage("Whole contracts only")).toBe("Whole contracts only");
  });

  it("covers the messages zod 4 really produces", () => {
    const schema = z.object({
      a: z.number(),
      b: z.enum(["x", "y"]),
      c: z.number().positive(),
      d: z.string().min(1),
      e: z.array(z.string()).min(1),
    });
    const result = schema.safeParse({ a: NaN, b: "z", c: 0, d: "", e: [] });
    expect(result.success).toBe(false);
    if (!result.success) {
      const byPath = Object.fromEntries(result.error.issues.map((i) => [i.path.join("."), humanizeZodMessage(i.message)]));
      expect(byPath).toEqual({
        a: "Enter a number",
        b: "Pick an option",
        c: "Must be greater than 0",
        d: "Required",
        e: "Pick at least one",
      });
    }
  });
});
