import { describe, expect, it, test } from "vitest";
import { moment, onlyChangesGuardian, standing, statusAt, timeline, verdict } from "./proposal";
import { dao, proposal } from "./testData";
import { dateText } from "./time";
import type { Status } from "./types";

const at = (iso: string) => Date.parse(iso);

describe("standing", () => {
  it.each([
    // The same cases as `test_result` in tests/test_dao.py.
    [{ for: "300", against: "200", abstain: "0" }, true],
    [{ for: "200", against: "300", abstain: "0" }, false],
    [{ for: "300", against: "300", abstain: "0" }, false],
    [{ for: "0", against: "0", abstain: "300" }, false],
    [{ for: "0", against: "0", abstain: "0" }, false],
    [{ for: "100", against: "0", abstain: "0" }, false],
    [{ for: "100", against: "300", abstain: "0" }, false],
    [{ for: "100", against: "0", abstain: "200" }, true],
    [{ for: "100", against: "0", abstain: "20" }, true] // Exactly the quorum.
  ])("%o passes: %s", (votes, passing) => {
    expect(standing(proposal({ votes, quorum: "120" })).passing).toBe(passing);
  });
  it("needs the exact share when more than half is asked for", () => {
    const votes = { for: "200", against: "101", abstain: "0" };
    expect(standing(proposal({ votes, approvalPercent: "66" })).hasApproval).toBe(true);
    expect(standing(proposal({ votes, approvalPercent: "67" })).hasApproval).toBe(false);
  });
  it("uses the full quorum quoted for an odd number of token units", () => {
    const quorum = "100.000000000000000000000000000001";
    const votes = { for: "100", against: "0", abstain: "0" };
    expect(standing(proposal({ votes, quorum })).passing).toBe(false);
    expect(standing(proposal({ votes: { ...votes, for: quorum }, quorum })).passing).toBe(true);
  });
  it("compares fractional votes without rounding the required approval down", () => {
    const votes = { for: "0.3", against: "0.2", abstain: "0" };
    const approvalPercent = "60.000000000000000000000000000001";
    expect(standing(proposal({ votes, approvalPercent })).hasApproval).toBe(false);
    expect(standing(proposal({ votes, approvalPercent: "60" })).hasApproval).toBe(true);
  });
});

describe("statusAt", () => {
  const passed = proposal({ votes: { for: "300", against: "0", abstain: "0" } });
  it.each([
    ["2027-01-03T23:59:59Z", "active"],
    ["2027-01-04T00:00:00Z", "queued"],
    ["2027-01-05T00:00:00Z", "ready"],
    ["2027-01-19T00:00:00Z", "expired"]
  ])("at %s it is %s", (time, status) => {
    expect(statusAt(passed, at(time))).toBe(status);
  });
  it("is final after execution, and stays open while the end is unknown", () => {
    expect(statusAt({ ...passed, status: "executed" }, at("2030-01-01"))).toBe("executed");
    expect(statusAt({ ...passed, closesAt: null }, at("2030-01-01"))).toBe("active");
  });
  it.each(["active", "queued", "approved"] as const)("trusts the chain while the last vote's time is unknown: %s", (status) => {
    const voted = { ...passed, status, readyAt: null, expiresAt: null };
    expect(statusAt(voted, at("2030-01-01"))).toBe(status);
  });
  it("ends as a decision or without approval", () => {
    expect(statusAt({ ...passed, calls: 0 }, at("2027-01-04"))).toBe("approved");
    expect(statusAt(proposal(), at("2027-01-04"))).toBe("defeated");
  });
});

const votes = (yes: string, no: string, abstain = "0") => ({ votes: { for: yes, against: no, abstain }, voters: 2 });

test("the verdict says where a proposal stands", () => {
  const during = at("2027-01-02T00:00:00Z");
  const say = (changes: object, status: Status, now = during) => verdict(proposal(changes), status, now);
  expect(say({}, "active")).toBe("No votes yet. Voting ends in 2 days.");
  expect(say({ closesAt: null }, "active")).toBe("No votes yet. The clock starts with the next block.");
  expect(say(votes("200", "10"), "active")).toBe("Passing for now. Voting ends in 2 days.");
  expect(say(votes("50", "10"), "active")).toBe("Most votes are for it, but too few took part. Voting ends in 2 days.");
  expect(say(votes("10", "200"), "active")).toBe("Not passing for now. Voting ends in 2 days.");
  expect(say(votes("50", "10"), "defeated")).toBe("Not approved: too few votes took part.");
  expect(say(votes("10", "200"), "defeated")).toBe("Not approved: too few votes were for it.");
  expect(say({}, "defeated")).toBe("Not approved: nobody voted.");
  expect(say({ readyAt: null }, "active", at("2027-01-04T00:00:00Z"))).toBe("No votes yet. The clock starts with the next block.");
  expect(say({}, "queued", at("2027-01-04T12:00:00Z"))).toBe("Approved. It can run in 12 hours.");
  expect(say({ readyAt: null }, "queued")).toBe("Approved. The wait starts with the next block.");
  expect(say({ expiresAt: null }, "ready")).toBe("Approved and ready to run.");
  expect(say({}, "ready", at("2027-01-18T00:00:00Z"))).toBe("Approved and ready to run. This expires in 1 day.");
  expect(say({ result: { by: "x", at: null } }, "executed")).toBe("Approved and executed.");
});

