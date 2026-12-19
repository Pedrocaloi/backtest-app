import { describe, expect, it } from "vitest";
import {
  decimalsFromTick,
  formatCurrency,
  formatDuration,
  formatPercent,
  formatPrice,
  formatR,
  formatRatio,
  formatTicks,
  formatBytes,
} from "./format";

describe("format", () => {
  it("currency uses a true minus and optional plus", () => {
    expect(formatCurrency(1234.5)).toBe("+$1,234.50");
    expect(formatCurrency(-320)).toBe("−$320.00");
    expect(formatCurrency(1234.5, { sign: false })).toBe("$1,234.50");
    expect(formatCurrency(0)).toBe("$0.00");
    expect(formatCurrency(-0.001)).toBe("$0.00");
    expect(formatCurrency(null)).toBe("—");
  });
  it("R multiples", () => {
    expect(formatR(1.25)).toBe("+1.25R");
    expect(formatR(-0.5)).toBe("−0.50R");
    expect(formatR(0)).toBe("0.00R");
    expect(formatR(null)).toBe("—");
  });
  it("percent", () => {
    expect(formatPercent(0.4567)).toBe("45.7%");
    expect(formatPercent(-0.05, 0)).toBe("−5%");
    expect(formatPercent(0.1, 1, true)).toBe("+10.0%");
  });
  it("ratios show infinity and dash", () => {
    expect(formatRatio(Infinity)).toBe("∞");
    expect(formatRatio(null)).toBe("—");
    expect(formatRatio(1.5)).toBe("1.50");
  });
  it("ticks", () => {
    expect(formatTicks(12)).toBe("12 ticks");
    expect(formatTicks(1)).toBe("1 tick");
    expect(formatTicks(-2.5, { sign: true })).toBe("−2.5 ticks");
    expect(formatTicks(8, { sign: true })).toBe("+8 ticks");
  });
  it("price decimals derive from tick size", () => {
    expect(decimalsFromTick(0.25)).toBe(2);
    expect(decimalsFromTick(0.1)).toBe(1);
    expect(decimalsFromTick(5)).toBe(0);
    expect(decimalsFromTick(0.03125)).toBe(5);
    expect(decimalsFromTick(0.00005)).toBe(5);
    expect(decimalsFromTick(0.0000005)).toBe(7);
    expect(formatPrice(5000.5, 0.25)).toBe("5,000.50");
    expect(formatPrice(1.0825, 0.00005)).toBe("1.08250");
  });
  it("durations", () => {
    expect(formatDuration(85)).toBe("1h 25m");
    expect(formatDuration(45)).toBe("45m");
    expect(formatDuration(120)).toBe("2h");
    expect(formatDuration(1500)).toBe("1d 1h");
    expect(formatDuration(null)).toBe("—");
  });
});

describe("formatBytes", () => {
  it("uses binary units with trimmed decimals", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(812)).toBe("812 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(1024 * 100)).toBe("100 KB");
    expect(formatBytes(12 * 1024 * 1024)).toBe("12 MB");
    expect(formatBytes(1.25 * 1024 ** 3)).toBe("1.25 GB");
    expect(formatBytes(null)).toBe("—");
    expect(formatBytes(-1)).toBe("—");
  });
});
