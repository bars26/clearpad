import { isAddress, type Address } from "viem";
import { EXPLORER } from "./rpc";

/**
 * The GIWA explorer (Blockscout) answers "which tokens does this wallet hold" in one
 * request. It is only a hint for WHAT to read: every balance and NFT owner Clearpad
 * shows is still read from the chain. Any failure here throws, and callers fall back
 * to scanning the chain.
 */
const API = `${EXPLORER.replace(/\/$/, "")}/api/v2`;
const MAX_PAGES = 10;

const getJson = async (path: string): Promise<unknown> => {
  const res = await fetch(`${API}${path}`, { signal: AbortSignal.timeout(6_000) });
  if (!res.ok) throw new Error(`Explorer answered ${res.status}`);
  return res.json();
};

/** Lowercase addresses of every ERC-20 the explorer has seen in this wallet. */
export const heldTokens = async (owner: Address): Promise<Set<string>> => {
  const rows = await getJson(`/addresses/${owner}/token-balances`);
  if (!Array.isArray(rows)) throw new Error("Unexpected explorer answer");
  const out = new Set<string>();
  for (const row of rows) {
    const token = (row as { token?: { address_hash?: unknown; type?: unknown } })?.token;
    if (token?.type !== "ERC-20") continue;
    if (typeof token.address_hash !== "string" || !isAddress(token.address_hash, { strict: false })) throw new Error("Unexpected explorer answer");
    out.add(token.address_hash.toLowerCase());
  }
  return out;
};

/** Token ids of one NFT collection this wallet holds. Throws rather than return a partial list. */
export const heldNftIds = async (collection: Address, owner: Address): Promise<bigint[]> => {
  const ids: bigint[] = [];
  let next: Record<string, unknown> | null = {};
  for (let page = 0; next; page++) {
    if (page >= MAX_PAGES) throw new Error("Too many positions for the explorer lookup");
    const query = new URLSearchParams({ ...Object.fromEntries(Object.entries(next).map(([k, v]) => [k, String(v)])), holder_address_hash: owner });
    const body = (await getJson(`/tokens/${collection}/instances?${query}`)) as { items?: { id?: unknown }[]; next_page_params?: Record<string, unknown> | null };
    if (!Array.isArray(body?.items)) throw new Error("Unexpected explorer answer");
    for (const item of body.items) {
      if (!/^\d+$/.test(String(item.id))) throw new Error("Unexpected explorer answer");
      ids.push(BigInt(String(item.id)));
    }
    next = body.next_page_params ?? null;
  }
  return ids;
};
