import { erc20Abi, parseAbi, type Address, type Hash } from "viem";
import { ammConcentratedPoolV3Abi, ammConcentratedPositionManagerV3Abi, buildClaimFeeVault, feeVaultAbi } from "@ammora-protocol/sdk";
import type { IndexFile } from "./indexTypes";
import { heldNftIds } from "./explorer";
import { deployment, publicClient } from "./rpc";
import { WETH, encode, send, type Wallet } from "./wallet";

/**
 * Fees an address can withdraw:
 *  - FeeVault: curve trading fees and migration fees, accrued per (token, beneficiary)
 *    for creators and launchpad partners. Read with claimable(), paid by claim(token, recipient).
 *  - Graduated-pool LP positions (concentrated position manager NFTs): trading fees
 *    on the locked/unlocked liquidity handed out at migration. Read by simulating
 *    claimPositionFees() as the owner, paid by the same call.
 */
const L = deployment.contracts.launch;
const POSITION_MANAGER = L.concentratedPositionManager as Address;
const factoryAbi = parseAbi(["function feeVault() view returns (address)"]);
const nftAbi = parseAbi(["function nextTokenId() view returns (uint256)", "function ownerOf(uint256) view returns (address)"]);

let vaultAddress: Promise<Address> | undefined;
export const feeVault = () =>
  (vaultAddress ??= publicClient.readContract({ address: L.factory, abi: factoryAbi, functionName: "feeVault" }) as Promise<Address>);

export type VaultBalance = { token: Address; symbol: string; decimals: number; amount: bigint };
export type PositionFees = { tokenId: bigint; pool: Address; base: Address; baseSymbol: string; baseDecimals: number; baseAmount: bigint; quoteAmount: bigint };
export type Earnings = { vault: Address; balances: VaultBalance[]; positions: PositionFees[] };

const chunk = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Tokens worth checking in the FeeVault: WETH plus base tokens of launches this address created or partners. */
const candidateTokens = (index: IndexFile | undefined, owner: Address) => {
  const me = owner.toLowerCase();
  const myConfigs = new Set(Object.values(index?.configs ?? {}).filter((c) => c.owner.toLowerCase() === me).map((c) => c.id));
  const tokens = new Map<string, { token: Address; symbol: string }>([[WETH.toLowerCase(), { token: WETH, symbol: "WETH" }]]);
  for (const l of index?.launches ?? []) {
    if (l.creator.toLowerCase() === me || myConfigs.has(l.configId)) tokens.set(l.token.toLowerCase(), { token: l.token as Address, symbol: l.symbol || "token" });
  }
  return [...tokens.values()];
};

const allPositionIds = async (): Promise<bigint[]> => {
  const next = (await publicClient.readContract({ address: POSITION_MANAGER, abi: nftAbi, functionName: "nextTokenId" })) as bigint;
  return Array.from({ length: Number(next) - 1 }, (_, i) => BigInt(i + 1));
};

/** The explorer names the candidate ids (every id if it is down); ownership is always read from the chain. */
const findPositions = async (owner: Address): Promise<bigint[]> => {
  const ids = await heldNftIds(POSITION_MANAGER, owner).catch(allPositionIds);
  const owners = (
    await Promise.all(
      chunk(ids, 400).map((part) =>
        publicClient.multicall({
          contracts: part.map((id) => ({ address: POSITION_MANAGER, abi: nftAbi, functionName: "ownerOf", args: [id] }) as const),
          allowFailure: true,
        }),
      ),
    )
  ).flat();
  return ids.filter((_, i) => owners[i]?.status === "success" && String(owners[i]!.result).toLowerCase() === owner.toLowerCase());
};

export const loadEarnings = async (owner: Address, index?: IndexFile): Promise<Earnings> => {
  const vault = await feeVault();
  const tokens = candidateTokens(index, owner);
  const [claimables, positionIds] = await Promise.all([
    publicClient.multicall({
      contracts: tokens.map((t) => ({ address: vault, abi: feeVaultAbi, functionName: "claimable", args: [t.token, owner] }) as const),
      allowFailure: true,
    }),
    findPositions(owner),
  ]);
  const nonZero = tokens
    .map((t, i) => ({ ...t, amount: claimables[i]?.status === "success" ? (claimables[i]!.result as bigint) : 0n }))
    .filter((t) => t.amount > 0n);
  const decimals = await publicClient.multicall({
    contracts: nonZero.map((t) => ({ address: t.token, abi: erc20Abi, functionName: "decimals" }) as const),
    allowFailure: true,
  });
  const balances = nonZero.map((t, i) => ({ ...t, decimals: decimals[i]?.status === "success" ? Number(decimals[i]!.result) : 18 }));

  const positions = (
    await Promise.all(
      positionIds.map(async (tokenId): Promise<PositionFees | undefined> => {
        const pos = (await publicClient.readContract({ address: POSITION_MANAGER, abi: ammConcentratedPositionManagerV3Abi, functionName: "getPosition", args: [tokenId] })) as { pool: Address };
        const [sim, base] = await Promise.all([
          publicClient
            .simulateContract({ account: owner, address: POSITION_MANAGER, abi: ammConcentratedPositionManagerV3Abi, functionName: "claimPositionFees", args: [tokenId, owner] })
            .then((s) => s.result as readonly [bigint, bigint])
            .catch(() => [0n, 0n] as const),
          publicClient.readContract({ address: pos.pool, abi: ammConcentratedPoolV3Abi, functionName: "baseToken" }) as Promise<Address>,
        ]);
        if (sim[0] === 0n && sim[1] === 0n) return undefined;
        const [symbol, dec] = await Promise.all([
          publicClient.readContract({ address: base, abi: erc20Abi, functionName: "symbol" }).catch(() => "token"),
          publicClient.readContract({ address: base, abi: erc20Abi, functionName: "decimals" }).catch(() => 18),
        ]);
        return { tokenId, pool: pos.pool, base, baseSymbol: String(symbol), baseDecimals: Number(dec), baseAmount: sim[0], quoteAmount: sim[1] };
      }),
    )
  ).filter((p): p is PositionFees => !!p);

  return { vault, balances, positions };
};

/** Claims one token's FeeVault balance to the wallet itself. (batchClaim is operator-only.) */
export const claimVault = async (w: Wallet, token: Address): Promise<Hash> => {
  const vault = await feeVault();
  const { hash } = await send(w, { to: vault, data: buildClaimFeeVault(token, w.address).data });
  return hash;
};

export const claimPosition = async (w: Wallet, tokenId: bigint): Promise<Hash> => {
  const { hash } = await send(w, {
    to: POSITION_MANAGER,
    data: encode(ammConcentratedPositionManagerV3Abi as never, "claimPositionFees", [tokenId, w.address]),
  });
  return hash;
};
