import { fixed } from "@xian-tech/client";
import { expect, test } from "vitest";

import { build, emptyDraft, profileProblem, type Draft, type DraftKind } from "./draft";
import { dao } from "./testData";

const ada = "a".repeat(64);
const built = (kind: DraftKind, changes: object) => build(dao, { ...emptyDraft(kind, dao), ...changes } as Draft);
const own = (name: string, kwargs: object) => ({ action: { contract: "con_club", function: name, kwargs } });

test("a payment needs a whole address and an amount", () => {
  expect(built("pay", { to: "abc", amount: "5" })).toEqual({ problem: expect.stringContaining("full account address") });
  expect(built("pay", { to: ada, amount: "0" })).toEqual({ problem: "Enter an amount above 0." });
  expect(built("pay", { to: ada, amount: "2.50" })).toEqual({
    action: { contract: "currency", function: "transfer", kwargs: { amount: fixed("2.5"), to: ada } }
  });
});

test("only changed rules go into the proposal", () => {
  const fields = { ...dao.rules };
  expect(built("rules", {})).toEqual({ problem: "Nothing has changed yet." });
  expect(built("rules", { fields: { ...fields, approvalPercent: "40" } })).toEqual({ problem: "A number from 50 to 100." });
  expect(built("rules", { fields: { ...fields, delaySeconds: 60 } })).toEqual(own("change_rules", { settings: { delay_seconds: 60 } }));
});

test("a profile has a name and a safe link", () => {
  expect(built("profile", {})).toEqual({ problem: "Nothing has changed yet." });
  expect(built("profile", { name: " " })).toEqual({ problem: "Give the DAO a name." });
  expect(built("profile", { link: "http://x.org" })).toEqual({ problem: "The link has to start with https://." });
  expect(built("profile", { purpose: " Good " })).toEqual(own("change_profile", { name: "Club", purpose: "Good", link: "" }));
  expect(profileProblem("x".repeat(60), "", "")).toBeNull();
  expect(profileProblem("x".repeat(61), "", "")).toBe("This is too long.");
  expect(profileProblem("x", "x".repeat(501), "")).toBe("This is too long.");
  expect(profileProblem("x", "", `https://x.org/${"x".repeat(200)}`)).toBe("This is too long.");
});

test("an empty guardian removes it", () => {
  expect(built("guardian", {})).toEqual(own("change_guardian", { account: null }));
  expect(built("guardian", { account: ada })).toEqual(own("change_guardian", { account: ada }));
  expect(built("guardian", { account: "eli" })).toHaveProperty("problem");
});

test("seats are whole numbers", () => {
  expect(built("seats", { account: ada, seats: "1.5" })).toHaveProperty("problem");
  expect(built("seats", { account: "eli" })).toHaveProperty("problem");
  expect(built("seats", { account: ada, seats: "0" })).toEqual({
    action: { contract: "con_dao_power", function: "set_seats", kwargs: { account: ada, seats: 0 } }
  });
});

test("any other call is built from typed arguments", () => {
  const args = [
    { name: "count", type: "int", value: "3", skip: false },
    { name: "note", type: "str", value: "", skip: true }
  ];
  expect(built("call", { contract: "con_x" })).toEqual({ problem: "Choose a contract and one of its functions." });
  expect(built("call", { contract: "con_x", function: "run", arguments: args })).toEqual({
    action: { contract: "con_x", function: "run", kwargs: { count: 3 } }
  });
  expect(built("call", { contract: "con_x", function: "run", arguments: [{ ...args[0], value: "x" }] })).toEqual({
    problem: "count: A whole number, like 42."
  });
});
