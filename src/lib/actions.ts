/** The calls inside a proposal: building them from a form and saying what they do. */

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

/** A rule and its new value, in words. */
export function ruleText(key: string, value: unknown): string {
  switch (key) {
    case "voting_seconds": return `Voting lasts ${duration(Number(value))}`;
    case "delay_seconds": return `Approved proposals wait ${duration(Number(value))}`;
    case "quorum_percent": return `The quorum is ${readAmount(value)}% of all votes`;
    case "quorum_votes": return `The quorum is at least ${format(readAmount(value))} votes`;
    case "approval_percent": return `Approval takes ${readAmount(value)}%`;
    case "proposal_votes": return `Making a proposal takes ${format(readAmount(value))} votes`;
    case "early_close": return value === true ? "Voting ends once the result is certain" : "Voting always lasts the full time";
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
  if (name === "change_rules" && hasExactly(kwargs, "settings")) {
    const changes = Object.entries(kwargs.settings as Kwargs).map(([key, value]) => ruleText(key, value));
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

/** What a call does. Anything not known exactly is shown as the plain call. */
export function describe(dao: Dao, action: Action): Description {
  const { contract, function: name, kwargs } = action;
  const plain: Description = { kind: "call", parts: [`Call ${contract}.${name}`] };
  if (contract === dao.contract) return describeOwn(dao, name, kwargs) ?? plain;
  if (contract === dao.power && name === "set_seats" && isText(kwargs.account)) {
    const seats = Number(kwargs.seats);
    return {
      kind: "seats",
      parts: seats === 0
        ? ["Remove ", { account: kwargs.account }, " as a member"]
        : ["Give ", { account: kwargs.account }, ` ${seats} ${seats === 1 ? "vote" : "votes"}`]
    };
  }
  if (hasExactly(kwargs, "amount", "to") && isText(kwargs.to)) {
    const amount = { amount: readAmount(kwargs.amount), token: contract };
    if (name === "transfer") return { kind: "pay", parts: ["Pay ", amount, " to ", { account: kwargs.to }] };
    if (name === "approve") {
      return {
        kind: "allow",
        parts: ["Let ", { account: kwargs.to }, " take up to ", amount, " from the treasury"],
        warning: "The account can take this money at any time later, without another vote."
      };
    }
  }
  return plain;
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
