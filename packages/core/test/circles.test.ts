import { describe, expect, it } from "vitest";
import { groupCircles } from "../src/circles";

describe("groupCircles", () => {
  it("joins creators linked by a chain of interactions and counts pairs once", () => {
    const g = groupCircles([
      { from: "a", to: "b" },
      { from: "b", to: "a" },
      { from: "c", to: "b" },
      { from: "x", to: "y" },
    ]);
    const abc = g.find((c) => c.members.includes("a"))!;
    expect(abc.members).toEqual(["a", "b", "c"]);
    expect(abc.links).toBe(2);
    expect(abc.interactions).toBe(3);
    expect(g.find((c) => c.members.includes("x"))!.members).toEqual(["x", "y"]);
    expect(g).toHaveLength(2);
  });
  it("ignores self links and returns nothing without links", () => {
    expect(groupCircles([{ from: "a", to: "a" }])).toEqual([]);
    expect(groupCircles([])).toEqual([]);
  });
});
