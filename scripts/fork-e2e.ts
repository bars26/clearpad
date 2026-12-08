// End-to-end check of Clearpad Standard on a LOCAL anvil fork of GIWA Sepolia.
// Nothing touches the real chain: the owner account is impersonated on the fork.
// Runs the app's own code paths: registerStandardConfig → createLaunch → curve buys
// until ReadyToMigrate → graduate (migrate) → sell in the graduated pool.
//
//   anvil --fork-url https://sepolia-rpc.giwa.io --port 8547 --auto-impersonate
//   CLEARPAD_RPC=http://127.0.0.1:8547 npx tsx scripts/fork-e2e.ts [owner]
import { createWalletClient, erc20Abi, formatEther, formatUnits, http, parseEther, type Address } from "viem";
import { giwaSepolia, publicClient, RPC_URL } from "../src/lib/rpc.ts";
import { curveClient, loadConfig } from "../src/lib/launch.ts";
import { registerStandardConfig } from "../src/lib/operator.ts";
import { createLaunch, quoteTrade, trade, graduate, WETH, type Wallet } from "../src/lib/wallet.ts";
import { execute, quote, resolveRoute } from "../src/lib/trade.ts";
import { matchesStandard, STANDARD_TARGET } from "../src/lib/policy.ts";

if (!/127\.0\.0\.1|localhost/.test(RPC_URL)) throw new Error("Refusing to run: CLEARPAD_RPC must point at a local fork.");
const owner = (process.argv[2] ?? "0x4F80B5c475fcEd34fc9A07FfCcF39E1Adc1406bf") as Address;
const buyer = "0x00000000000000000000000000000000c1ea7b01" as Address;
const rpc = (method: string, params: unknown[]) => publicClient.request({ method, params } as never);
const wallet = (address: Address): Wallet => ({ address, client: createWalletClient({ account: address, chain: giwaSepolia, transport: http(RPC_URL, { timeout: 300_000 }) }) });
const log = (s: string) => console.log("  ·", s);

await rpc("anvil_setBalance", [owner, "0x56BC75E2D63100000"]); // 100 ETH
await rpc("anvil_setBalance", [buyer, "0x56BC75E2D63100000"]);
const ow = wallet(owner);
const bw = wallet(buyer);

console.log("1) register Clearpad Standard");
const reg = await registerStandardConfig(ow, log);
console.log(`   Config #${reg.configId} ${reg.configHash}`);
const view = await loadConfig(reg.configId);
console.log("   readiness:", view.readiness.verdict, "| owner/feeClaimer:", view.snapshot.identity.owner, view.snapshot.identity.feeClaimer);
console.log("   matchesStandard:", matchesStandard(view.snapshot.config, view.snapshot.segments, owner));

console.log("2) create a launch");
const launch = await createLaunch(bw, { configId: reg.configId, name: "Fork Test", symbol: "FORK", metadataURI: "data:application/json,{}" }, log);
console.log("   token", launch.token, "curve", launch.curve);

console.log("3) buy on the curve until ReadyToMigrate");
const cc = curveClient(launch.curve);
for (let i = 0; i < 20; i++) {
  const st = await cc.getState();
  if (st.status === 2) break;
  const left = STANDARD_TARGET - st.quoteReserve;
  const amount = left > parseEther("2") ? parseEther("2") : left + parseEther("0.05");
  const q = await quoteTrade(launch.curve, amount, false);
  await trade(bw, launch.curve, amount, false, 100, () => {});
  const after = await cc.getState();
  console.log(`   buy ${formatEther(amount)} WETH → ${formatUnits(q.amountOut, 9)} tokens (fill ${q.fill.kind}); reserve ${formatEther(after.quoteReserve)} WETH, status ${after.status}`);
}
const ready = await cc.getState();
if (ready.status !== 2) throw new Error(`curve did not reach ReadyToMigrate (status ${ready.status})`);

console.log("4) graduate");
const g = await graduate(bw, launch.curve, log);
const done = await cc.getState();
console.log("   migrate tx", g, "status", done.status, "pool", done.canonicalPool);
if (done.status !== 3) throw new Error("not migrated");
const poolWeth = await publicClient.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [done.canonicalPool] });
const poolBase = await publicClient.readContract({ address: launch.token, abi: erc20Abi, functionName: "balanceOf", args: [done.canonicalPool] });
console.log(`   pool holds ${formatEther(poolWeth)} WETH and ${formatUnits(poolBase, 9)} tokens`);

console.log("5) sell in the graduated pool");
const route = await resolveRoute(launch.curve);
const held = await publicClient.readContract({ address: launch.token, abi: erc20Abi, functionName: "balanceOf", args: [buyer] });
const sellAmount = held / 10n;
const pq = await quote(route, true, sellAmount);
const wethBefore = await publicClient.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [buyer] });
await execute(bw, route, true, sellAmount, 100, () => {});
const wethAfter = await publicClient.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [buyer] });
console.log(`   sold ${formatUnits(sellAmount, 9)} tokens: quoted ${formatEther(pq.amountOut)} WETH, received ${formatEther(wethAfter - wethBefore)} WETH`);

console.log("6) fees owed to the launchpad owner");
const ownerWeth = await publicClient.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [owner] });
console.log("   owner WETH balance on fork:", formatEther(ownerWeth), "(fees accrue in the curve/FeeVault until claimed)");
console.log("ALL STEPS PASSED");
