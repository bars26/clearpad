// Read-only: prints one Config's full on-chain policy and Clearpad's readiness verdict.
// Usage: npx tsx scripts/dump-config.ts <configId>
import { loadConfig } from "../src/lib/launch.ts";
const id = BigInt(process.argv[2] ?? "21");
const v = await loadConfig(id);
const j = (x: unknown) => JSON.stringify(x, (_, val) => (typeof val === "bigint" ? val.toString() : val), 2);
console.log(j({ id, hash: v.snapshot.configHash, identity: v.snapshot.identity, enabled: v.snapshot.enabled, config: v.snapshot.config, segments: v.snapshot.segments }));
console.log(j({ verdict: v.readiness.verdict, numbers: v.readiness.numbers, checks: v.readiness.checks.map((c) => `${c.status} ${c.id}`) }));
