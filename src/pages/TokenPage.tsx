import { useCallback, useEffect, useRef, useState } from "react";
import { isAddress, parseAbi, zeroAddress, type Address } from "viem";
import type { IndexFile } from "../lib/indexTypes";
import { curveForToken, loadLaunch, shortError, STATUS_LABEL, type LaunchView } from "../lib/launch";
import { graduate, type Wallet } from "../lib/wallet";
import { SwapBox } from "../components/SwapBox";
import { TeamLinkPanel } from "../components/TeamLinkPanel";
import { routeFromView } from "../lib/trade";
import { publicClient } from "../lib/rpc";
import { displayOf } from "../lib/teamlink";
import { AddressLink, Avatar, CheckList, CurveChart, InventoryBars, Notice, Ring, TxLink, Verdict, fmt } from "../ui";

type Props = { curveOrToken: string; wallet?: Wallet; onConnect: () => void; index?: IndexFile };

export const TokenPage = ({ curveOrToken, wallet, onConnect, index }: Props) => {
  const [view, setView] = useState<LaunchView>();
  const [error, setError] = useState<string>();
  const indexRef = useRef(index);
  indexRef.current = index;

  const load = useCallback(async () => {
    setError(undefined);
    try {
      if (!isAddress(curveOrToken)) throw new Error("Not an address");
      const known = indexRef.current?.launches.find(
        (l) => l.curve.toLowerCase() === curveOrToken.toLowerCase() || l.token.toLowerCase() === curveOrToken.toLowerCase(),
      );
      let curve = known?.curve as Address | undefined;
      if (!curve) {
        const fromFactory = await curveForToken(curveOrToken);
        curve = fromFactory !== zeroAddress ? fromFactory : (curveOrToken as Address);
      }
      setView(await loadLaunch(curve, known ? { configId: known.configId, token: known.token } : undefined));
    } catch (e) {
      setError(shortError(e));
    }
  }, [curveOrToken]);

  useEffect(() => {
    void load();
  }, [load]);

  // Metadata straight from the token contract, so a launch made after the last index refresh still shows it.
  const baseToken = view?.state.baseToken;
  const [metadataURI, setMetadataURI] = useState<string>();
  useEffect(() => {
    if (!baseToken) return;
    const fromIndex = indexRef.current?.launches.find((l) => l.token.toLowerCase() === baseToken.toLowerCase())?.metadataURI;
    if (fromIndex) return setMetadataURI(fromIndex);
    publicClient
      .readContract({ address: baseToken, abi: parseAbi(["function metadataURI() view returns (string)"]), functionName: "metadataURI" })
      .then((uri) => setMetadataURI(uri as string), () => undefined);
  }, [baseToken]);
  const display = displayOf(metadataURI);

  if (error) return <Notice kind="error">Could not read this launch: {error}</Notice>;
  if (!view) {
    // Paint what the index already knows while the live reads finish.
    const known = index?.launches.find(
      (l) => l.curve.toLowerCase() === curveOrToken.toLowerCase() || l.token.toLowerCase() === curveOrToken.toLowerCase(),
    );
    return (
      <div className="token" aria-busy="true">
        <p className="crumbs">
          <a href="#/">← All launches</a>
        </p>
        <section className="token-head">
          <div className="token-id">
            {known ? <Avatar seed={known.token} symbol={known.symbol} image={displayOf(known.metadataURI).image} /> : <span className="avatar sk" />}
            <div>
              <h1>
                {known?.symbol ?? <span className="sk sk-text" style={{ width: "6rem" }} />} <span>{known?.name}</span>
              </h1>
              <div className="meta">Reading the curve, its Config and the graduation math…</div>
            </div>
          </div>
        </section>
        <div className="cols">
          <div>
            <div className="sk sk-block" style={{ height: 76 }} />
            <div className="sk sk-block" style={{ height: 300 }} />
            <div className="sk sk-block" style={{ height: 220 }} />
          </div>
          <div>
            <div className="sk sk-block" style={{ height: 420 }} />
          </div>
        </div>
      </div>
    );
  }

  const { state, token, quote, graduation, config } = view;
  const ok = graduation.verdict === "ready" && config.readiness.verdict !== "blocked";
  const n = graduation.numbers;
  const migrated = state.status === 3;

  const preset = { route: routeFromView(view), meta: { symbol: token.symbol, name: token.name, decimals: token.decimals, token: state.baseToken } };
  const fmtTok = (v: bigint) => `${fmt(v, token.decimals)} ${token.symbol}`;
  const verdictTitle = migrated
    ? "Graduated"
    : ok
      ? "This launch can graduate"
      : "This launch can never graduate";
  const verdictText = migrated
    ? "The curve sold out and migrate() moved its liquidity into an Ammora pool."
    : ok
      ? "When the curve sells out, there are enough tokens and WETH left to seed the pool."
      : `After a sell-out the pool would be ${fmtTok(n.baseShortfall)} short, so migrate() reverts and buyers' WETH stays in the curve.`;

  return (
    <div className="token">
      <p className="crumbs">
        <a href="#/">← All launches</a>
      </p>
      <section className="token-head">
        <div className="token-id">
          <Avatar seed={state.baseToken} symbol={token.symbol} image={display.image} />
          <div>
            <h1>
              {token.symbol} <span>{token.name}</span>
            </h1>
            {display.description && <p className="token-desc">{display.description}</p>}
            <div className="meta">
              <span>
                Token <AddressLink address={state.baseToken} />
              </span>
              <span>
                Curve <AddressLink address={view.curve} />
              </span>
              <span>
                Creator <AddressLink address={state.creator} />
              </span>
              <a href={`#/audit/${state.configId}`}>Config #{String(state.configId)}</a>
            </div>
          </div>
        </div>
        {migrated ? <Verdict ok>Graduated</Verdict> : <Verdict ok={ok} />}
      </section>

      <div className="cols">
        <div>
          <div className={`big-verdict ${ok || migrated ? "ok" : "bad"}`}>
            <span className="bv-icon">{ok || migrated ? "✓" : "✕"}</span>
            <div>
              <strong>{verdictTitle}</strong>
              <span>{verdictText}</span>
            </div>
          </div>

          <section className="panel glow">
            <h2>Bonding curve</h2>
            <div className="curve-wrap">
              <Ring
                bps={view.progressBps}
                size={112}
                stroke={9}
                tone={migrated ? "done" : ok ? "aurora" : "bad"}
                label={
                  <span style={{ textAlign: "center", lineHeight: 1.1 }}>
                    <span style={{ fontSize: "1.25rem" }}>{(view.progressBps / 100).toFixed(view.progressBps < 1000 ? 1 : 0)}%</span>
                    <br />
                    <span className="muted" style={{ fontSize: ".68rem", fontWeight: 600 }}>
                      to target
                    </span>
                  </span>
                }
              />
              <CurveChart bps={view.progressBps} blocked={!ok && !migrated} done={migrated} />
            </div>
            <dl className="kv">
              <dt>Status</dt>
              <dd>{STATUS_LABEL[state.status] ?? state.status}</dd>
              <dt>Raised</dt>
              <dd>
                {migrated
                  ? state.migrationQuoteThreshold > 0n
                    ? `${fmt(state.migrationQuoteThreshold, quote.decimals)} ${quote.symbol} target reached, moved to the pool`
                    : "Curve sold out, moved to the pool"
                  : `${fmt(state.quoteReserve, quote.decimals)} / ${fmt(state.migrationQuoteThreshold, quote.decimals)} ${quote.symbol}`}
              </dd>
              <dt>Tokens in curve</dt>
              <dd>{fmtTok(state.baseReserve)}</dd>
              <dt>Current fee</dt>
              <dd>{(state.currentFeeBps / 100).toFixed(2)}%</dd>
              {migrated && (
                <>
                  <dt>Graduated pool</dt>
                  <dd>
                    <AddressLink address={state.canonicalPool} />
                  </dd>
                </>
              )}
            </dl>
          </section>

          {!migrated && (
            <section className="panel">
              <h2>Graduation check</h2>
              <p className="muted small">
                Replays <code>migrate()</code> from this curve's live reserves, assuming the rest of the curve sells out.
              </p>
              <InventoryBars left={n.baseLeftAfterSale} need={n.baseForMigration + n.lockedBase} label={(v) => (v > 0n && v < 10n ** BigInt(token.decimals) ? "< 1" : fmt(v, token.decimals))} />
              <CheckList checks={graduation.checks} />
              <dl className="kv">
                <dt>Still sellable on the curve</dt>
                <dd>{fmtTok(n.curveSold)}</dd>
                {n.baseShortfall > 0n && (
                  <>
                    <dt>Shortfall</dt>
                    <dd className="bad-text">{fmtTok(n.baseShortfall)}</dd>
                  </>
                )}
              </dl>
              {view.migrateSimulation && (
                <Notice kind={view.migrateSimulation.ok ? "ok" : "error"}>
                  Live <code>eth_call migrate()</code>:{" "}
                  {view.migrateSimulation.ok ? "succeeds. Anyone can graduate this launch now." : `reverts (${view.migrateSimulation.error}).`}
                </Notice>
              )}
            </section>
          )}

          <section className="panel">
            <h2>Launch policy</h2>
            <CheckList checks={config.flags} />
          </section>

          <TeamLinkPanel
            token={state.baseToken}
            metadataURI={metadataURI}
          />
        </div>

        <div>
          {state.status === 2 ? (
            <GraduatePanel view={view} wallet={wallet} onConnect={onConnect} onDone={load} />
          ) : (
            <div className="sticky-col">
              <SwapBox curve={view.curve} preset={preset} index={index} wallet={wallet} onConnect={onConnect} onDone={load} />
              {migrated && <p className="muted small center">Graduated: trades route through its Ammora pool.</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const GraduatePanel = ({
  view,
  wallet,
  onConnect,
  onDone,
}: {
  view: LaunchView;
  wallet?: Wallet;
  onConnect: () => void;
  onDone: () => void;
}) => {
  const [step, setStep] = useState<string>();
  const [err, setErr] = useState<string>();
  const [done, setDone] = useState<string>();
  const ok = view.migrateSimulation?.ok;
  const go = async () => {
    if (!wallet) return onConnect();
    setErr(undefined);
    try {
      setDone(await graduate(wallet, view.curve, setStep));
      onDone();
    } catch (e) {
      setErr(shortError(e));
    } finally {
      setStep(undefined);
    }
  };
  return (
    <section className="panel sticky glow">
      <h2>Graduation</h2>
      {ok ? (
        <>
          <p>The target is reached and the live simulation passes. Graduation is permissionless: anyone can send it.</p>
          <button className="btn primary full" disabled={!!step} onClick={go}>
            {step ?? (wallet ? "Graduate to the Ammora pool" : "Connect wallet")}
          </button>
        </>
      ) : (
        <p>
          The target is reached, but <code>migrate()</code> reverts. Clearpad will not ask for a signature that is certain
          to fail. Funds in this curve need an operator recovery path; nothing a holder sends can fix it.
        </p>
      )}
      {done && (
        <Notice kind="ok">
          Graduated: <TxLink hash={done} />
        </Notice>
      )}
      {err && <Notice kind="error">{err}</Notice>}
    </section>
  );
};
