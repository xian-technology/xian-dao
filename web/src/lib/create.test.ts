import { fixed } from "@xian-tech/client";
import { expect, test } from "vitest";

import { creation, creationProblems, type CreateFields } from "./create";
import { suggestVotes } from "./rules";

const ada = "a".repeat(64);
const ben = "b".repeat(64);
const fields: CreateFields & { contract: string } = {
  profile: { kind: "profile", name: " Club ", purpose: "", link: "" },
  contract: "con_club",
  voting: "token",
  token: "con_token",
  seats: [{ account: ada, votes: "1" }],
  rules: {
    votingSeconds: 86400, delaySeconds: 3600, quorumPercent: "10", quorumVotes: "50",
    approvalPercent: "50", proposalVotes: "0", earlyClose: false
  },
  guardian: ""
};
const known = { taken: false, tokenFound: true };
const problems = (changes: Partial<typeof fields>, facts = {}) => creationProblems({ ...fields, ...changes }, { ...known, ...facts });

test("a complete form has no problems", () => {
  expect(problems({})).toEqual([]);
  expect(problems({ voting: "seats" }, { tokenFound: false })).toEqual([]);
  expect(problems({ voting: "seats", rules: { ...fields.rules, quorumPercent: "0" } })).toEqual(["Correct the rules."]);
  expect(problems({ rules: { ...fields.rules, quorumPercent: "0" } })).toEqual([]);
});

test("each gap is named", () => {
  expect(problems({ profile: { ...fields.profile, name: "" } })).toEqual(["Give the DAO a name."]);
  expect(problems({}, { taken: true })).toEqual(["Choose a contract name that is free."]);
  expect(problems({ contract: "Club" })).toEqual(["Correct the contract name."]);
  expect(problems({ rules: { ...fields.rules, approvalPercent: "20" } })).toEqual(["Correct the rules."]);
  expect(problems({ guardian: "eli" })).toEqual(["Enter the full address of the guardian."]);
  // The amounts depend on the token, so nothing is said about them before there is one.
  expect(problems({ rules: { ...fields.rules, quorumVotes: "" } }, { tokenFound: false })).toEqual(["Choose the token that votes."]);
});

test("members are complete, unique and have votes", () => {
  const seats = (...list: [string, string][]) => problems({ voting: "seats", seats: list.map(([account, votes]) => ({ account, votes })) });
  expect(seats([ada, "1"], ["", "1"])).toEqual(["Enter the full address of every member."]);
  expect(seats([ada, "1"], [ada, "2"])).toEqual(["List each member only once."]);
  expect(seats([ada, "0"])).toEqual(["Give every member at least one vote."]);
  const many = (count: number) => Array.from({ length: count }, (_, n): [string, string] => [n.toString(16).padStart(64, "0"), "1"]);
  expect(seats(...many(50))).toEqual([]);
  expect(seats(...many(51))).toEqual(["At most 50 members to start with."]);
});

test("a token DAO is created with its token", () => {
  expect(creation("con_factory", fields)).toEqual({
    contract: "con_factory",
    function: "create_dao",
    kwargs: {
      contract: "con_club", name: "Club", purpose: "", link: "", token: "con_token",
      settings: {
        voting_seconds: 86400, delay_seconds: 3600, quorum_percent: fixed("10"), quorum_votes: fixed("50"),
        approval_percent: fixed("50"), proposal_votes: fixed("0"), early_close: false
      }
    }
  });
});

test("a DAO of members is created with seats, without token amounts", () => {
  const { kwargs } = creation("con_factory", {
    ...fields, voting: "seats", guardian: ben, seats: [{ account: ada, votes: "2" }, { account: ben, votes: "1" }]
  });
  expect(kwargs).toMatchObject({ seats: { [ada]: 2, [ben]: 1 }, guardian: ben, settings: { quorum_votes: fixed("0") } });
  expect(kwargs).not.toHaveProperty("token");
});

test("token minimums follow the supply", () => {
  expect(suggestVotes("250000")).toEqual({ quorumVotes: "2500", proposalVotes: "250" });
  expect(suggestVotes("10")).toEqual({ quorumVotes: "1", proposalVotes: "1" });
  expect(suggestVotes(null)).toEqual({ quorumVotes: "", proposalVotes: "0" });
});
