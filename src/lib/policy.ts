/**
 * Clearpad Standard: the launchpad's own graduation policy.
 *
 * Follows Ammora's recommended 6.5 WETH profile (docs.ammora.org/ai/launchpad-graduation.md):
 * a nonzero migrationQuoteThreshold of exactly 6.5 WETH net quote reserve, with the
 * curve, supply and graduation pool reconciled together in raw integers.
 *
 * Shape (single curve segment, concentrated graduation pool):
 *   - 800M tokens are sold on the curve for 6.5 WETH; the end price is 16x the start.
 *   - The graduation pool gets the remaining ~200M tokens and the 6.5 WETH,
 *     opening at the curve's final price over the range [start price, 16x end price].
 *   - totalSupply = curve sale + pool deposit exactly, so nothing is left over and
 *     there is no team allocation.
 *   - Graduated LP is 100% permanently locked (50% launchpad, 50% creator).
 */
import type { Address } from "viem";
import { buildCreateAmmoraV4Config, type AmmoraV4Config, type AmmoraV4Segment } from "@ammora-protocol/sdk";
import { curveMaxBaseOut, deltaQuote, destinationAmounts, Q128 } from "./readiness";

export const WETH = "0x4200000000000000000000000000000000000006" as Address;
/**
 * The registered Clearpad Standard Config on GIWA Sepolia (ConfigCreated, block 43428289).
 * The Standard page re-reads it live and checks it still matches buildStandardPolicy.
 */
export const CLEARPAD_STANDARD: { configId: number; owner: Address; tx: string } | undefined = {
  configId: 179,
  owner: "0x4F80B5c475fcEd34fc9A07FfCcF39E1Adc1406bf",
  tx: "0x4158ba808838cbc963fbe0185bffa94549553804348ead030f87e5db404cd25d",
};

export const STANDARD_TARGET = 6_500_000_000_000_000_000n; // 6.5 WETH, 18 decimals
export const STANDARD_DECIMALS = 9;
const CURVE_SALE = 800_000_000n * 10n ** 9n; // 800M tokens on the curve

/** Fees chosen for Clearpad Standard. Bps of the trade. */
export const STANDARD_FEES = {
  curveFeeBps: 100, // 1% on curve trades
  creatorShareBps: 5000, // creator gets half of the non-protocol share, the launchpad the other half
  poolFeeBps: 100, // 1% in the graduated pool
} as const;

const isqrt = (n: bigint) => {
  if (n < 2n) return n;
  let x = n;
  let y = (x + 1n) / 2n;
  while (y < x) {
    x = y;
    y = (x + n / x) / 2n;
  }
  return x;
};

export type StandardPolicy = {
  config: AmmoraV4Config;
  segments: AmmoraV4Segment[];
  numbers: { curveSold: bigint; curveQuote: bigint; poolBase: bigint; poolQuote: bigint };
};

