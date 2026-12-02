import { describe, expect, it } from "vitest";
import {
  diffJsonStrings,
  extractJsonPathHighlights,
  findJsonLineNumbersForPaths,
} from "./diff";
import { generateCodeSnippet } from "./codeGen";
import { splitBaseUrlAndQueryParams } from "./variables";
import { stripJsonc } from "./jsonc";
import { generateTypesFromJson } from "./typeGen";
import {
  autoLayoutFlowGraph,
  collectJsonPathsForQuickPick,
  extractValueByPath,
} from "./flowRunner";
import type { HttpRequestSpec } from "@/types/postlite";

describe("v0.3 utilities (Diff, CodeGen, URL Sync)", () => {
  it("detects missing, extra, type mismatch, and changed values in JSON diff", () => {
    const expected = JSON.stringify({
      status: "SUCCESS",
      count: 10,
      oldField: true,
    });
    const actual = JSON.stringify({
      status: "FAILED",
      count: "10",
      newField: 123,
    });
    const res = diffJsonStrings(expected, actual);
    expect(res.parseError).toBeNull();
    expect(res.entries.map((e) => e.kind)).toEqual(
      expect.arrayContaining([
        "value_changed",
        "type_mismatch",
        "missing_key",
        "extra_key",
      ])
    );
  });

  it("generates code snippets across languages", () => {
    const spec: HttpRequestSpec = {
      id: "1",
      name: "Test",
      method: "POST",
      url: "{{base_url}}/v1/orders",
      query_params: [],
      path_params: [],
      headers: [],
      body: { mode: "raw", raw: '{"amount":100}', language: "json" },
      auth: { type: "bearer", token: "tok_123" },
      settings: {
        ignore_ssl: false,
        timeout_ms: 30000,
        follow_redirects: true,
      },
    };
    const vars = {
      base_url: {
        key: "base_url",
        value: "https://api.example.com",
        scope: "environment" as const,
        sourceName: "DEV",
        isSecret: false,
      },
    };
    expect(generateCodeSnippet("fetch", spec, vars)).toContain(
      "https://api.example.com/v1/orders"
    );
    expect(generateCodeSnippet("go", spec, vars)).toContain("http.NewRequest");
    expect(generateCodeSnippet("python", spec, vars)).toContain("requests.request");
    expect(generateCodeSnippet("csharp", spec, vars)).toContain("HttpClient");
  });

  it("splits query parameters from pasted URLs", () => {
    const split = splitBaseUrlAndQueryParams(
      "https://api.example.com/items?page=2&limit=50"
    );
    expect(split?.baseUrl).toBe("https://api.example.com/items");
    expect(split?.params).toHaveLength(2);
    expect(split?.params[0]).toEqual({ key: "page", value: "2", enabled: true });
  });

  it("strips JSONC comments and trailing commas while preserving URLs", () => {
    const jsonc = `{
      // comment line
      "url": "https://api.example.com/v1//cb", // inline note
      "pin": "123456", // Jika pake Nomor Telepon
    }`;
    const parsed = JSON.parse(stripJsonc(jsonc));
    expect(parsed.url).toBe("https://api.example.com/v1//cb");
    expect(parsed.pin).toBe("123456");
  });

  it("extracts new/type-changed paths and maps them to pretty JSON line numbers", () => {
    const baseline = JSON.stringify({
      user: { id: 1, name: "A" },
      items: [{ code: "X" }],
    });
    const actualObj = {
      user: { id: "1", name: "A", role: "admin" },
      items: [{ code: "X", discount: 15 }],
    };
    const actualPretty = JSON.stringify(actualObj, null, 2);
    const diff = diffJsonStrings(baseline, actualPretty);
    const { newPaths, typeChangedPaths } = extractJsonPathHighlights(diff.entries);

    expect(newPaths.has("user.role")).toBe(true);
    expect(newPaths.has("items[].discount")).toBe(true);
    expect(typeChangedPaths.has("user.id")).toBe(true);

    const newLines = findJsonLineNumbersForPaths(actualPretty, newPaths);
    const changedLines = findJsonLineNumbersForPaths(actualPretty, typeChangedPaths);
    const lines = actualPretty.split("\n");

    expect(lines[Array.from(newLines)[0] - 1]).toContain('"role"');
    expect(lines[Array.from(newLines)[1] - 1]).toContain('"discount"');
    expect(lines[Array.from(changedLines)[0] - 1]).toContain('"id"');
  });

  it("generates TS, Zod, Go, and Pydantic types with [NEW] comments", () => {
    const sample = JSON.stringify({
      id: 1,
      profile: { role: "admin", active: true },
    });
    const newPaths = new Set(["profile.role"]);

    const tsOut = generateTypesFromJson(sample, "typescript", "UserResp", newPaths);
    expect(tsOut).toContain("export interface UserResp");
    expect(tsOut).toContain("role: string; // [NEW]");

    const zodOut = generateTypesFromJson(sample, "zod", "UserResp", newPaths);
    expect(zodOut).toContain("z.object");
    expect(zodOut).toContain("role: z.string(), // [NEW]");

    const goOut = generateTypesFromJson(sample, "go", "UserResp", newPaths);
    expect(goOut).toContain("type UserResp struct");
    expect(goOut).toContain('Role string `json:"role"` // [NEW]');

    const pyOut = generateTypesFromJson(sample, "pydantic", "UserResp", newPaths);
    expect(pyOut).toContain("class UserResp(BaseModel):");
    expect(pyOut).toContain("role: str # [NEW]");
  });

  it("extracts mapped keys, collects quick-pick paths, and auto-layouts flow graph", () => {
    const body = JSON.stringify({ data: { token: "abc123", items: [{ id: 99 }] } });
    expect(extractValueByPath(body, [], "json_body", "$.data.token")).toBe("abc123");
    expect(extractValueByPath(body, [], "json_body", "$.data.items[0].id")).toBe("99");
    expect(
      extractValueByPath("", [{ key: "X-Request-Id", value: "req-1" }], "header", "x-request-id")
    ).toBe("req-1");

    const paths = collectJsonPathsForQuickPick(body);
    expect(paths).toContain("$.data.token");
    expect(paths).toContain("$.data.items[0].id");

    const laidOut = autoLayoutFlowGraph({
      nodes: [
        { id: "n1", requestId: "r1", x: 0, y: 0 },
        { id: "n2", requestId: "r2", x: 0, y: 0 },
      ],
      edges: [
        { id: "e1", fromNodeId: "n1", toNodeId: "n2", condition: "on_pass", mappings: [] },
      ],
    });
    expect(laidOut.nodes[1].x).toBeGreaterThan(laidOut.nodes[0].x);
  });
});
