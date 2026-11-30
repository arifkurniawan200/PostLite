import type {
  AuthConfig,
  EnvironmentSpec,
  PostmanCollection,
  PostmanItem,
} from "@/types/postlite";

export type VariableScope = "environment" | "collection" | "global" | "dynamic";

export interface ResolvedVariableInfo {
  key: string;
  value: string;
  scope: VariableScope;
  sourceName: string;
  isSecret: boolean;
}

export type ResolvedVariableMap = Record<string, ResolvedVariableInfo>;

export const DYNAMIC_VARIABLES: Array<{ key: string; sample: string; desc: string }> = [
  { key: "$uuid", sample: "e.g. 550e8400-e29b-...", desc: "Random UUID v4" },
  { key: "$timestamp", sample: "e.g. 1795999000", desc: "Unix epoch seconds" },
  { key: "$isoTimestamp", sample: "e.g. 2026-11-29T17:10Z", desc: "ISO-8601 UTC timestamp" },
  { key: "$randomInt", sample: "e.g. 482910", desc: "Random integer 0..999999" },
  { key: "$randomEmail", sample: "e.g. user_4921@example.com", desc: "Random test email" },
];

export function buildResolvedVariableMap(opts: {
  globals?: EnvironmentSpec | null;
  collection?: PostmanCollection | null;
  activeEnv?: EnvironmentSpec | null;
}): ResolvedVariableMap {
  const map: ResolvedVariableMap = {};

  for (const d of DYNAMIC_VARIABLES) {
    map[d.key] = {
      key: d.key,
      value: `${d.desc} (${d.sample})`,
      scope: "dynamic",
      sourceName: "Built-in Dynamic",
      isSecret: false,
    };
  }

  if (opts.globals) {
    for (const v of opts.globals.values) {
      if (v.enabled && v.key.trim()) {
        map[v.key.trim()] = {
          key: v.key.trim(),
          value: v.value,
          scope: "global",
          sourceName: "Globals",
          isSecret: v.var_type === "secret",
        };
      }
    }
  }

  if (opts.collection?.variable) {
    for (const v of opts.collection.variable) {
      if (!v.disabled && v.key.trim()) {
        map[v.key.trim()] = {
          key: v.key.trim(),
          value: v.value,
          scope: "collection",
          sourceName: opts.collection.info.name,
          isSecret: v.type === "secret",
        };
      }
    }
  }

  if (opts.activeEnv) {
    for (const v of opts.activeEnv.values) {
      if (v.enabled && v.key.trim()) {
        map[v.key.trim()] = {
          key: v.key.trim(),
          value: v.value,
          scope: "environment",
          sourceName: opts.activeEnv.name,
          isSecret: v.var_type === "secret",
        };
      }
    }
  }

  return map;
}

export function splitBaseUrlAndQueryParams(rawUrl: string): {
  baseUrl: string;
  params: Array<{ key: string; value: string; enabled: boolean }>;
} | null {
  const qIdx = rawUrl.indexOf("?");
  if (qIdx === -1) return null;
  const baseUrl = rawUrl.slice(0, qIdx);
  const queryStr = rawUrl.slice(qIdx + 1);
  if (!queryStr) return { baseUrl, params: [] };
  const params = queryStr
    .split("&")
    .filter((pair) => pair.length > 0)
    .map((pair) => {
      const eq = pair.indexOf("=");
      if (eq === -1) {
        return { key: decodeURIComponentSafe(pair), value: "", enabled: true };
      }
      return {
        key: decodeURIComponentSafe(pair.slice(0, eq)),
        value: decodeURIComponentSafe(pair.slice(eq + 1)),
        enabled: true,
      };
    });
  return { baseUrl, params };
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function toPlainVariableMap(
  resolved: ResolvedVariableMap
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, info] of Object.entries(resolved)) {
    out[k] = info.value;
  }
  return out;
}

