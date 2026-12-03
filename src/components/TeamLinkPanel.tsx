import { useEffect, useState } from "react";
import { TEAMLINK_URL, claimsOf, readTeamLink, type TeamLinkRecord } from "../lib/teamlink";

const LABEL: Record<TeamLinkRecord["status"], { text: string; ok: boolean | null; blurb: string }> = {
  LINKED: { text: "Same team", ok: true, blurb: "The website this launch names presents the token as its own." },
  NOT_LINKED: { text: "Not linked", ok: false, blurb: "The website this launch names does not present this token as its own." },
  UNCLEAR: { text: "Not settled", ok: null, blurb: "TeamLink has no firm reading yet." },
  CHALLENGED: { text: "Under challenge", ok: false, blurb: "Someone showed the link broken; a second reading decides." },
};

const gen = (wei: string) => {
  try {
    return (Number(BigInt(wei)) / 1e18).toLocaleString("en-US", { maximumFractionDigits: 4 });
  } catch {
    return "0";
  }
};

/** Who is behind the token: the website/X/Telegram the launch claims, and TeamLink's validator-checked reading. */
export const TeamLinkPanel = ({ token, metadataURI }: { token: string; metadataURI?: string }) => {
  const [rec, setRec] = useState<TeamLinkRecord | null>();
  const [err, setErr] = useState<string>();
  useEffect(() => {
    setRec(undefined);
    setErr(undefined);
    readTeamLink(token).then(setRec, (e) => setErr(e instanceof Error ? e.message : String(e)));
  }, [token]);

  const claims = claimsOf(metadataURI);
  const website = rec?.website || claims?.website || "";
  const x = rec?.claimed_x || claims?.x || "";
  const tg = rec?.claimed_tg || claims?.telegram || "";
  const label = rec ? LABEL[rec.status] : undefined;
  const open = `${TEAMLINK_URL}/#/${token.toLowerCase()}`;

  return (
    <section className="panel">
      <h2>
        Team link{" "}
        {label && (
          <span className={`verdict ${label.ok ? "ok" : label.ok === false ? "bad" : ""}`}>
            <i aria-hidden />
            {label.text}
          </span>
        )}
      </h2>
      <dl className="kv">
        <dt>Website</dt>
        <dd>{website ? <a href={website} target="_blank" rel="noreferrer">{website}</a> : <span className="muted">none claimed</span>}</dd>
        <dt>X</dt>
        <dd>
          {x ? <a href={`https://x.com/${x}`} target="_blank" rel="noreferrer">@{x}</a> : <span className="muted">none claimed</span>}
          {x && rec && <span className="muted"> · {rec.x_linked ? "linked from the site" : "not linked from the site"}</span>}
        </dd>
        <dt>Telegram</dt>
        <dd>
          {tg ? <a href={`https://t.me/${tg}`} target="_blank" rel="noreferrer">t.me/{tg}</a> : <span className="muted">none claimed</span>}
          {tg && rec && <span className="muted"> · {rec.tg_linked ? "linked from the site" : "not linked from the site"}</span>}
        </dd>
        {rec && BigInt(rec.bond || "0") > 0n && (
          <>
            <dt>Team bond</dt>
            <dd>{gen(rec.bond)} GEN, which anyone can take if the link breaks</dd>
          </>
        )}
      </dl>
      <p className="muted small">
        {label
          ? `${label.blurb} Checked by GenLayer validators${rec?.checked_at ? ` on ${rec.checked_at.slice(0, 10)}` : ""}.`
          : err
            ? "TeamLink could not be reached right now."
            : rec === null
              ? "Claims in launch metadata are unverified until the website names the token. TeamLink has not checked this one yet."
              : "Reading TeamLink…"}{" "}
        Not a safety rating.
      </p>
      <a className="btn full" href={open} target="_blank" rel="noreferrer">
        {rec ? "Open on TeamLink →" : "Check it on TeamLink →"}
      </a>
    </section>
  );
};
