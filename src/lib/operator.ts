import type { Address, Hash } from "viem";
import { parseAmmoraV4ConfigCreatedReceipt, planCreateAmmoraV4Config, assertAmmoraV4Config } from "@ammora-protocol/sdk";
import { publicClient } from "./rpc";
import { REGISTRY, readinessInput } from "./launch";
import { assessGraduation } from "./readiness";
import { buildStandardPolicy } from "./policy";
import { send, type Wallet } from "./wallet";

/**
 * Registers Clearpad Standard on the Ammora V4 registry for the connected wallet.
 * The wallet becomes Config owner, fee recipient (partner) and leftover receiver.
 * Refuses before any signature unless both the SDK validator and Clearpad's
 * graduation check pass, then simulates createConfig at the current head.
 */
export const registerStandardConfig = async (w: Wallet, onStep: (s: string) => void): Promise<{ hash: Hash; configId: bigint; configHash: `0x${string}` }> => {
  onStep("Building the policy and re-running the graduation check");
  const p = buildStandardPolicy(w.address as Address);
  assertAmmoraV4Config(p.config, p.segments);
  const r = assessGraduation(readinessInput({ config: p.config, segments: p.segments } as never));
  if (r.verdict !== "ready") throw new Error("Blocked before signing: the policy failed Clearpad's graduation check.");
  onStep("Simulating createConfig on the registry");
  const plan = await planCreateAmmoraV4Config(publicClient, REGISTRY, p.config, p.segments, w.address, w.address);
  onStep(`Confirm in your wallet (expected Config #${plan.expectedConfigId})`);
  const { hash, receipt } = await send(w, { to: plan.transaction.to, data: plan.transaction.data });
  const created = parseAmmoraV4ConfigCreatedReceipt(receipt, REGISTRY);
  return { hash, configId: created.configId, configHash: created.configHash };
};
