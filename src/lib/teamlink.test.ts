import { describe, expect, it } from "vitest";
import { claimsOf, handle, isWebsite } from "./teamlink";

const b64 = (o: unknown) => `data:application/json;base64,${btoa(JSON.stringify(o))}`;

describe("teamlink claims", () => {
  it("reads website, X and Telegram the way TeamLink's contract does", () => {
    expect(claimsOf(b64({ website: "https://lumen.xyz", twitter: "https://x.com/LumenApp", telegram: "https://t.me/lumen_chat" }))).toEqual({
      website: "https://lumen.xyz",
      x: "lumenapp",
      telegram: "lumen_chat",
    });
    expect(claimsOf(`data:application/json,${encodeURIComponent(JSON.stringify({ external_url: "https://a.io", x: "@abc" }))}`)).toEqual({
      website: "https://a.io",
      x: "abc",
      telegram: "",
    });
  });
  it("gives nothing for https metadata or junk", () => {
    expect(claimsOf("https://example.com/meta.json")).toBeNull();
    expect(claimsOf("data:application/json;base64,!!!")).toBeNull();
    expect(claimsOf(undefined)).toBeNull();
  });
  it("accepts one account only", () => {
    expect(handle("https://x.com/intent/tweet", "x")).toBe("");
    expect(handle("https://twitter.com/home", "x")).toBe("");
    expect(handle("t.me/joinchat", "tg")).toBe("");
    expect(handle("abc", "tg")).toBe("");
    expect(handle("@Name_1", "x")).toBe("name_1");
  });
  it("checks website addresses", () => {
    expect(isWebsite("https://lumen.xyz/token")).toBe(true);
    expect(isWebsite("http://lumen.xyz")).toBe(false);
    expect(isWebsite("https://localhost")).toBe(false);
  });
});
