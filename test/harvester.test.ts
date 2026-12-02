import { describe, expect, it } from "vitest";

import { isWorking } from "../src/role/energy";

describe("isWorking", () => {
  it("does not start working with partial energy", () => {
    expect(isWorking(false, 0, 50)).toBe(false);
    expect(isWorking(false, 2, 48)).toBe(false);
  });

  it("starts working when the store is full", () => {
    expect(isWorking(false, 50, 0)).toBe(true);
  });

  it("keeps working while any energy remains", () => {
    expect(isWorking(true, 2, 48)).toBe(true);
  });

  it("stops working at exactly zero", () => {
    expect(isWorking(true, 0, 50)).toBe(false);
  });
});
