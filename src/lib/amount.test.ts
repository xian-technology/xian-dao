import { describe, expect, it } from "vitest";
import {
  headline,
  roundUp,
  add, amountProblem, compare, format, parseAmount, percent, percentOf, reachesPercent, readAmount, share
} from "./amount";

describe("amounts", () => {
  it("reads integers, big integers and decimals from the chain", () => {
    expect([5, 5n, { __fixed__: "5.25" }, null].map(readAmount)).toEqual(["5", "5", "5.25", "0"]);
  });
  it("accepts plain numbers above zero", () => {
    expect(parseAmount(" 007.50 ")).toBe("7.5");
    expect(parseAmount("0.0000001")).toBe("0.0000001");
    for (const text of ["", "0", "0.0", "-1", "1e5", "1,5", ".5", "1.", `0.${"1".repeat(31)}`]) {
      expect(parseAmount(text)).toBeNull();
    }
  });
  it("explains what is wrong", () => {
    expect(amountProblem("1,000")).toMatch(/point/);
    expect(amountProblem("abc")).toMatch(/above 0/);
    expect(amountProblem("5.01", "5")).toBe("Only 5 is available.");
    expect(amountProblem("5", "5")).toBeNull();
  });
  it("keeps every digit when adding and comparing", () => {
    expect(add("0.1", "0.2")).toBe("0.3");
    expect(add("123456789012345678901234567890", "0.000000000000000000000000000001"))
      .toBe("123456789012345678901234567890.000000000000000000000000000001");
    expect(add()).toBe("0");
    expect(add("100", "200")).toBe("300");
    expect([compare("10", "9"), compare("0.1", "0.10"), compare("0.09", "0.1")]).toEqual([1, 0, -1]);
  });
  it("computes shares", () => {
    expect([share("1", "4"), share("1", "0")]).toEqual([0.25, 0]);
    expect(percentOf("10", "105")).toBe("10.5");
    expect(reachesPercent("66", "100", "66")).toBe(true);
    expect(reachesPercent("65.999", "100", "66")).toBe(false);
  });
  it("formats without rounding up", () => {
    expect(["1234567.123456", "0", "0.00001", "1000", "1.50"].map(format))
      .toEqual(["1,234,567.1234", "0", "<0.0001", "1,000", "1.5"]);
    expect([0.4996, 0.5, 0.0312, 1, 0, 0.29].map(percent)).toEqual(["49%", "50%", "3.1%", "100%", "0%", "29%"]);
  });
});

it("a headline figure drops decimals that do not matter", () => {
  expect(headline("10117.932612")).toBe("10,117");
  expect(headline("999.987")).toBe("999.98");
  expect(headline("12.50")).toBe("12.5");
  expect(headline("0.00321")).toBe("0.0032");
  expect(headline("0")).toBe("0");
});

it("rounds seats up to whole votes", () => {
  expect(roundUp("2.5")).toBe("3");
  expect(roundUp("9.000000000000000000000000000001")).toBe("10");
  expect(roundUp("3")).toBe("3");
  expect(roundUp("3.0")).toBe("3");
});

it("takes amounts up to 40 digits before and 30 after the point", () => {
  expect(parseAmount("9".repeat(40))).toBe("9".repeat(40));
  expect(parseAmount("9".repeat(41))).toBeNull();
  expect(parseAmount(`1.${"1".repeat(30)}`)).toBe(`1.${"1".repeat(30)}`);
  expect(parseAmount(`1.${"1".repeat(31)}`)).toBeNull();
});

it("puts a smaller amount before a larger one", () => {
  expect(["10", "2", "2.5", "2"].sort(compare)).toEqual(["2", "2", "2.5", "10"]);
});
