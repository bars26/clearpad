import { useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import { buildStandardPolicy, CLEARPAD_STANDARD, matchesStandard, STANDARD_FEES } from "../lib/policy";
import { assessGraduation } from "../lib/readiness";
import { loadConfig, readinessInput, shortError } from "../lib/launch";
import { registerStandardConfig } from "../lib/operator";
import type { Wallet } from "../lib/wallet";
import { AddressLink, CheckList, Notice, TxLink, Verdict, fmt } from "../ui";

const Q64 = 2 ** 64;
/** WETH per whole token at a Q64 sqrt price (raw quote per raw base, 18 vs 9 decimals). */
const tokenPrice = (sqrt: bigint) => (Number(sqrt) / Q64) ** 2 * 1e-9;
const pct = (bps: number) => `${bps / 100}%`;

type Live = { state: "loading" } | { state: "ok"; owner: string; enabled: boolean; exact: boolean } | { state: "error"; message: string };

export const Standard = ({ wallet, onConnect }: { wallet?: Wallet; onConnect: () => void }) => {
  // The policy is the same for any owner except the recipient fields; preview with the
  // registered owner when there is one, otherwise with the connected wallet.
  const owner = (CLEARPAD_STANDARD?.owner ?? wallet?.address ?? "0x000000000000000000000000000000000000dEaD") as Address;
  const policy = useMemo(() => buildStandardPolicy(owner), [owner]);
  const readiness = useMemo(() => assessGraduation(readinessInput({ config: policy.config, segments: policy.segments } as never)), [policy]);
  const [live, setLive] = useState<Live>();
  const [step, setStep] = useState<string>();
  const [err, setErr] = useState<string>();
  const [done, setDone] = useState<{ hash: string; configId: bigint }>();

  useEffect(() => {
    if (!CLEARPAD_STANDARD) return;
    const { configId, owner: o } = CLEARPAD_STANDARD;
    setLive({ state: "loading" });
    loadConfig(BigInt(configId)).then(
      (v) =>
        setLive({
          state: "ok",
          owner: v.snapshot.identity.owner,
          enabled: v.snapshot.enabled,
          exact: matchesStandard(v.snapshot.config, v.snapshot.segments, o as Address),
        }),
      (e) => setLive({ state: "error", message: shortError(e) }),
    );
  }, []);

  const register = async () => {
    if (!wallet) return onConnect();
    setErr(undefined);
    try {
      setDone(await registerStandardConfig(wallet, setStep));
    } catch (e) {
      setErr(shortError(e));
    } finally {
      setStep(undefined);
    }
  };

  const c = policy.config;
  const seg = policy.segments[0]!;
  const start = tokenPrice(seg.lowerSqrtPrice);
  const end = tokenPrice(seg.upperSqrtPrice);
  const n = policy.numbers;

  return (
    <article className="prose">
      <span className="eyebrow">Launch policy</span>
      <h1 style={{ marginTop: "1rem" }}>
        Clearpad Standard: <span className="grad-text">6.5 WETH</span>
      </h1>
      <p>
        Clearpad&apos;s own launch policy, built on Ammora&apos;s recommended 6.5 WETH graduation profile. The curve, the
        supply and the graduation pool are worked out together in raw integers, so a sold-out curve always has the tokens
        and WETH the pool needs. Creators pick a name and sign; they never touch contract fields.
      </p>

      <section className="panel">
        <div className="row-between">
          <h2>Policy</h2>
          <Verdict ok={readiness.verdict === "ready"} />
        </div>
        <dl className="kv">
            <dt>Total supply</dt><dd>{fmt(c.totalSupply, 9)} tokens · 9 decimals · no team allocation</dd>
            <dt>Bonding curve</dt><dd>{fmt(n.curveSold, 9)} tokens sold for {fmt(n.curveQuote, 18)} WETH</dd>
            <dt>Price on the curve</dt><dd>{start.toExponential(3)} → {end.toExponential(3)} WETH per token (16×)</dd>
            <dt>Graduation trigger</dt><dd>{fmt(c.migrationQuoteThreshold, 18)} WETH net in the curve (ReadyToMigrate)</dd>
            <dt>Graduation pool</dt><dd>{fmt(n.poolBase, 9)} tokens + {fmt(n.poolQuote, 18)} WETH, concentrated, opens at the curve&apos;s final price</dd>
            <dt>Value at graduation</dt><dd>≈ {(end * 1e9).toFixed(1)} WETH fully diluted</dd>
            <dt>Curve trading fee</dt><dd>{pct(STANDARD_FEES.curveFeeBps)}; after Ammora&apos;s protocol share, the creator gets {pct(STANDARD_FEES.creatorShareBps)} and Clearpad {pct(10_000 - STANDARD_FEES.creatorShareBps)}</dd>
            <dt>Graduated pool fee</dt><dd>{pct(STANDARD_FEES.poolFeeBps)}</dd>
            <dt>Graduated LP</dt><dd>100% permanently locked (50% Clearpad, 50% creator). Nobody can pull the liquidity.</dd>
            <dt>Migration fee</dt><dd>0%. All 6.5 WETH goes into the pool.</dd>
        </dl>
        <CheckList checks={readiness.checks} />
      </section>

      <section className="panel">
        <h2>Graduated on GIWA Sepolia</h2>
        <p className="muted">
          The first Clearpad Standard launch, <a href="#/token/0x4af25164942104734fACBcd0a07850c2f51AA6f0">Sumaksae (SUMAK)</a>,
          raised 6.5 WETH and graduated on Dec 9, 2026. The Ammora pool opened with 6.487 WETH and 199.6M SUMAK, as the
          policy math predicted.
        </p>
        <ul className="muted small">
          <li>Create: <TxLink hash="0xdd507b7e5c1d4419f7908ac9a3b73780d927aa5e4d923a0c2c4b611ae185eecd" /></li>
          <li>Final buy to 6.5 WETH (ReadyToMigrate): <TxLink hash="0x886e0b5fc8f51b1bceb45fd66dfb230cfdc4c03594447c0620cd4aac12b3ddf6" /></li>
          <li>migrate() into the pool: <TxLink hash="0xa89e63d3bb07a87ed8b7dc4a879875c4b8399df2433cdd03cdc591c43e0cfc15" /></li>
        </ul>
        <p className="muted small">
          Before registration the same flow ran on a local fork with Clearpad&apos;s own code (<code>scripts/fork-e2e.ts</code>).
        </p>
      </section>

      <section className="panel">
        <h2>On-chain</h2>
        {CLEARPAD_STANDARD ? (
          <>
            <p>
              Registered as <a href={`#/audit/${CLEARPAD_STANDARD.configId}`}>Config #{CLEARPAD_STANDARD.configId}</a> by{" "}
              <AddressLink address={CLEARPAD_STANDARD.owner} /> in <TxLink hash={CLEARPAD_STANDARD.tx} />. It is the default
              on the <a href="#/create">Create</a> page. The launchpad share of fees is claimed from{" "}
              <a href={`#/portfolio/${CLEARPAD_STANDARD.owner}`}>Portfolio → Fees to claim</a>.
            </p>
            {live?.state === "loading" && <p className="muted">Re-reading the registry…</p>}
            {live?.state === "error" && <Notice kind="error">{live.message}</Notice>}
            {live?.state === "ok" && (
              <Notice kind={live.exact && live.enabled ? "ok" : "error"}>
                {live.exact ? "The registered Config matches this policy field for field." : "The registered Config differs from this policy."}{" "}
                {live.enabled ? "Enabled for new launches." : "Disabled on the registry."}
              </Notice>
            )}
          </>
        ) : (
          <>
            <p className="muted">
              Not registered yet. Registering creates an immutable Config on Ammora&apos;s V4 registry. The signing wallet
              becomes its owner and receives the launchpad share of fees.
            </p>
            <button className="btn primary" disabled={!!step} onClick={register}>
              {step ?? (wallet ? "Check & register with this wallet" : "Connect wallet")}
            </button>
            {err && <Notice kind="error">{err}</Notice>}
            {done && (
              <Notice kind="ok">
                Registered Config #{done.configId.toString()}: <TxLink hash={done.hash} />
              </Notice>
            )}
          </>
        )}
      </section>
    </article>
  );
};
