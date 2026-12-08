// Read-only: what an address can claim (FeeVault balances + graduated LP position fees).
// Usage: npx tsx scripts/check-earnings.ts <address>
import { readFileSync } from "node:fs";
import { formatUnits, type Address } from "viem";
import { loadEarnings } from "../src/lib/earnings.ts";
const owner = (process.argv[2] ?? "0x4F80B5c475fcEd34fc9A07FfCcF39E1Adc1406bf") as Address;
const index = JSON.parse(readFileSync(new URL("../public/index.json", import.meta.url), "utf8"));
const t = Date.now();
const e = await loadEarnings(owner, index);
console.log("vault", e.vault, `(${Date.now() - t} ms)`);
for (const b of e.balances) console.log("  vault", b.symbol, formatUnits(b.amount, b.decimals));
for (const p of e.positions) console.log("  position", p.tokenId, p.baseSymbol, formatUnits(p.baseAmount, p.baseDecimals), "+ WETH", formatUnits(p.quoteAmount, 18));
