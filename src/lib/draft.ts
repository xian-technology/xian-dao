/** A proposal being written: what the forms hold, and the calls they make. */

import { changeGuardian, changeProfile, changeRules, parseArgument, pay, setSeats } from "./actions";
import { parseAddress, safeLink } from "./address";
import { amountProblem, parseAmount } from "./amount";
import { LIMITS, ruleProblems, toRules, type RuleFields } from "./rules";
import type { Action, Dao, Rules } from "./types";

export interface Argument {
  name: string;
  type: string;
  value: string;
  /** Left out of the call, so the contract uses its default. */
  skip: boolean;
}

export type Draft =
  | { kind: "pay"; token: string; to: string; amount: string }
  | { kind: "rules"; fields: RuleFields }
  | { kind: "profile"; name: string; purpose: string; link: string }
  | { kind: "guardian"; account: string }
  | { kind: "seats"; account: string; seats: string }
  | { kind: "call"; contract: string; function: string; arguments: Argument[] };

export type DraftKind = Draft["kind"];
export type Built = { action: Action } | { problem: string };

export const ruleFields = (rules: Rules): RuleFields => ({ ...rules });

export function emptyDraft(kind: DraftKind, dao: Dao): Draft {
  switch (kind) {
    case "pay": return { kind, token: "currency", to: "", amount: "" };
    case "rules": return { kind, fields: ruleFields(dao.rules) };
    case "profile": return { kind, name: dao.name, purpose: dao.purpose, link: dao.link };
    case "guardian": return { kind, account: "" };
    case "seats": return { kind, account: "", seats: "1" };
    case "call": return { kind, contract: "", function: "", arguments: [] };
  }
}

/** What is wrong with a DAO's name, purpose and link, if anything. */
export function profileProblem(name: string, purpose: string, link: string): string | null {
  if (!name.trim()) return "Give the DAO a name.";
  if (name.length > LIMITS.name || purpose.length > LIMITS.purpose || link.length > LIMITS.link) return "This is too long.";
  return link && !safeLink(link) ? "The link has to start with https://." : null;
}

const need = (problem: string): Built => ({ problem });
const WHO = "Enter a full account address or a contract name.";

function buildCall(contract: string, name: string, args: Argument[]): Built {
  if (!contract || !name) return need("Choose a contract and one of its functions.");
  const kwargs: Record<string, unknown> = {};
  for (const argument of args.filter(({ skip }) => !skip)) {
    const parsed = parseArgument(argument.type, argument.value);
    if ("problem" in parsed) return need(`${argument.name}: ${parsed.problem}`);
    kwargs[argument.name] = parsed.value;
  }
  return { action: { contract, function: name, kwargs } };
}

function buildRules(dao: Dao, fields: RuleFields): Built {
  const problem = Object.values(ruleProblems(fields, dao.token === null))[0];
  if (problem) return need(problem);
  const action = changeRules(dao, toRules(fields, dao.token === null));
  return Object.keys(action.kwargs.settings as object).length ? { action } : need("Nothing has changed yet.");
}

function buildProfile(dao: Dao, { name, purpose, link }: { name: string; purpose: string; link: string }): Built {
  const problem = profileProblem(name, purpose, link);
  if (problem) return need(problem);
  const same = name === dao.name && purpose === dao.purpose && link === dao.link;
  return same ? need("Nothing has changed yet.") : { action: changeProfile(dao, name.trim(), purpose.trim(), link.trim()) };
}

function buildPayment(token: string, to: string, amount: string): Built {
  const recipient = parseAddress(to);
  if (!recipient) return need(WHO);
  const problem = amountProblem(amount);
  return problem ? need(problem) : { action: pay(token, recipient, parseAmount(amount)!) };
}

function buildSeats(dao: Dao, who: string, seats: string): Built {
  const account = parseAddress(who);
  if (!account) return need(WHO);
  return /^\d{1,6}$/.test(seats) ? { action: setSeats(dao, account, Number(seats)) } : need("Votes are a whole number. 0 removes the member.");
}

function buildGuardian(dao: Dao, who: string): Built {
  if (!who.trim()) return { action: changeGuardian(dao, null) };
  const account = parseAddress(who);
  return account ? { action: changeGuardian(dao, account) } : need(WHO);
}

/** The call a draft stands for, or what is still missing. */
export function build(dao: Dao, draft: Draft): Built {
  switch (draft.kind) {
    case "pay": return buildPayment(draft.token, draft.to, draft.amount);
    case "rules": return buildRules(dao, draft.fields);
    case "profile": return buildProfile(dao, draft);
    case "guardian": return buildGuardian(dao, draft.account);
    case "seats": return buildSeats(dao, draft.account, draft.seats);
    case "call": return buildCall(draft.contract, draft.function, draft.arguments);
  }
}
