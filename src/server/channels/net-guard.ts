import dns from "node:dns";
import net from "node:net";

/**
 * Outgoing-request guard for user-supplied URLs (webhooks, push endpoints): refuses hosts that
 * are, or resolve to, private, loopback, link-local or otherwise non-public addresses, so the
 * worker can't be pointed at the database, a cloud metadata service or the local network.
 * Set WEBHOOK_ALLOW_PRIVATE=true to switch it off (e.g. a webhook receiver on the same LAN).
 */

export const allowPrivateTargets = () => process.env.WEBHOOK_ALLOW_PRIVATE === "true";

export class BlockedTargetError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "BlockedTargetError";
  }
}

function v4Octets(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const out = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return out.every((n) => n >= 0 && n <= 255) ? out : null;
}

function v4Blocked([a, b, c]: number[]): boolean {
  return (
    a === 0 || // "this" network
    a === 10 ||
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    a === 127 ||
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) || // IETF protocol assignments
    (a === 192 && b === 0 && c === 2) || // TEST-NET-1
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51 && c === 100) || // TEST-NET-2
    (a === 203 && b === 0 && c === 113) || // TEST-NET-3
    a >= 224 // multicast, reserved, broadcast
  );
}

/** Eight 16-bit groups, or null. Accepts '::' compression and a trailing dotted IPv4. */
function v6Groups(ip: string): number[] | null {
  let s = ip;
  let tail: number[] = [];
  const lastColon = s.lastIndexOf(":");
  if (s.slice(lastColon + 1).includes(".")) {
    const o = v4Octets(s.slice(lastColon + 1));
    if (!o) return null;
    tail = [(o[0] << 8) | o[1], (o[2] << 8) | o[3]];
    // "::ffff:1.2.3.4" -> "::ffff", "::1.2.3.4" -> "::", "64:ff9b::1.2.3.4" -> "64:ff9b::"
    const base = s.slice(0, lastColon);
    s = base.endsWith(":") ? `${base}:` : base;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const parse = (h: string) => (h ? h.split(":").map((g) => (/^[0-9a-f]{1,4}$/i.test(g) ? parseInt(g, 16) : NaN)) : []);
  const head = parse(halves[0]);
  const rest = halves.length === 2 ? parse(halves[1]) : [];
  if ([...head, ...rest].some(Number.isNaN)) return null;
  const known = head.length + rest.length + tail.length;
  if (halves.length === 1 && known !== 8) return null;
  if (halves.length === 2 && known > 7) return null;
  const zeros = new Array(8 - known).fill(0);
  return halves.length === 2 ? [...head, ...zeros, ...rest, ...tail] : [...head, ...tail];
}

function v6Blocked(g: number[]): boolean {
  const embedded4 = (hi: number, lo: number) => v4Blocked([hi >> 8, hi & 255, lo >> 8, lo & 255]);
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return embedded4(g[6], g[7]); // ::ffff:a.b.c.d
  if (g.slice(0, 6).every((x) => x === 0)) return true; // ::a.b.c.d (deprecated IPv4-compatible)
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return embedded4(g[6], g[7]); // NAT64
  if (g[0] === 0x2002) return embedded4(g[1], g[2]); // 6to4
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo
  if (g[0] === 0x0100 && g.slice(1, 4).every((x) => x === 0)) return true; // discard
  return false;
}

/** True for anything that is not a plain public unicast address (unparseable input counts as blocked). */
export function isPrivateAddress(ip: string): boolean {
  const bare = ip.replace(/^\[|\]$/g, "").split("%")[0];
  const kind = net.isIP(bare);
  if (kind === 4) {
    const o = v4Octets(bare);
    return !o || v4Blocked(o);
  }
  if (kind === 6) {
    const g = v6Groups(bare);
    return !g || v6Blocked(g);
  }
  return true;
}

type Resolved = { address: string; family: number };

function lookupAll(hostname: string): Promise<Resolved[]> {
  return new Promise((resolve, reject) =>
    dns.lookup(hostname, { all: true, verbatim: true }, (err, addrs) => (err ? reject(err) : resolve(addrs))),
  );
}

/**
 * Check a URL before sending to it: http(s) only, and its host must resolve to public
 * addresses only. Throws BlockedTargetError with a short reason otherwise.
 */
export async function assertPublicUrl(raw: string, opts: { allowPrivate?: boolean } = {}): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BlockedTargetError("invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new BlockedTargetError("only http and https URLs are allowed");
  if (url.username || url.password) throw new BlockedTargetError("credentials in the URL are not allowed");
  if (opts.allowPrivate ?? allowPrivateTargets()) return url;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new BlockedTargetError("private or local address");
    return url;
  }
  let addrs: Resolved[];
  try {
    addrs = await lookupAll(host);
  } catch {
    throw new BlockedTargetError("host does not resolve");
  }
  if (!addrs.length) throw new BlockedTargetError("host does not resolve");
  if (addrs.some((a) => isPrivateAddress(a.address))) throw new BlockedTargetError("host resolves to a private or local address");
  return url;
}

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | Resolved[], family?: number) => void;

/**
 * A `lookup` for http(s).request that re-checks every address at connect time, so a host
 * can't pass assertPublicUrl() and then re-resolve to a private address (DNS rebinding).
 */
export function guardedLookup(allowPrivate = allowPrivateTargets()) {
  return (hostname: string, options: dns.LookupOptions | number | undefined, callback: LookupCb) => {
    const o: dns.LookupOptions = typeof options === "number" ? { family: options } : { ...(options ?? {}) };
    dns.lookup(hostname, { ...o, all: true }, (err, addrs) => {
      if (err) return callback(err, "");
      const list = addrs as Resolved[];
      if (!allowPrivate && (!list.length || list.some((a) => isPrivateAddress(a.address)))) {
        const e = new BlockedTargetError("host resolves to a private or local address") as NodeJS.ErrnoException;
        e.code = "EBLOCKED";
        return callback(e, "");
      }
      if (o.all) return callback(null, list);
      callback(null, list[0].address, list[0].family);
    });
  };
}
