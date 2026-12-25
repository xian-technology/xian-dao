/** The form that creates a DAO: what is missing, and the call it makes. */

import { isContractName, parseAddress } from "./address";
import { encodeAmount } from "./amount";
import { encodeRules } from "./chain";
import { profileProblem, type Draft } from "./draft";
import { LIMITS, ruleProblems, toRules, type RuleFields } from "./rules";
import type { Action } from "./types";

export interface CreateFields {
  profile: Extract<Draft, { kind: "profile" }>;
  /** Null as long as the name follows the name of the DAO. */
  contract: string | null;
  voting: "token" | "seats";
  token: string;
  seats: { account: string; votes: string }[];
  rules: RuleFields;
  guardian: string;
}
type Complete = CreateFields & { contract: string };

function seatProblem(seats: CreateFields["seats"]): string | null {
  const accounts = seats.map(({ account }) => parseAddress(account));
  if (accounts.includes(null)) return "Enter the full address of every member.";
  if (new Set(accounts).size < accounts.length) return "List each member only once.";
  if (seats.length > LIMITS.seats) return `At most ${LIMITS.seats} members to start with.`;
  return seats.every(({ votes }) => /^[1-9]\d{0,5}$/.test(votes)) ? null : "Give every member at least one vote.";
}

/** What keeps the DAO from being created, as short sentences. */
export function creationProblems(fields: Complete, known: { taken: boolean; tokenFound: boolean }): string[] {
  const { profile, contract, voting, seats, rules, guardian } = fields;
  return [
    profileProblem(profile.name, profile.purpose, profile.link),
    known.taken ? "Choose a contract name that is free." : contract && !isContractName(contract) ? "Correct the contract name." : null,
    voting === "seats" ? seatProblem(seats) : known.tokenFound ? null : "Choose the token that votes.",
    (voting === "seats" || known.tokenFound) && Object.keys(ruleProblems(rules, voting === "seats")).length ? "Correct the rules." : null,
    guardian.trim() && !parseAddress(guardian) ? "Enter the full address of the guardian." : null
  ].filter((problem) => problem !== null);
}

export function creation(factory: string, fields: Complete): Action {
  const { profile, contract, voting, token, seats, rules, guardian } = fields;
  const bySeats = voting === "seats";
  return {
    contract: factory,
    function: "create_dao",
    kwargs: {
      contract,
      name: profile.name.trim(),
      purpose: profile.purpose.trim(),
      link: profile.link.trim(),
      settings: encodeRules(toRules(rules, bySeats), encodeAmount),
      ...(bySeats
        ? { seats: Object.fromEntries(seats.map(({ account, votes }) => [parseAddress(account)!, Number(votes)])) }
        : { token }),
      ...(guardian.trim() ? { guardian: parseAddress(guardian) } : {})
    }
  };
}
