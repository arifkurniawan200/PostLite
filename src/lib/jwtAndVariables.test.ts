import { describe, expect, it } from "vitest";
import { decodeJwt, detectJwtsInJsonBody } from "./jwt";
import { buildResolvedVariableMap, resolveEffectiveAuth } from "./variables";
import type { PostmanCollection } from "@/types/postlite";

function makeFakeJwt(expOffsetSec: number): string {
  const b64 = (obj: unknown) =>
    btoa(JSON.stringify(obj))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  const now = Math.floor(Date.now() / 1000);
  const header = b64({ alg: "HS256", typ: "JWT" });
  const payload = b64({ sub: "user_1", exp: now + expOffsetSec });
  return `${header}.${payload}.signature123`;
}

describe("JWT decoder and auto-detector", () => {
  it("decodes valid and expired JWTs and finds them in JSON payloads", () => {
    const validTok = makeFakeJwt(3600);
    const decoded = decodeJwt(`Bearer ${validTok}`);
    expect(decoded).not.toBeNull();
    expect(decoded?.isExpired).toBe(false);
    expect(decoded?.payload.sub).toBe("user_1");

    const expiredTok = makeFakeJwt(-120);
    const expiredDecoded = decodeJwt(expiredTok);
    expect(expiredDecoded?.isExpired).toBe(true);

    const body = JSON.stringify({
      status: "ok",
      data: { access_token: validTok },
    });
    const found = detectJwtsInJsonBody(body);
    expect(found).toHaveLength(1);
    expect(found[0].jsonPath).toBe("$.data.access_token");
  });
});

describe("Variable scope precedence and Auth Inheritance", () => {
  it("resolves Globals < Collection < Environment and inherits Collection Auth", () => {
    const col: PostmanCollection = {
      info: { _postman_id: "c1", name: "Artamu", schema: "v2.1" },
      variable: [
        { key: "DEV-ARTAMU", value: "https://col.example.com" },
        { key: "col_only", value: "123" },
      ],
      auth: {
        type: "bearer",
        bearer: [{ key: "token", value: "{{jwt_token}}", type: "string" }],
      },
      item: [
        {
          id: "folder-1",
          name: "Auth",
          item: [{ id: "req-1", name: "Profile", request: {} }],
        },
      ],
    };

    const resolved = buildResolvedVariableMap({
      globals: {
        id: "g",
        name: "Globals",
        values: [
          { key: "DEV-ARTAMU", value: "https://global.example.com", var_type: "default", enabled: true },
          { key: "global_flag", value: "true", var_type: "default", enabled: true },
        ],
      },
      collection: col,
      activeEnv: {
        id: "e1",
        name: "DEV",
        values: [
          { key: "DEV-ARTAMU", value: "https://dev.artamu.id", var_type: "default", enabled: true },
        ],
      },
    });

    expect(resolved["DEV-ARTAMU"].value).toBe("https://dev.artamu.id");
    expect(resolved["DEV-ARTAMU"].scope).toBe("environment");
    expect(resolved["col_only"].scope).toBe("collection");
    expect(resolved["global_flag"].scope).toBe("global");

    const inherited = resolveEffectiveAuth({ type: "inherit" }, col, "req-1");
    expect(inherited.auth.type).toBe("bearer");
    expect(inherited.sourceLabel).toContain("Artamu");
  });
});
