import { describe, expect, it } from "vitest"
import { dureeLisible } from "./objectifs"

describe("dureeLisible", () => {
  it("arrondit à la minute avant de découper en heures", () => {
    // 7 objectifs se partagent 12 h : 7 × 6171 s = 43 197 s.
    expect(dureeLisible(43197)).toBe("12 h")
    expect(dureeLisible(3599)).toBe("1 h")
  })
  it("garde les minutes", () => {
    expect(dureeLisible(5400)).toBe("1 h 30")
    expect(dureeLisible(300)).toBe("5 min")
  })
})
