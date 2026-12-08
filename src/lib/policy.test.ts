import { describe, expect, it } from "vitest";
import { assertAmmoraV4Config } from "@ammora-protocol/sdk";
import { buildStandardPolicy, matchesStandard, STANDARD_TARGET } from "./policy";
import { assessGraduation } from "./readiness";
import { readinessInput } from "./launch";

const owner = "0x4F80B5c475fcEd34fc9A07FfCcF39E1Adc1406bf" as const;
const p = buildStandardPolicy(owner);

describe("Clearpad Standard", () => {
  it("sells 800M on the curve for at least 6.5 WETH and leaves exactly the pool deposit", () => {
    const target = 800_000_000n * 10n ** 9n;
    expect(target - p.numbers.curveSold < 10n ** 9n && p.numbers.curveSold <= target).toBe(true);
    expect(p.numbers.curveQuote >= STANDARD_TARGET).toBe(true);
    expect(p.numbers.poolQuote <= STANDARD_TARGET).toBe(true);
    expect(p.config.totalSupply).toBe(p.numbers.curveSold + p.numbers.poolBase);
    expect(p.config.migrationBaseThreshold).toBe(p.numbers.poolBase);
    expect(Number(p.config.totalSupply) / 1e18).toBeCloseTo(1, 6);
  });
  it("passes the SDK validator and every graduation check", () => {
    expect(() => assertAmmoraV4Config(p.config, p.segments)).not.toThrow();
    const r = assessGraduation(readinessInput({ config: p.config, segments: p.segments } as never));
    expect(r.verdict).toBe("ready");
    expect(r.numbers.baseShortfall).toBe(0n);
    expect(r.numbers.quoteShortfall).toBe(0n);
  });
  it("routes fees and leftovers to the owner and locks all graduated LP", () => {
    expect(p.config.partnerRecipient).toBe(owner);
    expect(p.config.leftoverReceiver).toBe(owner);
    const d = p.config.liquidityDistribution;
    expect(d.partnerUnlockedBps).toBe(0);
    expect(d.partnerPermanentLockedBps + d.creatorPermanentLockedBps).toBe(10_000);
  });
  it("recognizes itself and rejects another owner's copy", () => {
    expect(matchesStandard(p.config, p.segments, owner)).toBe(true);
    const other = buildStandardPolicy("0x000000000000000000000000000000000000dEaD");
    expect(matchesStandard(other.config, other.segments, owner)).toBe(false);
  });
});
