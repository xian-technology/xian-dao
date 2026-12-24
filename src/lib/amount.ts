/** Exact amounts. The chain counts with 30 decimals, so amounts stay text until they are drawn. */

import { fixed, fixedValueText } from "@xian-tech/client";

/** Canonical decimal text, such as "1200" or "0.25". */
export type Amount = string;

const PLAIN = /^\d+(\.\d+)?$/;

/** A number as the chain returns it: an integer, a big integer or a decimal. */
export function readAmount(value: unknown): Amount {
  if (typeof value === "number" || typeof value === "bigint") return String(value);
  return fixedValueText(value) ?? "0";
}

/** What a person typed, or null when it is no amount above zero. */
export function parseAmount(text: string): Amount | null {
  const trimmed = text.trim();
  if (!PLAIN.test(trimmed)) return null;
  const [whole = "0", fraction = ""] = trimmed.split(".");
  if (whole.length > 40 || fraction.length > 30) return null;
  const amount = [whole.replace(/^0+(?=\d)/, ""), fraction.replace(/0+$/, "")].filter(Boolean).join(".");
  return amount === "0" ? null : amount;
}

/** Why the text is no usable amount, or null when it is one. */
export function amountProblem(text: string, available?: Amount): string | null {
  if (text.includes(",")) return "Use a point for decimals, like 1.5, and no commas.";
  const amount = parseAmount(text);
  if (amount === null) return "Enter an amount above 0.";
  return available !== undefined && compare(amount, available) > 0
    ? `Only ${format(available)} is available.`
    : null;
}

/** The amount as a contract argument. */
export const encodeAmount = (amount: Amount) => fixed(amount);

const SCALE = 30;

function scaled(amount: Amount): bigint {
  const negative = amount.startsWith("-");
  const [whole = "0", fraction = ""] = amount.replace("-", "").split(".");
  const value = BigInt(whole + fraction.padEnd(SCALE, "0").slice(0, SCALE));
  return negative ? -value : value;
}

export function compare(a: Amount, b: Amount): number {
  const difference = scaled(a) - scaled(b);
  return difference > 0n ? 1 : difference < 0n ? -1 : 0;
}

export function add(...amounts: Amount[]): Amount {
  const sum = amounts.reduce((total, amount) => total + scaled(amount), 0n);
  const digits = String(sum).padStart(SCALE + 1, "0");
  return `${digits.slice(0, -SCALE)}.${digits.slice(-SCALE)}`.replace(/\.?0+$/, "");
}

/** part / whole as a number from 0 to 1, for bars and percentages. */
export function share(part: Amount, whole: Amount): number {
  const total = scaled(whole);
  return total === 0n ? 0 : Number((scaled(part) * 1_000_000n) / total) / 1_000_000;
}

/** Grouped for reading, with at most four decimals. A tiny rest shows as "<0.0001". */
export function format(amount: Amount): string {
  const [whole = "0", fraction = ""] = amount.split(".");
  const shown = fraction.slice(0, 4).replace(/0+$/, "");
  if (whole === "0" && !shown && fraction) return "<0.0001";
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return shown ? `${grouped}.${shown}` : grouped;
}

/** The next whole amount, since a seat cannot cast half a vote. */
export function roundUp(amount: Amount): Amount {
  const [whole = "0", fraction = ""] = amount.split(".");
  return /[1-9]/.test(fraction) ? add(whole, "1") : whole;
}

/** For large figures: no decimals from 1,000 on, two below. */
export function headline(amount: Amount): string {
  const [whole = "0", fraction = ""] = amount.split(".");
  const shown = whole.length > 3 ? whole : [whole, fraction.slice(0, 2).replace(/0+$/, "")].filter(Boolean).join(".");
  return shown === "0" ? format(amount) : format(shown);
}

/** Rounded down, so 49.96 % never reads as the 50 % it did not reach. */
export function percent(ratio: number): string {
  const tenths = Math.floor(ratio * 1000 + 1e-9) / 10;
  return `${Number.isInteger(tenths) || tenths >= 10 ? Math.floor(tenths) : tenths}%`;
}

/** Whether `part` is at least `percentage` percent of `whole`, computed exactly. */
export const reachesPercent = (part: Amount, whole: Amount, percentage: Amount) =>
  scaled(part) * 100n * 10n ** BigInt(SCALE) >= scaled(percentage) * scaled(whole);

/** `percentage` percent of `whole`. */
export const percentOf = (percentage: Amount, whole: Amount): Amount => {
  const digits = String((scaled(percentage) * scaled(whole)) / (100n * 10n ** BigInt(SCALE))).padStart(SCALE + 1, "0");
  return `${digits.slice(0, -SCALE)}.${digits.slice(-SCALE)}`.replace(/\.?0+$/, "");
};