test("the timeline shows only the steps a proposal goes through", () => {
  const during = at("2027-01-02T12:00:00Z");
  const labels = (changes: object, status: Status) => timeline(proposal(changes), status, during).map(({ label }) => label);
  expect(labels({}, "active")).toEqual(["Proposed", "Voting ends", "Can run from", "Expires"]);
  expect(labels({ calls: 0 }, "active")).toEqual(["Proposed", "Voting ends"]);
  expect(labels({}, "defeated")).toEqual(["Proposed", "Voting ended"]);
  expect(labels({ result: { by: "x", at: null } }, "executed")).toEqual(["Proposed", "Voting ended", "Executed"]);
  expect(labels({ result: { by: "x", at: null } }, "cancelled")).toEqual(["Proposed", "Cancelled"]);
  const progress = (changes: object, status: Status, now: string) => timeline(proposal(changes), status, at(now)).map((step) => step.progress);
  expect(progress({}, "active", "2027-01-02T12:00:00Z")).toEqual([0.5, 0, 0, 0]);
  expect(progress({}, "queued", "2027-01-04T00:00:00Z")).toEqual([1, 0.001, 0, 0]); // The minute voting ends.
  expect(progress({}, "expired", "2027-02-01T00:00:00Z")).toEqual([1, 1, 1, 1]);
  expect(progress({ closesAt: null, readyAt: null, expiresAt: null }, "active", "2027-01-02T00:00:00Z")).toEqual([1, 0, 0, 0]);
  expect(progress({ createdAt: null }, "active", "2027-01-02T00:00:00Z")).toEqual([1, 0, 0, 0]);
});

test("a proposal that only replaces the guardian is known", () => {
  const replace = { contract: dao.contract, function: "change_guardian", kwargs: { account: null } };
  expect(onlyChangesGuardian(dao, [replace])).toBe(true);
  expect(onlyChangesGuardian(dao, [replace, replace])).toBe(false);
  expect(onlyChangesGuardian(dao, [{ ...replace, contract: "con_other" }])).toBe(false);
  expect(onlyChangesGuardian(dao, [{ ...replace, function: "change_rules" }])).toBe(false);
});

describe("verdict", () => {
  const now = Date.parse("2027-01-02T00:00:00Z");
  const votes = (yes: string, no: string, voters = 2) => proposal({ votes: { for: yes, against: no, abstain: "0" }, voters });
  it.each([
    [votes("0", "0", 0), "active", "No votes yet. Voting ends in 2 days."],
    [votes("200", "0"), "active", "Passing for now. Voting ends in 2 days."],
    [votes("100", "0"), "active", "Most votes are for it, but too few took part. Voting ends in 2 days."],
    [votes("100", "200"), "active", "Not passing for now. Voting ends in 2 days."],
    [proposal({ closesAt: null }), "active", "No votes yet. The clock starts with the next block."],
    [votes("0", "0", 0), "defeated", "Not approved: nobody voted."],
    [votes("100", "0"), "defeated", "Not approved: too few votes took part."],
    [votes("100", "200"), "defeated", "Not approved: too few votes were for it."],
    [votes("200", "0"), "approved", "Approved. The decision is on record."],
    [votes("200", "0"), "queued", "Approved. It can run in 3 days."],
    [votes("200", "0"), "ready", "Approved and ready to run. This expires in 17 days."],
    [votes("200", "0"), "expired", "Approved, but nobody executed it in time."],
    [votes("200", "0"), "executed", "Approved and executed."],
    [votes("200", "0"), "cancelled", "Cancelled before it could run."]
  ] as const)("%# says where a proposal stands: %s", (example, status, sentence) => {
    expect(verdict(example, status, now)).toBe(sentence);
  });
});

describe("moment", () => {
  const now = Date.parse("2027-01-02T00:00:00Z");
  const executed = proposal({ result: { by: "a".repeat(64), at: new Date("2027-01-06T12:00:00Z") } });
  it.each([
    [proposal(), "active", "Ends in 2 days"],
    [proposal({ closesAt: null }), "active", "The clock starts with the next block"],
    [proposal({ closesAt: new Date(now) }), "active", "The clock starts with the next block"],
    [proposal(), "queued", "Can run in 3 days"],
    [proposal({ readyAt: null }), "queued", "The wait starts with the next block"],
    [proposal(), "ready", "Expires in 17 days"],
    [proposal({ expiresAt: null }), "ready", "Can run now"],
    [proposal(), "defeated", dateText(proposal().closesAt!)],
    [executed, "executed", dateText(executed.result!.at!)],
    [proposal({ closesAt: null }), "cancelled", ""]
  ] as const)("%# names the date that matters: %s", (example, status, words) => {
    expect(moment(example, status, now)).toBe(words);
  });
});
