import { useCallback, useEffect, useState } from "react";
import type { Address } from "viem";
import type { IndexFile } from "../lib/indexTypes";
import { claimPosition, claimVault, loadEarnings, type Earnings as E } from "../lib/earnings";
import { shortError } from "../lib/launch";
import type { Wallet } from "../lib/wallet";
import { AddressLink, Notice, TxLink, fmt } from "../ui";

/** Claimable fees for an address; claim buttons only when it is the connected wallet. */
export const Earnings = ({ owner, index, wallet }: { owner: Address; index?: IndexFile; wallet?: Wallet }) => {
  const [data, setData] = useState<E>();
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [done, setDone] = useState<{ label: string; hash: string }>();
  const mine = !!wallet && wallet.address.toLowerCase() === owner.toLowerCase();

  const load = useCallback(() => {
    setErr(undefined);
    loadEarnings(owner, index).then(setData, (e) => setErr(shortError(e)));
  }, [owner, index]);
  useEffect(() => {
    setData(undefined);
    load();
  }, [load]);

  const run = async (label: string, f: () => Promise<string>) => {
    setBusy(label);
    setErr(undefined);
    try {
      const hash = await f();
      setDone({ label, hash });
      load();
    } catch (e) {
      setErr(shortError(e));
    } finally {
      setBusy(undefined);
    }
  };

  const empty = data && data.balances.length === 0 && data.positions.length === 0;
  return (
    <section className="panel earnings">
      <div className="row-between">
        <h2>Fees to claim</h2>
        {data && <span className="muted small">FeeVault <AddressLink address={data.vault} /></span>}
      </div>
      <p className="muted small">
        Curve trading and migration fees for creators and launchpads collect in Ammora&apos;s FeeVault. Graduated-pool fees
        collect on the LP positions handed out at migration. Both stay there until claimed.
      </p>
      {!data && !err && <p className="muted">Checking the FeeVault and graduated LP positions…</p>}
      {err && <Notice kind="error">{err}</Notice>}
      {empty && <p className="muted">Nothing to claim right now.</p>}
      {data?.balances.map((b) => {
        const label = `FeeVault ${b.symbol}`;
        return (
          <div className="claim-row" key={b.token}>
            <div>
              <strong>FeeVault · {b.symbol}</strong>
              <span className="muted small">
                {fmt(b.amount, b.decimals, 6)} {b.symbol}
              </span>
            </div>
            {mine && (
              <button className="btn primary" disabled={!!busy} onClick={() => run(label, () => claimVault(wallet!, b.token))}>
                {busy === label ? "Confirm in wallet…" : "Claim"}
              </button>
            )}
          </div>
        );
      })}
      {data?.positions.map((p) => {
        const label = `LP #${p.tokenId}`;
        return (
          <div className="claim-row" key={p.tokenId.toString()}>
            <div>
              <strong>
                {p.baseSymbol} pool · LP #{p.tokenId.toString()}
              </strong>
              <span className="muted small">
                {fmt(p.baseAmount, p.baseDecimals, 6)} {p.baseSymbol} + {fmt(p.quoteAmount, 18, 6)} WETH
              </span>
            </div>
            {mine && (
              <button className="btn" disabled={!!busy} onClick={() => run(label, () => claimPosition(wallet!, p.tokenId))}>
                {busy === label ? "Confirm in wallet…" : "Claim"}
              </button>
            )}
          </div>
        );
      })}
      {done && (
        <Notice kind="ok">
          Claimed {done.label}: <TxLink hash={done.hash} />
        </Notice>
      )}
    </section>
  );
};