export function interpolateText(
  input: string,
  resolved: ResolvedVariableMap
): string {
  return input.replace(/\{\{\s*([a-zA-Z0-9_.\-]+)\s*\}\}/g, (full, key) => {
    const info = resolved[key];
    return info ? info.value : full;
  });
}

export function parsePostmanAuthValue(raw: unknown): AuthConfig {
  if (!raw || typeof raw !== "object") return { type: "inherit" };
  const a = raw as Record<string, unknown>;
  const t = String(a.type || "");
  const getKv = (sec: string, k: string) => {
    const arr = a[sec] as Array<Record<string, unknown>> | undefined;
    return String(arr?.find((x) => x.key === k)?.value || "");
  };
  if (t === "noauth") return { type: "none" };
  if (t === "bearer") return { type: "bearer", token: getKv("bearer", "token") };
  if (t === "basic") {
    return {
      type: "basic",
      username: getKv("basic", "username"),
      password: getKv("basic", "password"),
    };
  }
  if (t === "apikey") {
    return {
      type: "api_key",
      key: getKv("apikey", "key"),
      value: getKv("apikey", "value"),
      add_to: getKv("apikey", "in") === "query" ? "query" : "header",
    };
  }
  if (t === "oauth2") {
    return {
      type: "o_auth2",
      access_token: getKv("oauth2", "accessToken"),
      token_type: "Bearer",
    };
  }
  return { type: "inherit" };
}

export function authConfigToPostmanValue(auth: AuthConfig): unknown | undefined {
  if (auth.type === "inherit") return undefined;
  if (auth.type === "none") return { type: "noauth" };
  if (auth.type === "bearer") {
    return {
      type: "bearer",
      bearer: [{ key: "token", value: auth.token, type: "string" }],
    };
  }
  if (auth.type === "basic") {
    return {
      type: "basic",
      basic: [
        { key: "username", value: auth.username, type: "string" },
        { key: "password", value: auth.password, type: "string" },
      ],
    };
  }
  if (auth.type === "api_key") {
    return {
      type: "apikey",
      apikey: [
        { key: "key", value: auth.key, type: "string" },
        { key: "value", value: auth.value, type: "string" },
        { key: "in", value: auth.add_to, type: "string" },
      ],
    };
  }
  if (auth.type === "o_auth2") {
    return {
      type: "oauth2",
      oauth2: [{ key: "accessToken", value: auth.access_token, type: "string" }],
    };
  }
  return undefined;
}

function findItemChain(
  items: PostmanItem[],
  requestId: string,
  chain: PostmanItem[] = []
): PostmanItem[] | null {
  for (const item of items) {
    if (item.item) {
      const hit = findItemChain(item.item, requestId, [...chain, item]);
      if (hit) return hit;
    } else if (item.id === requestId) {
      return [...chain, item];
    }
  }
  return null;
}

export interface InheritedAuthResolution {
  auth: AuthConfig;
  sourceLabel: string;
}

export function resolveEffectiveAuth(
  requestAuth: AuthConfig,
  collection: PostmanCollection | null | undefined,
  requestId: string
): InheritedAuthResolution {
  if (requestAuth.type !== "inherit") {
    return { auth: requestAuth, sourceLabel: "Request" };
  }
  if (!collection) {
    return { auth: { type: "none" }, sourceLabel: "None" };
  }

  const chain = findItemChain(collection.item, requestId) ?? [];
  // Check parent folders from closest to furthest (excluding the request itself)
  for (let i = chain.length - 2; i >= 0; i--) {
    const folder = chain[i];
    if (folder.auth) {
      const parsed = parsePostmanAuthValue(folder.auth);
      if (parsed.type !== "inherit") {
        return {
          auth: parsed,
          sourceLabel: `Folder "${folder.name}"`,
        };
      }
    }
  }

  if (collection.auth) {
    const parsed = parsePostmanAuthValue(collection.auth);
    if (parsed.type !== "inherit") {
      return {
        auth: parsed,
        sourceLabel: `Collection "${collection.info.name}"`,
      };
    }
  }

  return { auth: { type: "none" }, sourceLabel: "None" };
}
