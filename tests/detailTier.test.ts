import { describe, expect, it } from "vitest";

import { sceneDetailTier } from "../components/city/detailTier";

describe("sceneDetailTier", () => {
  it.each([
    [0, "full"],
    [400, "full"],
    [401, "reduced"],
    [900, "reduced"],
    [901, "minimal"],
    [2000, "minimal"],
    [-1, "full"],
    [Number.NaN, "full"],
    [Number.POSITIVE_INFINITY, "full"],
  ])("normalizes %s buildings to %s", (count, expected) => {
    expect(sceneDetailTier(count)).toBe(expected);
  });
});
