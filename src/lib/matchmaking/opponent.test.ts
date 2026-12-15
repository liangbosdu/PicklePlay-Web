import { describe, expect, it } from "vitest";
import {
  pairCounts,
  planOpponentBalanced,
  whistGameCount,
  whistPossible,
  whistRoundCount,
  whistRounds,
} from "./opponent";
import { planOpponentRounds } from "./plan";
import type { PlannedRound } from "./schedule";

/** Seeded generator so failures reproduce. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WHIST = [4, 5, 8, 9, 12, 13, 16, 17, 20, 21, 24];

function gamesEach(schedule: PlannedRound[], n: number): number[] {
  const games = new Array(n).fill(0);
  for (const round of schedule) for (const g of round) for (const p of g) games[p]++;
  return games;
}

function expectValidRounds(schedule: PlannedRound[], n: number, courts: number) {
  for (const round of schedule) {
    expect(round.length).toBeLessThanOrEqual(courts);
    const seen = round.flat();
    expect(new Set(seen).size).toBe(seen.length); // nobody twice in a round
    for (const p of seen) expect(p >= 0 && p < n).toBe(true);
  }
}

describe("whist designs", () => {
  it("exist exactly for n ≡ 0 or 1 mod 4", () => {
    for (let n = 4; n <= 24; n++) expect(whistPossible(n)).toBe(WHIST.includes(n));
  });

  it.each(WHIST)("%i players: partner every pair once, oppose every pair twice", (n) => {
    const rounds = whistRounds(n)!;
    expect(rounds).not.toBeNull();
    expect(rounds.length).toBe(n % 4 === 0 ? n - 1 : n);
    expect(rounds.flat().length).toBe(whistGameCount(n));
    expectValidRounds(rounds, n, Math.floor(n / 4));
    const { partner, opponent } = pairCounts(rounds, n);
    expect(partner.every((c) => c === 1)).toBe(true);
    expect(opponent.every((c) => c === 2)).toBe(true);
  });
});

describe("planOpponentBalanced, exact", () => {
  // Every player count and court count where the full design fits the cap.
  const cases: Array<[number, number]> = [];
  for (const n of WHIST) {
    for (let c = 1; c <= 4; c++) {
      const r = whistRoundCount(n, c);
      if (r !== null && r <= 20) cases.push([n, c]);
    }
  }

  it.each(cases)("%i players on %i courts", (n, c) => {
    for (let seed = 1; seed <= 5; seed++) {
      const rounds = whistRoundCount(n, c)!;
      const plan = planOpponentBalanced(n, c, rounds, { random: mulberry32(seed) })!;
      expect(plan.exact).toBe(true);
      expect(plan.rounds.length).toBe(rounds);
      expectValidRounds(plan.rounds, n, c);
      // Every round but possibly the last uses every court it can.
      const full = Math.min(c, Math.floor(n / 4));
      for (const round of plan.rounds.slice(0, -1)) expect(round.length).toBe(full);
      const { partner, opponent } = pairCounts(plan.rounds, n);
      expect(partner.every((x) => x === 1)).toBe(true);
      expect(opponent.every((x) => x === 2)).toBe(true);
      expect(gamesEach(plan.rounds, n).every((g) => g === n - 1)).toBe(true);
    }
  });

  it("relabels players, so two draws differ", () => {
    const a = planOpponentBalanced(8, 2, 7, { random: mulberry32(1) })!;
    const b = planOpponentBalanced(8, 2, 7, { random: mulberry32(2) })!;
    expect(a.rounds).not.toEqual(b.rounds);
  });
});

describe("planOpponentBalanced, balanced fallback", () => {
  const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);

  it.each([
    [6, 1, 9],
    [7, 1, 14],
    [10, 2, 10],
    [11, 2, 11],
    [14, 3, 14],
  ])("%i players on %i courts over %i rounds", (n, c, r) => {
    const plan = planOpponentBalanced(n, c, r, { random: mulberry32(7) })!;
    expect(plan.exact).toBe(false);
    expect(plan.rounds.length).toBe(r);
    expectValidRounds(plan.rounds, n, c);
    for (const round of plan.rounds) expect(round.length).toBe(Math.min(c, Math.floor(n / 4)));

    // Games split evenly (these lengths divide evenly).
    expect(spread(gamesEach(plan.rounds, n))).toBe(0);

    const { partner, opponent } = pairCounts(plan.rounds, n);
    // Partnerships as even as the count allows: never two apart.
    expect(spread(partner)).toBeLessThanOrEqual(1);
    // Opponents within two of each other; the exact design would be zero.
    expect(spread(opponent)).toBeLessThanOrEqual(2);
  });

  it("11 players on 2 courts: nobody partners twice, everyone faces everyone", () => {
    const plan = planOpponentBalanced(11, 2, 11, { random: mulberry32(3) })!;
    const { partner, opponent } = pairCounts(plan.rounds, 11);
    expect(Math.max(...partner)).toBe(1);
    expect(Math.min(...opponent)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...opponent)).toBeLessThanOrEqual(2);
  });

  it("a shorter night than the full design still balances", () => {
    const plan = planOpponentBalanced(8, 2, 4, { random: mulberry32(4) })!;
    expect(plan.exact).toBe(false);
    const { partner, opponent } = pairCounts(plan.rounds, 8);
    expect(Math.max(...partner)).toBe(1);
    expect(Math.max(...opponent)).toBeLessThanOrEqual(2);
  });

  it("refuses impossible shapes", () => {
    expect(planOpponentBalanced(3, 1, 3)).toBeNull();
    expect(planOpponentBalanced(8, 0, 3)).toBeNull();
    expect(planOpponentBalanced(8, 2, 0)).toBeNull();
  });
});

describe("planOpponentRounds", () => {
  it("suggests the full design where it fits", () => {
    expect(planOpponentRounds(8, 2)).toMatchObject({ rounds: 7, gamesEach: 7, exact: true });
    expect(planOpponentRounds(9, 2)).toMatchObject({ rounds: 9, gamesEach: 8, exact: true });
    expect(planOpponentRounds(12, 2)).toMatchObject({ rounds: 17, gamesEach: 11, exact: true });
    expect(planOpponentRounds(16, 3)).toMatchObject({ rounds: 20, gamesEach: 15, exact: true });
  });

  it("falls back to the regular round robin's length", () => {
    expect(planOpponentRounds(10, 2)?.exact).toBe(false);
    // 17 players on 3 courts would need 23 rounds, past the cap.
    expect(planOpponentRounds(17, 3)?.exact).toBe(false);
  });
});
