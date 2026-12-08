// Claims every fee an address has, on a LOCAL anvil fork (impersonated, nothing real is sent),
// using the app's own claimVault / claimPosition, and checks the balances moved by the quoted amounts.
//   anvil --fork-url https://sepolia-rpc.giwa.io --port 8547 --auto-impersonate
//   CLEARPAD_RPC=http://127.0.0.1:8547 npx tsx scripts/fork-claim.ts [address]
import { readFileSync } from "node:fs";
import { createWalletClient, erc20Abi, formatUnits, http, type Address } from "viem";
import { giwaSepolia, publicClient, RPC_URL } from "../src/lib/rpc.ts";
import { claimPosition, claimVault, loadEarnings } from "../src/lib/earnings.ts";
import { WETH } from "../src/lib/wallet.ts";

if (!/127\.0\.0\.1|localhost/.test(RPC_URL)) throw new Error("Refusing to run: CLEARPAD_RPC must point at a local fork.");
const owner = (process.argv[2] ?? "0x4F80B5c475fcEd34fc9A07FfCcF39E1Adc1406bf") as Address;
const index = JSON.parse(readFileSync(new URL("../public/index.json", import.meta.url), "utf8"));
const w = { address: owner, client: createWalletClient({ account: owner, chain: giwaSepolia, transport: http(RPC_URL, { timeout: 300_000 }) }) };
const bal = (token: Address) => publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] });

const before = await loadEarnings(owner, index);
let ok = true;
if (before.balances.length) {
  const pre = await Promise.all(before.balances.map((b) => bal(b.token)));
  for (const b of before.balances) console.log(`FeeVault ${b.symbol} claim tx`, await claimVault(w, b.token));
  for (const [i, b] of before.balances.entries()) {
    const got = (await bal(b.token)) - pre[i]!;
    console.log(`  ${b.symbol}: expected ${formatUnits(b.amount, b.decimals)}, received ${formatUnits(got, b.decimals)}`);
    ok &&= got === b.amount;
  }
}
for (const p of before.positions) {
  const [b0, q0] = await Promise.all([bal(p.base), bal(WETH)]);
  console.log(`LP #${p.tokenId} claim tx`, await claimPosition(w, p.tokenId));
  const [b1, q1] = await Promise.all([bal(p.base), bal(WETH)]);
  console.log(`  ${p.baseSymbol} ${formatUnits(b1 - b0, p.baseDecimals)} (expected ${formatUnits(p.baseAmount, p.baseDecimals)}), WETH ${formatUnits(q1 - q0, 18)} (expected ${formatUnits(p.quoteAmount, 18)})`);
  ok &&= b1 - b0 === p.baseAmount && q1 - q0 === p.quoteAmount;
}
const after = await loadEarnings(owner, index);
console.log("left after claiming:", after.balances.length, "vault balances,", after.positions.length, "positions with fees");
console.log(ok && after.balances.length === 0 && after.positions.length === 0 ? "CLAIM TEST PASSED" : "CLAIM TEST FAILED");
