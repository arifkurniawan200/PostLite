export interface DecodedJwt {
  raw: string;
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  exp?: number;
  iat?: number;
  isExpired: boolean;
  expiryLabel: string;
}

export interface DetectedJwtCandidate {
  jsonPath: string;
  keyName: string;
  token: string;
  decoded: DecodedJwt;
}

function base64UrlDecode(segment: string): string {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  const normalized = mod === 0 ? padded : padded + "=".repeat(4 - mod);
  const bytes = Uint8Array.from(atob(normalized), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function formatDurationCompact(diffSec: number): string {
  const abs = Math.abs(Math.floor(diffSec));
  const d = Math.floor(abs / 86400);
  const h = Math.floor((abs % 86400) / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const s = abs % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function decodeJwt(rawInput: string): DecodedJwt | null {
  const trimmed = rawInput.trim().replace(/^Bearer\s+/i, "");
  const parts = trimmed.split(".");
  if (parts.length !== 3) return null;
  if (!parts[0].startsWith("eyJ") || parts[1].length < 4) return null;

  try {
    const header = JSON.parse(base64UrlDecode(parts[0])) as Record<string, unknown>;
    const payload = JSON.parse(base64UrlDecode(parts[1])) as Record<string, unknown>;
    const exp = typeof payload.exp === "number" ? payload.exp : undefined;
    const iat = typeof payload.iat === "number" ? payload.iat : undefined;

    let isExpired = false;
    let expiryLabel = "No exp claim";
    if (exp !== undefined) {
      const nowSec = Math.floor(Date.now() / 1000);
      const diff = exp - nowSec;
      if (diff <= 0) {
        isExpired = true;
        expiryLabel = `Expired ${formatDurationCompact(diff)} ago`;
      } else {
        expiryLabel = `Expires in ${formatDurationCompact(diff)}`;
      }
    }

    return {
      raw: trimmed,
      header,
      payload,
      exp,
      iat,
      isExpired,
      expiryLabel,
    };
  } catch {
    return null;
  }
}

export function detectJwtsInJsonBody(body: string): DetectedJwtCandidate[] {
  if (!body.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return [];
  }

  const found: DetectedJwtCandidate[] = [];
  const walk = (node: unknown, path: string, keyName: string) => {
    if (typeof node === "string") {
      const decoded = decodeJwt(node);
      if (decoded) {
        found.push({
          jsonPath: path || "$",
          keyName: keyName || "token",
          token: decoded.raw,
          decoded,
        });
      }
      return;
    }
    if (Array.isArray(node)) {
      node.slice(0, 10).forEach((item, idx) => {
        walk(item, `${path}[${idx}]`, keyName);
      });
      return;
    }
    if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        const nextPath = path ? `${path}.${k}` : `$.${k}`;
        walk(v, nextPath, k);
      }
    }
  };

  walk(parsed, "", "");
  return found;
}
