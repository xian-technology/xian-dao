import { describe, expect, it } from "vitest";
import { contractName, parseAddress, safeLink } from "./address";
import { explainRules, PRESETS, ruleProblems, ruleWarnings, toRules } from "./rules";
import { DAY, duration, fromNow, HOUR } from "./time";
import { dao } from "./testData";

describe("time", () => {
  it("names the two largest units", () => {
    expect([0, 30, 300, 5400, DAY, 1.5 * DAY, 3 * DAY + 59].map(duration)).toEqual([
      "no time", "30 seconds", "5 minutes", "1 hour 30 minutes", "1 day", "1 day 12 hours", "3 days"
    ]);
    expect(fromNow(new Date(2 * HOUR * 1000), 0)).toBe("in 2 hours");
    expect(fromNow(new Date(0), 60_000)).toBe("1 minute ago");
  });
});

describe("addresses", () => {
  it("takes accounts and contracts only", () => {
    expect(parseAddress(` ${"A".repeat(64)} `)).toBe("a".repeat(64));
    expect(parseAddress("con_dao")).toBe("con_dao");
    expect(["", "bob", "a".repeat(63), "con_", "con_A"].map(parseAddress)).toEqual([null, null, null, null, null]);
  });
  it("makes contract names from titles", () => {
    expect(contractName("  Café Río — 2027! ")).toBe("con_cafe_rio_2027");
    expect(contractName("日本")).toBe("");
    expect(contractName("x".repeat(80))).toHaveLength(64);
  });
  it("shows only https links", () => {
    expect(safeLink("https://xian.technology")).toBe("https://xian.technology/");
    expect(["javascript:alert(1)", "http://x.y", "x"].map(safeLink)).toEqual([null, null, null]);
  });
});

describe("rules", () => {
  const fields = {
    votingSeconds: 5 * DAY, delaySeconds: DAY, quorumPercent: "10", quorumVotes: "500",
    approvalPercent: "50", proposalVotes: "0", earlyClose: false
  };
  it("accepts every preset", () => {
    for (const { rules } of PRESETS) {
      expect(ruleProblems({ ...fields, ...rules }, false)).toEqual({});
      expect(ruleProblems({ ...fields, ...rules, quorumVotes: "" }, true)).toEqual({});
    }
  });
  it("finds what the contract would refuse", () => {
    const bad = {
      votingSeconds: 299, delaySeconds: 31 * DAY, quorumPercent: "101", quorumVotes: "0",
      approvalPercent: "49", proposalVotes: "-1", earlyClose: false
    };
    expect(Object.keys(ruleProblems(bad, false)).sort()).toEqual([
      "approvalPercent", "delaySeconds", "proposalVotes", "quorumPercent", "quorumVotes", "votingSeconds"
    ]);
    expect(ruleProblems({ ...fields, quorumPercent: "0" }, true)).toHaveProperty("quorumPercent");
  });
  it("drops token rules for seats", () => {
    expect(toRules({ ...fields, proposalVotes: "5" }, true)).toMatchObject({ quorumVotes: "0", proposalVotes: "0" });
    expect(toRules({ ...fields, proposalVotes: "5" }, false)).toMatchObject({ quorumVotes: "500", proposalVotes: "5" });
  });
  it("says them in words", () => {
    expect(explainRules(dao.rules, "RIVER")).toEqual([
      "Making a proposal takes 10 RIVER.",
      "Voting lasts 3 days.",
      "A proposal passes when more than half of the votes for and against are for it, and votes for and abstentions reach 20% of all votes, never fewer than 100 RIVER.",
      "Approved proposals wait 1 day before they can run, so everybody can react."
    ]);
  });
  it("warns about risky ones", () => {
    const hasty = { ...dao.rules, votingSeconds: HOUR, delaySeconds: 0, quorumVotes: "600" };
    expect(ruleWarnings(hasty, "1000")).toHaveLength(3);
    expect(ruleWarnings(dao.rules, "1000")).toEqual([]);
    expect(ruleWarnings(dao.rules, null)).toEqual([]);
  });
});

describe("limits of the rules, as the contract has them", () => {
  const fields = {
    votingSeconds: 259200, delaySeconds: 86400, quorumPercent: "20", quorumVotes: "100",
    approvalPercent: "50", proposalVotes: "10", earlyClose: false
  };
  const MONTH = 30 * 86400;
  it.each([
    ["votingSeconds", [300, MONTH], [299, MONTH + 1]],
    ["delaySeconds", [0, MONTH], [-1, MONTH + 1]],
    ["quorumPercent", ["0", "100", "12.5"], ["100.1", "-1", ""]],
    ["approvalPercent", ["50", "100"], ["49.9", "100.1", "x"]],
    ["quorumVotes", ["1", "0.5"], ["0", ""]],
    ["proposalVotes", ["0", "1"], ["", "-1"]]
  ])("%s", (field, good, bad) => {
    const problems = (value: unknown, seats = false) => Object.keys(ruleProblems({ ...fields, [field]: value }, seats));
    for (const value of good) expect(problems(value)).toEqual([]);
    for (const value of bad) expect(problems(value)).toEqual([field]);
  });
  it("needs a quorum from everyone with a seat", () => {
    expect(ruleProblems({ ...fields, quorumPercent: "1" }, true)).toEqual({});
    expect(ruleProblems({ ...fields, quorumPercent: "0.9" }, true)).toHaveProperty("quorumPercent");
  });
  it("warns only beyond an hour, a day and half of the supply", () => {
    const rules = toRules({ ...fields, votingSeconds: 86400, delaySeconds: 3600, quorumVotes: "500" }, false);
    expect(ruleWarnings(rules, "1000")).toEqual([]);
    expect(ruleWarnings({ ...rules, quorumVotes: "500.1" }, "1000")).toHaveLength(1);
  });
});