/** Builds the full Config for a launchpad owner. Pure integer math, deterministic. */
export const buildStandardPolicy = (owner: Address): StandardPolicy => {
  // Average price = target / sale. For a single segment with end = 16x start,
  // sqrt(pa * pb) = 4 * pa = target / sale  =>  pa = target / (4 * sale)  (raw quote per raw base).
  // sqrt price in Q64: sa = sqrt(pa) * 2^64 = sqrt(target * 2^128 / (4 * sale)).
  const sa = isqrt((STANDARD_TARGET << 128n) / (4n * CURVE_SALE));
  const sb = 4n * sa;
  // Curve liquidity: the whole curve absorbs at least the target (rounded up).
  const L = (STANDARD_TARGET * Q128 + (sb - sa) - 1n) / (sb - sa);
  const curveSegments: AmmoraV4Segment[] = [{ lowerSqrtPrice: sa, upperSqrtPrice: sb, liquidity: L }];
  const curveSold = curveMaxBaseOut(sa, curveSegments);
  const curveQuote = deltaQuote(sa, sb, L, true);

  // Graduation pool: range [sa, 4*sb]; its quote side must fit inside the target
  // (the reserve at migration is capped at the threshold, migration fee is zero).
  const minPrice = sa;
  const maxPrice = 4n * sb;
  let L2 = (STANDARD_TARGET * Q128) / (sb - sa);
  let dest = destinationAmounts({ migrationMode: 0, postMigrationSqrtMinPrice: minPrice, postMigrationSqrtMaxPrice: maxPrice }, sb, L2);
  while (dest.quote > STANDARD_TARGET) {
    L2 -= 1n;
    dest = destinationAmounts({ migrationMode: 0, postMigrationSqrtMinPrice: minPrice, postMigrationSqrtMaxPrice: maxPrice }, sb, L2);
  }

  const config: AmmoraV4Config = {
    quoteToken: WETH,
    partnerRecipient: owner,
    poolCreationFee: 0n,
    totalSupply: curveSold + dest.base,
    tokenDecimals: STANDARD_DECIMALS,
    startSqrtPrice: sa,
    cliffFeeBps: STANDARD_FEES.curveFeeBps,
    creatorShareOfNonProtocolBps: STANDARD_FEES.creatorShareBps,
    feeNumberOfPeriods: 0,
    feePeriodFrequency: 0,
    feeReductionFactorBps: 0,
    feeSchedulerMode: 0,
    rateLimiterEnabled: false,
    rateLimiterFeeIncrementBps: 0,
    rateLimiterDuration: 0,
    rateLimiterReferenceAmount: 0n,
    dynamicFeeEnabled: false,
    maxVolatilityAccumulator: 0,
    variableFeeControl: 0,
    dynamicFeeBinStepBps: 0,
    dynamicFeeFilterPeriod: 0,
    dynamicFeeDecayPeriod: 0,
    dynamicFeeReductionFactorBps: 0,
    dynamicFeeBinStepQ64: 0n,
    collectFeeMode: 0,
    enableFirstSwapWithMinFee: false,
    migrationQuoteThreshold: STANDARD_TARGET,
    migrationBaseThreshold: dest.base,
    leftoverReceiver: owner,
    migrationQuoteFeeBps: 0,
    creatorMigrationFeeShareBps: 0,
    postMigrationFeeBps: STANDARD_FEES.poolFeeBps,
    postMigrationCompoundingFeeBps: 0,
    postMigrationCollectFeeMode: 0,
    migrationMode: 0,
    postMigrationSqrtMinPrice: minPrice,
    postMigrationSqrtMaxPrice: maxPrice,
    postMigrationLiquidity: L2,
    liquidityDistribution: {
      partner: owner,
      partnerUnlockedBps: 0,
      partnerPermanentLockedBps: 5000,
      creatorPermanentLockedBps: 5000,
      partnerVesting: { allocationBps: 0, bpsPerPeriod: 0, numberOfPeriods: 0, periodFrequency: 0, cliffDuration: 0 },
      creatorVesting: { allocationBps: 0, bpsPerPeriod: 0, numberOfPeriods: 0, periodFrequency: 0, cliffDuration: 0 },
    },
    lockedBaseVesting: { cliffUnlockAmount: 0n, amountPerPeriod: 0n, numberOfPeriods: 0, frequency: 0n, cliffDuration: 0n },
    postMigrationFeeNumberOfPeriods: 0,
    postMigrationFeePeriodFrequency: 0,
    postMigrationFeeReductionFactorBps: 0,
    postMigrationFeeSchedulerMode: 0,
    activationDelay: 0,
    activationType: 0,
  };
  return { config, segments: curveSegments, numbers: { curveSold, curveQuote, poolBase: dest.base, poolQuote: dest.quote } };
};

/** True when a registered Config is exactly Clearpad Standard for the given owner (same ABI encoding). */
export const matchesStandard = (config: AmmoraV4Config, segments: readonly AmmoraV4Segment[], owner: Address) => {
  const want = buildStandardPolicy(owner);
  return buildCreateAmmoraV4Config(config, segments, owner).data === buildCreateAmmoraV4Config(want.config, want.segments, owner).data;
};
