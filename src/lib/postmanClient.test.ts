import { describe, expect, it } from "vitest";
import {
  postmanItemToRequestSpec,
  postmanResponseToSavedExample,
  requestSpecToPostmanRequest,
  savedExampleToPostmanResponse,
} from "./postmanClient";

describe("postmanClient conversions", () => {
  it("converts PostmanItem and SavedExample round-trip", () => {
    const spec = postmanItemToRequestSpec({
      id: "req-1",
      name: "Get Order",
      request: {
        method: "POST",
        header: [{ key: "Content-Type", value: "application/json" }],
        url: {
          raw: "{{base_url}}/orders/:id?verbose=true",
          query: [{ key: "verbose", value: "true" }],
          variable: [{ key: "id", value: "42" }],
        },
        body: {
          mode: "raw",
          raw: '{"ok":true}',
          options: { raw: { language: "json" } },
        },
      },
    });

    expect(spec.method).toBe("POST");
    expect(spec.query_params[0].key).toBe("verbose");
    expect(spec.path_params[0].value).toBe("42");

    const serialized = requestSpecToPostmanRequest(spec);
    expect(serialized.method).toBe("POST");

    const example = postmanResponseToSavedExample(
      {
        name: "200 OK",
        code: 200,
        status: "OK",
        body: '{"status":"SUCCESS"}',
        responseTime: 35,
      },
      "Get Order"
    );
    expect(example.response.status_code).toBe(200);
    const back = savedExampleToPostmanResponse(example);
    expect(back.code).toBe(200);
    expect(back.body).toBe('{"status":"SUCCESS"}');
  });
});
