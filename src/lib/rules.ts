/** The rules a DAO decides by: starting points, limits and what they mean in words. */

import { compare, format, parseAmount, percentOf, type Amount } from "./amount";
import { DAY, HOUR, MINUTE, duration } from "./time";
import type { Rules } from "./types";

/** Limits of the contract. */
export const LIMITS = {
  minVotingSeconds: 5 * MINUTE,
  maxSeconds: 30 * DAY,
  name: 60,
  purpose: 500,
  link: 200,
  title: 120,
  description: 10_000,
  reason: 250,
  actions: 10,
  seats: 50
} as const;

export interface Preset {
  id: string;
  name: string;
  summary: string;
  rules: Pick<Rules, "votingSeconds" | "delaySeconds" | "quorumPercent" | "approvalPercent" | "earlyClose">;
}

export const PRESETS: Preset[] = [
  {
    id: "standard",
    name: "Standard",
    summary: "Five days to vote, two days before anything runs.",
    rules: { votingSeconds: 5 * DAY, delaySeconds: 2 * DAY, quorumPercent: "10", approvalPercent: "50", earlyClose: false }
  },
  {
    id: "careful",
    name: "Careful",
    summary: "A week to vote and a two-thirds majority, for large treasuries.",
    rules: { votingSeconds: 7 * DAY, delaySeconds: 4 * DAY, quorumPercent: "20", approvalPercent: "66", earlyClose: false }
  },
  {
    id: "team",
    name: "Small team",
    summary: "Closes as soon as the result is certain. For people who know each other.",
    rules: { votingSeconds: 3 * DAY, delaySeconds: 12 * HOUR, quorumPercent: "50", approvalPercent: "50", earlyClose: true }
  }
];

/** "more than half" or "at least 66 %" of the votes for and against. */
export const majority = (approval: Amount) => (approval === "50" ? "more than half" : `at least ${approval}%`);

/** The rules as sentences, for the summary and the rules page. */
export function explainRules(rules: Rules, unit: string): string[] {
  const quorum = [
    `votes for and abstentions reach ${rules.quorumPercent}% of all votes`,
    ...(rules.quorumVotes === "0" ? [] : [`never fewer than ${format(rules.quorumVotes)} ${unit}`])
  ].join(", ");
  return [
    rules.proposalVotes === "0"
      ? "Every member can make a proposal."
      : `Making a proposal takes ${format(rules.proposalVotes)} ${unit}.`,
    `Voting lasts ${duration(rules.votingSeconds)}${rules.earlyClose ? ", or until the result is certain" : ""}.`,
    `A proposal passes when ${majority(rules.approvalPercent)} of the votes for and against are for it, and ${quorum}.`,
    rules.delaySeconds === 0
      ? "Approved proposals can run at once."
      : `Approved proposals wait ${duration(rules.delaySeconds)} before they can run, so everybody can react.`
  ];
}

/** Things worth a second look before creating a DAO. */
export function ruleWarnings(rules: Rules, supply: Amount | null): string[] {
  const warnings: string[] = [];
  if (rules.delaySeconds < HOUR) {
    warnings.push("With almost no waiting time, nobody can step in after a bad vote.");
  }
  if (rules.votingSeconds < DAY) {
    warnings.push("With less than a day to vote, many members will miss it.");
  }
  if (rules.quorumVotes !== "0" && supply && compare(rules.quorumVotes, percentOf("50", supply)) > 0) {
    warnings.push("The minimum is more than half of all tokens. The DAO may never reach it.");
  }
  return warnings;
}

/** The rules of the contract, as the form has them: all text, checked on the way out. */
export interface RuleFields {
  votingSeconds: number;
  delaySeconds: number;
  quorumPercent: string;
  quorumVotes: string;
  approvalPercent: string;
  proposalVotes: string;
  earlyClose: boolean;
}

const inRange = (text: string, low: number, high: number) =>
  /^\d+(\.\d+)?$/.test(text) && Number(text) >= low && Number(text) <= high;

/** Problems by field; an empty object means `toRules` gives rules the contract accepts. */
export function ruleProblems(fields: RuleFields, seats: boolean): Partial<Record<keyof RuleFields, string>> {
  const problems: Partial<Record<keyof RuleFields, string>> = {};
  if (fields.votingSeconds < LIMITS.minVotingSeconds || fields.votingSeconds > LIMITS.maxSeconds) {
    problems.votingSeconds = "Between 5 minutes and 30 days.";
  }
  if (fields.delaySeconds < 0 || fields.delaySeconds > LIMITS.maxSeconds) {
    problems.delaySeconds = "At most 30 days.";
  }
  if (!inRange(fields.quorumPercent, seats ? 1 : 0, 100)) {
    problems.quorumPercent = `A number from ${seats ? 1 : 0} to 100.`;
  }
  if (!inRange(fields.approvalPercent, 50, 100)) problems.approvalPercent = "A number from 50 to 100.";
  if (!seats && parseAmount(fields.quorumVotes) === null) {
    problems.quorumVotes = "Enter an amount above 0. It protects the DAO while few people take part.";
  }
  if (!seats && fields.proposalVotes.trim() !== "0" && parseAmount(fields.proposalVotes) === null) {
    problems.proposalVotes = "Enter 0 or more.";
  }
  return problems;
}

export function toRules(fields: RuleFields, seats: boolean): Rules {
  const amount = (text: string) => parseAmount(text) ?? "0";
  return {
    votingSeconds: fields.votingSeconds,
    delaySeconds: fields.delaySeconds,
    quorumPercent: amount(fields.quorumPercent),
    approvalPercent: amount(fields.approvalPercent),
    quorumVotes: seats ? "0" : amount(fields.quorumVotes),
    proposalVotes: seats ? "0" : amount(fields.proposalVotes),
    earlyClose: fields.earlyClose
  };
}

/** Token minimums that fit the supply: 1 % of it for the quorum, 0.1 % to propose. */
export function suggestVotes(supply: Amount | null): Pick<RuleFields, "quorumVotes" | "proposalVotes"> {
  if (!supply) return { quorumVotes: "", proposalVotes: "0" };
  const part = (percentage: Amount) => percentOf(percentage, supply).split(".")[0]!;
  const atLeastOne = (amount: string) => (amount === "0" ? "1" : amount);
  return { quorumVotes: atLeastOne(part("1")), proposalVotes: atLeastOne(part("0.1")) };
}
