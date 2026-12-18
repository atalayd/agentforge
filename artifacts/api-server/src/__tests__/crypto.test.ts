import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "../lib/crypto";

describe("credential encryption", () => {
  it("round-trips a secret", () => {
    const secret = "https://hooks.slack.com/services/T000/B000/sample-not-real";
    expect(decryptSecret(encryptSecret(secret))).toBe(secret);
  });

  it("uses a fresh nonce each time", () => {
    const a = encryptSecret("same input");
    const b = encryptSecret("same input");
    expect(a).not.toBe(b);
    expect(decryptSecret(a)).toBe(decryptSecret(b));
  });

  it("never stores the plaintext", () => {
    const sealed = encryptSecret("plain-marker-123");
    expect(Buffer.from(sealed, "base64").toString("utf8")).not.toContain("plain-marker-123");
  });

  it("rejects a tampered payload", () => {
    const buf = Buffer.from(encryptSecret("do not touch"), "base64");
    buf[buf.length - 1] ^= 0xff;
    expect(() => decryptSecret(buf.toString("base64"))).toThrow();
  });

  it("rejects a payload that is too short", () => {
    expect(() => decryptSecret(Buffer.from("short").toString("base64"))).toThrow(/too short/);
  });
});
