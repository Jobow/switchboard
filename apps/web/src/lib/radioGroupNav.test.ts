import { describe, expect, it } from "vitest";
import { nextRadioIndex } from "./radioGroupNav";

describe("nextRadioIndex", () => {
  it("moves with arrows and wraps", () => {
    expect(nextRadioIndex(0, "ArrowRight", 7)).toBe(1);
    expect(nextRadioIndex(0, "ArrowDown", 7)).toBe(1);
    expect(nextRadioIndex(0, "ArrowLeft", 7)).toBe(6);
    expect(nextRadioIndex(6, "ArrowUp", 7)).toBe(5);
    expect(nextRadioIndex(6, "ArrowRight", 7)).toBe(0);
  });

  it("jumps to the ends with Home and End", () => {
    expect(nextRadioIndex(3, "Home", 7)).toBe(0);
    expect(nextRadioIndex(3, "End", 7)).toBe(6);
  });

  it("ignores unrelated keys and empty groups", () => {
    expect(nextRadioIndex(1, "Enter", 7)).toBeNull();
    expect(nextRadioIndex(0, "ArrowRight", 0)).toBeNull();
  });
});
