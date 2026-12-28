import { afterEach, describe, expect, it, vi } from "vitest";
import { heldNftIds, heldTokens } from "./explorer";

const owner = "0x4F80B5c475fcEd34fc9A07FfCcF39E1Adc1406bf";
const token = "0x05C4c56220BACd7822b93DA88aF3bfA7B529265f";
const answer = (...bodies: unknown[]) => {
  const f = vi.fn();
  for (const b of bodies) f.mockResolvedValueOnce(new Response(JSON.stringify(b)));
  vi.stubGlobal("fetch", f);
  return f;
};
afterEach(() => vi.unstubAllGlobals());

describe("explorer hints", () => {
  it("keeps ERC-20 rows only", async () => {
    answer([{ token: { address_hash: token, type: "ERC-20" } }, { token: { address_hash: owner, type: "ERC-721" } }]);
    expect([...(await heldTokens(owner))]).toEqual([token.toLowerCase()]);
  });
  it("throws on an error status or an unexpected shape, so callers fall back", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 503 })));
    await expect(heldTokens(owner)).rejects.toThrow("503");
    answer({ message: "no" });
    await expect(heldTokens(owner)).rejects.toThrow("Unexpected");
  });
  it("follows pages and keeps the holder filter", async () => {
    const f = answer({ items: [{ id: "792" }], next_page_params: { unique_token: 792 } }, { items: [{ id: "790" }], next_page_params: null });
    expect(await heldNftIds(token, owner)).toEqual([792n, 790n]);
    expect(f.mock.calls[1]![0]).toContain("unique_token=792");
    expect(f.mock.calls[1]![0]).toContain(`holder_address_hash=${owner}`);
  });
  it("throws instead of returning a cut-off list", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response(JSON.stringify({ items: [{ id: "1" }], next_page_params: { p: 1 } }))));
    await expect(heldNftIds(token, owner)).rejects.toThrow("Too many");
  });
});
