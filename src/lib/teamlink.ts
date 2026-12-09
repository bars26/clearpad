/**
 * TeamLink: GenLayer validators check that the website an Ammora launch names also names the token, and the launch
 * wallet can bond GEN on that link. Clearpad only reads TeamLink's public, CDN-cached registry and links to it.
 */

export const TEAMLINK_URL: string = import.meta.env.VITE_TEAMLINK_URL ?? "https://teamlink-bars26.vercel.app";

export type TeamLinkStatus = "LINKED" | "NOT_LINKED" | "UNCLEAR" | "CHALLENGED";

export type TeamLinkRecord = {
  status: TeamLinkStatus;
  reason: string;
  website: string;
  page_url: string;
  claimed_x: string;
  claimed_tg: string;
  x_linked: boolean;
  tg_linked: boolean;
  bond: string;
  checked_at: string;
};

export type Claims = { website: string; x: string; telegram: string };

/** Same rules TeamLink's contract uses: one account name, or "" if the value is not exactly one account. */
export function handle(value: unknown, kind: "x" | "tg"): string {
  const v = typeof value === "string" ? value.trim() : "";
  const m =
    kind === "x"
      ? /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/@?([A-Za-z0-9_]{1,15})\/?(?:[?#].*)?$/.exec(v)
      : /^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\/([A-Za-z0-9_]{4,32})\/?(?:[?#].*)?$/.exec(v);
  const p = m ? null : (kind === "x" ? /^@?([A-Za-z0-9_]{1,15})$/ : /^@?([A-Za-z0-9_]{4,32})$/).exec(v);
  const h = (m?.[1] ?? p?.[1] ?? "").toLowerCase();
  return ["home", "share", "intent", "search", "i", "joinchat", "s"].includes(h) ? "" : h;
}

export const isWebsite = (v: string) => /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(:[0-9]{1,5})?(\/[!-~]*)?$/.test(v) && v.length <= 200;

/** Decodes a launch's data: URI metadata JSON, or null. */
function metaJson(metadataURI: string | undefined): Record<string, unknown> | null {
  if (!metadataURI?.startsWith("data:")) return null;
  const comma = metadataURI.indexOf(",");
  if (comma < 0) return null;
  try {
    const head = metadataURI.slice(0, comma);
    const body = metadataURI.slice(comma + 1);
    const text = head.endsWith(";base64")
      ? new TextDecoder().decode(Uint8Array.from(atob(body), (c) => c.charCodeAt(0)))
      : decodeURIComponent(body);
    const meta = JSON.parse(text);
    return meta && typeof meta === "object" ? (meta as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Website / X / Telegram from a launch's data: URI metadata, as TeamLink reads them. */
export function claimsOf(metadataURI: string | undefined): Claims | null {
  const meta = metaJson(metadataURI);
  if (!meta) return null;
  const site = meta.website ?? meta.external_url;
  return { website: typeof site === "string" ? site : "", x: handle(meta.twitter ?? meta.x, "x"), telegram: handle(meta.telegram, "tg") };
}

/** Image (https only) and description from a launch's metadata, for display. */
export function displayOf(metadataURI: string | undefined): { image?: string; description?: string } {
  const meta = metaJson(metadataURI);
  const image = typeof meta?.image === "string" && /^https:\/\/[^\s"'<>]+$/.test(meta.image) && meta.image.length <= 300 ? meta.image : undefined;
  const description = typeof meta?.description === "string" ? meta.description.slice(0, 280) : undefined;
  return { image, description };
}

export async function readTeamLink(token: string): Promise<TeamLinkRecord | null> {
  const res = await fetch(`${TEAMLINK_URL}/api/registry?token=${token.toLowerCase()}&start=0`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`TeamLink answered ${res.status}`);
  const body = await res.json();
  return (body?.link as TeamLinkRecord | null) ?? null;
}
