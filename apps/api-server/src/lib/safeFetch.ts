import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";

// Outbound HTTP for tools. A workflow author controls the URL, so every hop,
// redirects included, must land on a public address. The check runs inside
// the socket's DNS lookup, on the exact address the connection will use, so a
// hostname that changes its answer between check and connect cannot slip
// through.

export type ResolvedAddress = { address: string; family: number };
export type HostResolver = (hostname: string) => Promise<ResolvedAddress[]>;

const defaultResolver: HostResolver = (hostname) => dns.lookup(hostname, { all: true, verbatim: true });

const blocked = new net.BlockList();
for (const [prefix, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(prefix, bits, "ipv4");
}
for (const [prefix, bits] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
  ["2001:db8::", 32],
] as const) {
  blocked.addSubnet(prefix, bits, "ipv6");
}

/** IPv4 hidden inside an IPv6 address (::ffff:a.b.c.d, ::ffff:7f00:1, 64:ff9b::a.b.c.d). */
function embeddedIPv4(ip: string): string | null {
  const lower = ip.toLowerCase();
  const dotted = lower.match(/^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) return dotted[1];
  const hex = lower.match(/^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return null;
}

/** True for loopback, private, link-local, multicast and other non-public ranges. */
export function isPrivateAddress(ip: string): boolean {
  const bare = ip.replace(/^\[|\]$/g, "");
  const kind = net.isIP(bare);
  if (kind === 4) return blocked.check(bare, "ipv4");
  if (kind === 6) {
    const v4 = embeddedIPv4(bare);
    if (v4) return blocked.check(v4, "ipv4");
    return blocked.check(bare, "ipv6");
  }
  // Not an IP at all: refuse rather than guess.
  return true;
}

const BLOCKED_NAMES = [/^localhost$/i, /\.localhost$/i, /\.local$/i, /\.internal$/i];

export type SafeFetchOptions = {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  /** Optional extra restriction: the host must equal or end with one of these. */
  allowedHosts?: string[];
  timeoutMs: number;
  maxBytes: number;
  maxRedirects?: number;
  /** Injected in tests. */
  resolve?: HostResolver;
  isBlocked?: (ip: string) => boolean;
};

export type SafeFetchResult = {
  status: number;
  headers: Record<string, string>;
  body: string;
  truncated: boolean;
  finalUrl: string;
};

function checkUrl(url: URL, opts: SafeFetchOptions, isBlocked: (ip: string) => boolean): void {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Only http and https URLs are allowed (got ${url.protocol})`);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (BLOCKED_NAMES.some((re) => re.test(host))) {
    throw new Error(`Refusing to call private or internal host: ${host}`);
  }
  if (net.isIP(host) && isBlocked(host)) {
    throw new Error(`Refusing to call private address ${host}`);
  }
  const allow = (opts.allowedHosts ?? []).map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (allow.length > 0 && !allow.some((h) => host === h || host.endsWith(`.${h}`))) {
    throw new Error(`Host "${host}" is not in the allowed hosts list`);
  }
}

function guardedLookup(resolve: HostResolver, isBlocked: (ip: string) => boolean): net.LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname)
      .then((all) => {
        const wanted = options.family === 4 || options.family === 6 ? all.filter((a) => a.family === options.family) : all;
        if (wanted.length === 0) {
          callback(Object.assign(new Error(`Could not resolve ${hostname}`), { code: "ENOTFOUND" }), "", 0);
          return;
        }
        const bad = wanted.find((a) => isBlocked(a.address));
        if (bad) {
          callback(
            Object.assign(new Error(`Refusing to call ${hostname}: it resolves to private address ${bad.address}`), {
              code: "EBLOCKED",
            }),
            "",
            0,
          );
          return;
        }
        if (options.all) callback(null, wanted);
        else callback(null, wanted[0].address, wanted[0].family);
      })
      .catch((err: unknown) => {
        callback(err instanceof Error ? err : new Error(String(err)), "", 0);
      });
  };
}

function requestOnce(
  url: URL,
  method: string,
  headers: Record<string, string>,
  body: string | undefined,
  opts: SafeFetchOptions,
  lookup: net.LookupFunction,
): Promise<{ status: number; headers: Record<string, string>; body: string; truncated: boolean }> {
  const transport = url.protocol === "https:" ? https : http;
  return new Promise((resolvePromise, reject) => {
    const req = transport.request(
      url,
      { method, headers, lookup, timeout: opts.timeoutMs },
      (res) => {
        const chunks: Buffer[] = [];
        let received = 0;
        let truncated = false;
        res.on("data", (chunk: Buffer) => {
          if (truncated) return;
          received += chunk.length;
          if (received > opts.maxBytes) {
            truncated = true;
            chunks.push(chunk.subarray(0, chunk.length - (received - opts.maxBytes)));
            res.destroy();
            finish();
            return;
          }
          chunks.push(chunk);
        });
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          const out: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (v !== undefined) out[k] = Array.isArray(v) ? v.join(", ") : v;
          }
          resolvePromise({ status: res.statusCode ?? 0, headers: out, body: Buffer.concat(chunks).toString("utf8"), truncated });
        };
        res.on("end", finish);
        res.on("error", (err) => (truncated ? finish() : reject(err)));
      },
    );
    req.on("timeout", () => req.destroy(new Error(`Request timed out after ${opts.timeoutMs} ms`)));
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export async function safeFetch(rawUrl: string, opts: SafeFetchOptions): Promise<SafeFetchResult> {
  const isBlocked = opts.isBlocked ?? isPrivateAddress;
  const lookup = guardedLookup(opts.resolve ?? defaultResolver, isBlocked);
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  let method = (opts.method ?? "GET").toUpperCase();
  let body = method === "GET" || method === "HEAD" ? undefined : opts.body;
  let headers = { ...(opts.headers ?? {}) };
  const maxRedirects = opts.maxRedirects ?? 5;

  for (let hop = 0; ; hop++) {
    checkUrl(url, opts, isBlocked);
    const res = await requestOnce(url, method, headers, body, opts, lookup);
    const location = res.headers["location"];
    if (!REDIRECTS.has(res.status) || !location) {
      return { ...res, finalUrl: url.toString() };
    }
    if (hop >= maxRedirects) throw new Error(`Too many redirects (more than ${maxRedirects})`);
    const next = new URL(location, url);
    if (next.host !== url.host) {
      // Credentials meant for one host never follow a redirect to another.
      headers = Object.fromEntries(
        Object.entries(headers).filter(([k]) => !/^(authorization|cookie|proxy-authorization)$/i.test(k)),
      );
    }
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === "POST")) {
      method = "GET";
      body = undefined;
    }
    url = next;
  }
}
