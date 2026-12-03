import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./passwords";
import { LocalStorage, assertSafeKey, chunkKey } from "./storage";
import { signLoginToken, signUploadToken, verifyLoginToken, verifyUploadToken } from "./tokens";

const secret = new TextEncoder().encode("x".repeat(40));
const otherSecret = new TextEncoder().encode("y".repeat(40));

describe("passwords", () => {
  it("verifies the right password only", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("correct horse battery", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });
});

describe("tokens", () => {
  it("round-trips upload tokens", async () => {
    const t = await signUploadToken({ sid: "s1", org: "o1", study: "st1" }, secret);
    expect(await verifyUploadToken(t, secret)).toEqual({ sid: "s1", org: "o1", study: "st1" });
  });

  it("rejects tokens signed with another secret or for another purpose", async () => {
    const upload = await signUploadToken({ sid: "s1", org: "o1", study: null }, secret);
    const login = await signLoginToken({ uid: "u1", org: "o1", ver: 3 }, secret);
    expect(await verifyUploadToken(upload, otherSecret)).toBeNull();
    // A login cookie can't be used as an upload token, and the reverse.
    expect(await verifyUploadToken(login, secret)).toBeNull();
    expect(await verifyLoginToken(upload, secret)).toBeNull();
    expect(await verifyLoginToken(login, secret)).toEqual({ uid: "u1", org: "o1", ver: 3 });
    expect(await verifyUploadToken("not-a-token", secret)).toBeNull();
  });
});

describe("storage", () => {
  it("rejects keys that could escape the storage root", () => {
    expect(() => assertSafeKey("../etc/passwd")).toThrow();
    expect(() => assertSafeKey("/abs")).toThrow();
    expect(() => assertSafeKey("orgs/a b")).toThrow();
    expect(() => assertSafeKey(chunkKey("o", "s", 3, "json.gz"))).not.toThrow();
  });

  it("writes, reads and deletes by prefix", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ut-storage-"));
    const s = new LocalStorage(root);
    const key = chunkKey("org1", "sess1", 0, "json.gz");
    await s.put(key, Buffer.from("hello"));
    expect((await s.get(key)).toString()).toBe("hello");
    expect(await readFile(path.join(root, "orgs/org1/sessions/sess1/000000.json.gz"), "utf8")).toBe("hello");
    await s.deletePrefix("orgs/org1/sessions/sess1/");
    await expect(s.get(key)).rejects.toThrow();
  });
});

describe("rate limit helpers", () => {
  it("puts times in fixed windows", async () => {
    const { windowStart } = await import("./rateLimit");
    expect(windowStart(125_000, 60)).toBe(120_000);
    expect(windowStart(119_999, 60)).toBe(60_000);
  });

  it("reads the client IP only from the configured trusted header", async () => {
    const { clientIp } = await import("./rateLimit");
    const h = new Headers({ "x-forwarded-for": "6.6.6.6, 1.2.3.4, 10.0.0.1", "cf-connecting-ip": "9.9.9.9" });
    delete process.env.TRUSTED_IP_HEADER;
    expect(clientIp(h)).toBeNull();
    process.env.TRUSTED_IP_HEADER = "x-forwarded-for";
    expect(clientIp(h)).toBe("10.0.0.1"); // a forged first entry is ignored
    process.env.TRUSTED_PROXY_HOPS = "2";
    expect(clientIp(h)).toBe("1.2.3.4");
    process.env.TRUSTED_IP_HEADER = "cf-connecting-ip";
    expect(clientIp(h)).toBe("9.9.9.9");
    delete process.env.TRUSTED_IP_HEADER;
    delete process.env.TRUSTED_PROXY_HOPS;
  });
});

describe("team tokens", () => {
  it("stores only a hash and masks emails", async () => {
    const { newToken, hashToken, maskEmail, normalizeEmail } = await import("./team");
    const a = newToken();
    const b = newToken();
    expect(a.token).not.toBe(b.token);
    expect(a.token.length).toBeGreaterThanOrEqual(43);
    expect(a.hash).toBe(hashToken(a.token));
    expect(a.hash).not.toContain(a.token);
    expect(maskEmail("jane@example.com")).toBe("j•••@example.com");
    expect(normalizeEmail("  Jane@Example.COM ")).toBe("jane@example.com");
  });
});
