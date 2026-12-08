// Read-only: builds Clearpad Standard for an owner, runs Clearpad's readiness check
// and the SDK's own validation, then simulates createConfig against the live registry.
// Usage: npx tsx scripts/policy-preview.ts <owner>
import type { Address } from "viem";
import { assertAmmoraV4Config, planCreateAmmoraV4Config } from "@ammora-protocol/sdk";
import { buildStandardPolicy } from "../src/lib/policy.ts";
import { assessGraduation } from "../src/lib/readiness.ts";
import { readinessInput, REGISTRY } from "../src/lib/launch.ts";
import { publicClient } from "../src/lib/rpc.ts";

const owner = (process.argv[2] ?? "0x4F80B5c475fcEd34fc9A07FfCcF39E1Adc1406bf") as Address;
const p = buildStandardPolicy(owner);
const fmt = (raw: bigint, d: number) => (Number(raw) / 10 ** d).toLocaleString("en-US", { maximumFractionDigits: 6 });
console.log("curve sells", fmt(p.numbers.curveSold, 9), "tokens; whole curve absorbs", fmt(p.numbers.curveQuote, 18), "WETH");
console.log("pool gets", fmt(p.numbers.poolBase, 9), "tokens +", fmt(p.numbers.poolQuote, 18), "WETH; total supply", fmt(p.config.totalSupply, 9));
assertAmmoraV4Config(p.config, p.segments);
console.log("SDK assertAmmoraV4Config: OK");
const r = assessGraduation(readinessInput({ config: p.config, segments: p.segments } as never));
console.log("Clearpad readiness:", r.verdict, r.checks.map((c) => `${c.status}:${c.id}`).join(" "));
const plan = await planCreateAmmoraV4Config(publicClient, REGISTRY, p.config, p.segments, owner, owner);
console.log("createConfig simulation OK → would be Config #" + plan.simulatedConfigId, "hash", plan.simulatedConfigHash);
