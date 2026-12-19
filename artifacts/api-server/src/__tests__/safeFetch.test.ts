import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isPrivateAddress, safeFetch, type HostResolver } from "../lib/safeFetch";

describe("isPrivateAddress", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.9",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "::",
    "fd00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "64:ff9b::a00:1",
    "not-an-ip",
  ])("blocks %s", (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });

  it.each(["93.184.216.34", "8.8.8.8", "2606:4700:4700::1111", "::ffff:8.8.8.8"])("allows %s", (ip) => {
    expect(isPrivateAddress(ip)).toBe(false);
  });
});

describe("safeFetch", () => {
  let server: http.Server;
  let port = 0;
  const seen: Record<string, string | undefined> = {};

  // Test hostnames: "public.test" and "other.test" point at the local test
  // server, "internal.test" points at a private address.
  const resolve: HostResolver = async (hostname) => {
    if (hostname === "public.test" || hostname === "other.test") return [{ address: "127.0.0.1", family: 4 }];
    if (hostname === "internal.test") return [{ address: "10.0.0.7", family: 4 }];
    throw Object.assign(new Error(`unknown host ${hostname}`), { code: "ENOTFOUND" });
  };
  // Loopback stands in for "the public internet" here, so only it is let through.
  const isBlocked = (ip: string) => (ip === "127.0.0.1" ? false : isPrivateAddress(ip));
  const base = { timeoutMs: 3000, maxBytes: 10_000, resolve, isBlocked };

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const path = req.url ?? "/";
      if (path === "/ok") return void res.end("hello");
      if (path === "/to-internal") {
        res.writeHead(302, { location: `http://internal.test:${port}/secret` });
        return void res.end();
      }
      if (path === "/to-metadata") {
        res.writeHead(301, { location: "http://169.254.169.254/latest/meta-data" });
        return void res.end();
      }
      if (path === "/to-other-host") {
        res.writeHead(307, { location: `http://other.test:${port}/echo` });
        return void res.end();
      }
      if (path === "/echo") {
        seen.authorization = req.headers.authorization;
        return void res.end("echo");
      }
      if (path === "/big") return void res.end("x".repeat(50_000));
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it("fetches an allowed host", async () => {
    const res = await safeFetch(`http://public.test:${port}/ok`, base);
    expect(res.status).toBe(200);
    expect(res.body).toBe("hello");
  });

  it("refuses names and literal addresses that point inside the network", async () => {
    const strict = { timeoutMs: 1000, maxBytes: 1000 };
    await expect(safeFetch("http://localhost:8080/", strict)).rejects.toThrow(/private or internal/);
    await expect(safeFetch("http://127.0.0.1/", strict)).rejects.toThrow(/private address/);
    await expect(safeFetch("http://[::1]/", strict)).rejects.toThrow(/private address/);
    await expect(safeFetch("http://169.254.169.254/latest", strict)).rejects.toThrow(/private address/);
    await expect(safeFetch("http://metadata.internal/", strict)).rejects.toThrow(/private or internal/);
    await expect(safeFetch("file:///etc/passwd", strict)).rejects.toThrow(/Only http and https/);
  });

  it("checks the address a public-looking name resolves to", async () => {
    const rebinding: HostResolver = async () => [{ address: "127.0.0.1", family: 4 }];
    await expect(
      safeFetch(`http://innocent.test:${port}/ok`, { timeoutMs: 1000, maxBytes: 1000, resolve: rebinding }),
    ).rejects.toThrow(/resolves to private address 127\.0\.0\.1/);
  });

  it("re-checks every redirect hop", async () => {
    await expect(safeFetch(`http://public.test:${port}/to-internal`, base)).rejects.toThrow(/10\.0\.0\.7/);
    await expect(safeFetch(`http://public.test:${port}/to-metadata`, base)).rejects.toThrow(/169\.254\.169\.254/);
  });

  it("drops credentials when a redirect changes host", async () => {
    const res = await safeFetch(`http://public.test:${port}/to-other-host`, {
      ...base,
      headers: { authorization: "Bearer test-token" },
    });
    expect(res.body).toBe("echo");
    expect(res.finalUrl).toBe(`http://other.test:${port}/echo`);
    expect(seen.authorization).toBeUndefined();
  });

  it("enforces the allowed hosts list on redirects too", async () => {
    await expect(
      safeFetch(`http://public.test:${port}/to-other-host`, { ...base, allowedHosts: ["public.test"] }),
    ).rejects.toThrow(/not in the allowed hosts list/);
  });

  it("caps the response size", async () => {
    const res = await safeFetch(`http://public.test:${port}/big`, { ...base, maxBytes: 1000 });
    expect(res.truncated).toBe(true);
    expect(res.body.length).toBe(1000);
  });
});
