import { describe as group, expect, it } from "vitest";
import { changeGuardian, changeRules, describe, parseArgument, pay, ruleText, setSeats } from "./actions";
import { dao } from "./testData";
import type { Action } from "./types";

const BOB = "b".repeat(64);
const parts = (action: Action) => describe(dao, action).parts;

group("describe", () => {
  it("names payments with their token and receiver", () => {
    expect(parts(pay("currency", BOB, "12.5")))
      .toEqual(["Pay ", { amount: "12.5", token: "currency" }, " to ", { account: BOB }]);
  });
  it("warns about allowances", () => {
    const action = { ...pay("currency", BOB, "5"), function: "approve" };
    expect(describe(dao, action)).toMatchObject({ kind: "allow", warning: expect.stringMatching(/any time/) });
  });
  it("shows a call it does not know exactly as it is", () => {
    const odd = { contract: "con_x", function: "transfer", kwargs: { amount: 1, to: BOB, memo: "hi" } };
    expect(describe(dao, odd)).toEqual({ kind: "call", parts: ["Call con_x.transfer"] });
    // The same function names on another contract mean nothing special.
    expect(describe(dao, { contract: "con_x", function: "set_seats", kwargs: { account: BOB, seats: 1 } }).kind).toBe("call");
    expect(describe(dao, { contract: "con_x", function: "change_guardian", kwargs: { account: BOB } }).kind).toBe("call");
  });
  it("explains changes to the DAO itself", () => {
    const rules = { ...dao.rules, votingSeconds: 432000, quorumVotes: "150.5" };
    const action = changeRules(dao, rules);
    expect(action.kwargs).toEqual({ settings: { voting_seconds: 432000, quorum_votes: { __fixed__: "150.5" } } });
    expect(parts(action)).toEqual(["Change the rules: Voting lasts 5 days; The quorum is at least 150.5 votes"]);
    expect(parts(changeGuardian(dao, null))).toEqual(["Remove the guardian"]);
    expect(parts(setSeats(dao, BOB, 0))).toEqual(["Remove ", { account: BOB }, " as a member"]);
    expect(parts(setSeats(dao, BOB, 2))).toEqual(["Give ", { account: BOB }, " 2 votes"]);
  });
});

group("parseArgument", () => {
  it.each([
    ["str", " x ", { value: " x " }],
    ["int", "42", { value: 42 }],
    ["int", "90071992547409931", { value: 90071992547409931n }],
    ["int", "4.2", { problem: expect.any(String) }],
    ["decimal", "1.50", { value: { __fixed__: "1.5" } }],
    ["decimal", "x", { problem: expect.any(String) }],
    ["bool", "False", { value: false }],
    ["bool", "no", { problem: expect.any(String) }],
    ["dict", '{"a": 1}', { value: { a: 1 } }],
    ["dict", '{"a": 1.5}', { problem: expect.stringContaining("__fixed__") }],
    ["list", "nope", { problem: expect.stringContaining("JSON") }]
  ])("%s %s", (type, input, result) => {
    expect(parseArgument(type, input)).toEqual(result);
  });
});

group("ruleText", () => {
  it.each([
    ["voting_seconds", 259200, "Voting lasts 3 days"],
    ["delay_seconds", 3600, "Approved proposals wait 1 hour"],
    ["quorum_percent", 20, "The quorum is 20% of all votes"],
    ["quorum_votes", { __fixed__: "1500" }, "The quorum is at least 1,500 votes"],
    ["approval_percent", 66, "Approval takes 66%"],
    ["proposal_votes", 10, "Making a proposal takes 10 votes"],
    ["early_close", true, "Voting ends once the result is certain"],
    ["early_close", false, "Voting always lasts the full time"],
    ["owner", [1, 2n], "owner: [1,\"2\"]"]
  ])("puts %s into words", (key, value, words) => {
    expect(ruleText(key, value)).toBe(words);
  });
});

group("details of an action", () => {
  const own = (name: string, kwargs: object) => ({ contract: dao.contract, function: name, kwargs: { ...kwargs } });
  it("names only what changes in the profile, and all of it when nothing does", () => {
    const old = { name: dao.name, purpose: dao.purpose, link: dao.link };
    expect(parts(own("change_profile", { ...old, name: "Lake" }))).toEqual(["Set the name to “Lake”"]);
    expect(parts(own("change_profile", old))).toEqual([`Set the name to “${dao.name}”, no purpose, no website`]);
  });
  it("does not guess at incomplete calls", () => {
    expect(describe(dao, own("change_profile", { name: 5 })).kind).toBe("call");
    expect(describe(dao, own("propose", { name: "Lake" }))).toEqual({ kind: "call", parts: ["Call con_club.propose"] });
    expect(describe(dao, own("change_rules", { settings: {}, more: 1 })).kind).toBe("call");
  });
  // The contract stores any dictionary as kwargs, so a proposal can hold values its calls refuse.
  it.each([
    [own("change_rules", { settings: null })],
    [own("change_rules", { settings: [] })],
    [own("change_rules", { settings: "all" })],
    [{ ...pay("currency", BOB, "1"), kwargs: { amount: "1000", to: BOB } }],
    [{ ...setSeats(dao, BOB, 1), kwargs: { account: BOB, seats: "two" } }],
    [{ ...setSeats(dao, BOB, 1), kwargs: { account: 5, seats: 2 } }],
    [{ ...setSeats(dao, BOB, 1), function: "lock" }]
  ])("shows what it cannot read as the plain call: %j", (action) => {
    expect(describe(dao, action)).toEqual({ kind: "call", parts: [`Call ${action.contract}.${action.function}`] });
  });
  it.each(["voting_seconds", "delay_seconds", "quorum_percent", "quorum_votes", "approval_percent", "proposal_votes"])(
    "shows an unusable %s as it is", (key) => {
      expect(ruleText(key, "soon")).toBe(`${key}: soon`);
    }
  );
  it("counts votes in words", () => {
    expect(parts(setSeats(dao, BOB, 1))).toEqual(["Give ", { account: BOB }, " 1 vote"]);
    expect(parts(setSeats(dao, BOB, 2))).toEqual(["Give ", { account: BOB }, " 2 votes"]);
  });
  it("shows nothing as null", () => {
    expect(ruleText("owner", null)).toBe("owner: null");
  });
});
