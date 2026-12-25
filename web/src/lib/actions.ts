/** The calls inside a proposal: building them from a form and saying what they do. */

import { fixedValueText } from "@xian-tech/client";

import { encodeAmount, format, readAmount, type Amount } from "./amount";
import { encodeRules } from "./chain";
import { duration } from "./time";
import type { Action, Dao, Kwargs, Rules } from "./types";

export const pay = (token: string, to: string, amount: Amount): Action => ({
  contract: token,
  function: "transfer",
  kwargs: { amount: encodeAmount(amount), to }
});

const own = (dao: Dao, name: string, kwargs: Kwargs): Action => ({ contract: dao.contract, function: name, kwargs });

export const changeProfile = (dao: Dao, name: string, purpose: string, link: string) =>
  own(dao, "change_profile", { name, purpose, link });

export const changeGuardian = (dao: Dao, account: string | null) => own(dao, "change_guardian", { account });

/** Only the rules that differ, so two such proposals do not undo each other. */
export function changeRules(dao: Dao, rules: Rules): Action {
  const before = encodeRules(dao.rules, (amount) => amount);
  const after = encodeRules(rules, (amount) => amount);
  const encoded = encodeRules(rules, encodeAmount);
  const changed = Object.keys(after).filter((key) => before[key] !== after[key]);
  return own(dao, "change_rules", { settings: Object.fromEntries(changed.map((key) => [key, encoded[key]])) });
}

export const setSeats = (dao: Dao, account: string, seats: number): Action => ({
  contract: dao.power,
  function: "set_seats",
  kwargs: { account, seats }
});

/** One part of a sentence; the page shows accounts and amounts in their own way. */
export type Part = string | { account: string } | { amount: Amount; token: string };

export interface Description {
  kind: "pay" | "rules" | "guardian" | "profile" | "seats" | "allow" | "call";
  parts: Part[];
  /** Said when the call can do more than it seems to. */
  warning?: string;
}

const isText = (value: unknown): value is string => typeof value === "string";
const hasExactly = (kwargs: Kwargs, ...names: string[]) =>
  Object.keys(kwargs).length === names.length && names.every((name) => name in kwargs);

/** A proposal can hold any values, also ones its calls will refuse. */
const isNumber = (value: unknown) =>
  typeof value === "number" || typeof value === "bigint" || fixedValueText(value) !== undefined;
const isDict = (value: unknown): value is Kwargs =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A rule and its new value, in words. */
export function ruleText(key: string, value: unknown): string {
  const usable = key === "early_close" ? typeof value === "boolean" : isNumber(value);
  switch (usable && key) {
    case "voting_seconds": return `Voting lasts ${duration(Number(value))}`;
    case "delay_seconds": return `Approved proposals wait ${duration(Number(value))}`;
    case "quorum_percent": return `The quorum is ${readAmount(value)}% of all votes`;
    case "quorum_votes": return `The quorum is at least ${format(readAmount(value))} votes`;
    case "approval_percent": return `Approval takes ${readAmount(value)}%`;
    case "proposal_votes": return `Making a proposal takes ${format(readAmount(value))} votes`;
    case "early_close": return value ? "Voting ends once the result is certain" : "Voting always lasts the full time";
    default: return `${key}: ${showValue(value)}`;
  }
}

/** Any contract argument as readable text. */
export function showValue(value: unknown): string {
  if (typeof value === "string") return value;
  return JSON.stringify(value, (_, item: unknown) =>
    typeof item === "bigint" || (item !== null && typeof item === "object" && "__fixed__" in item)
      ? readAmount(item)
      : item
  );
}

/** The parts of the profile that change; all of them once nothing differs any more. */
function profileText(dao: Dao, { name, purpose, link }: Kwargs): string {
  const parts = [
    { now: dao.name, next: name, text: `the name to “${name}”` },
    { now: dao.purpose, next: purpose, text: purpose ? `the purpose to “${purpose}”` : "no purpose" },
    { now: dao.link, next: link, text: link ? `the website to ${link}` : "no website" }
  ];
  const changed = parts.filter(({ now, next }) => now !== next);
  return `Set ${(changed.length ? changed : parts).map(({ text }) => text).join(", ")}`;
}

function describeOwn(dao: Dao, name: string, kwargs: Kwargs): Description | null {
  if (name === "change_rules" && hasExactly(kwargs, "settings") && isDict(kwargs.settings)) {
    const changes = Object.entries(kwargs.settings).map(([key, value]) => ruleText(key, value));
    return { kind: "rules", parts: [`Change the rules: ${changes.join("; ")}`] };
  }
  if (name === "change_guardian") {
    return isText(kwargs.account)
      ? { kind: "guardian", parts: ["Make ", { account: kwargs.account }, " the guardian"] }
      : { kind: "guardian", parts: ["Remove the guardian"] };
  }
  if (name === "change_profile" && isText(kwargs.name)) {
    return { kind: "profile", parts: [profileText(dao, { purpose: "", link: "", ...kwargs })] };
  }
  return null;
}

function describeSeats(name: string, { account, seats }: Kwargs): Description | null {
  if (name !== "set_seats" || !isText(account) || !isNumber(seats)) return null;
  const count = Number(seats);
  return {
    kind: "seats",
    parts: count === 0
      ? ["Remove ", { account }, " as a member"]
      : ["Give ", { account }, ` ${count} ${count === 1 ? "vote" : "votes"}`]
  };
}

function describeToken(token: string, name: string, kwargs: Kwargs): Description | null {
  const { amount, to } = kwargs;
  if (!hasExactly(kwargs, "amount", "to") || !isNumber(amount) || !isText(to)) return null;
  const money = { amount: readAmount(amount), token };
  if (name === "transfer") return { kind: "pay", parts: ["Pay ", money, " to ", { account: to }] };
  if (name !== "approve") return null;
  return {
    kind: "allow",
    parts: ["Let ", { account: to }, " take up to ", money, " from the treasury"],
    warning: "The account can take this money at any time later, without another vote."
  };
}

/** What a call does. Anything not known exactly is shown as the plain call. */
export function describe(dao: Dao, { contract, function: name, kwargs }: Action): Description {
  const known =
    contract === dao.contract ? describeOwn(dao, name, kwargs)
    : contract === dao.power ? describeSeats(name, kwargs)
    : describeToken(contract, name, kwargs);
  return known ?? { kind: "call", parts: [`Call ${contract}.${name}`] };
}

/** The value of a contract argument from what was typed, or an explanation. */
export function parseArgument(type: string, input: string): { value: unknown } | { problem: string } {
  const text = input.trim();
  switch (type) {
    case "str": return { value: input };
    case "int":
      return /^-?\d+$/.test(text)
        ? { value: Number.isSafeInteger(Number(text)) ? Number(text) : BigInt(text) }
        : { problem: "A whole number, like 42." };
    case "decimal":
    case "float":
      return /^-?\d+(\.\d{1,30})?$/.test(text) ? { value: encodeAmount(text) } : { problem: "A number, like 1.5." };
    case "bool":
      return text === "True" || text === "False" ? { value: text === "True" } : { problem: "True or False." };
    default:
      return parseJson(text);
  }
}

function parseJson(text: string): { value: unknown } | { problem: string } {
  try {
    const value: unknown = JSON.parse(text);
    // A binary float would not arrive as the number that was typed.
    return JSON.stringify(value).match(/[:[,]\s*-?\d+\.\d/)
      ? { problem: 'Write decimals as {"__fixed__": "1.5"}.' }
      : { value };
  } catch {
    return { problem: 'JSON, like ["a", 1] or "text".' };
  }
}
