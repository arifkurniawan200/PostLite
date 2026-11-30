import type {
  AuthConfig,
  HttpMethod,
  HttpRequestSpec,
  KeyValueItem,
  PostmanCollection,
  PostmanItem,
  PostmanResponse,
  RequestBodyConfig,
  SavedExample,
} from "@/types/postlite";

export function createBlankRequest(name = "New Request"): HttpRequestSpec {
  return {
    id: crypto.randomUUID(),
    name,
    method: "GET",
    url: "",
    query_params: [],
    path_params: [],
    headers: [],
    body: { mode: "none" },
    auth: { type: "inherit" },
    settings: {
      ignore_ssl: false,
      timeout_ms: 30_000,
      follow_redirects: true,
      proxy_url: null,
    },
  };
}

export function postmanItemToRequestSpec(item: PostmanItem): HttpRequestSpec {
  const id = item.id || crypto.randomUUID();
  const req = item.request as Record<string, unknown> | string | undefined;
  if (!req) return createBlankRequest(item.name);
  if (typeof req === "string") {
    return { ...createBlankRequest(item.name), id, url: req };
  }

  const methodRaw = String(req.method || "GET").toUpperCase();
  const method = (
    ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(methodRaw)
      ? methodRaw
      : "GET"
  ) as HttpMethod;

  let url = "";
  const query_params: KeyValueItem[] = [];
  const path_params: KeyValueItem[] = [];
  const u = req.url as Record<string, unknown> | string | undefined;
  if (typeof u === "string") {
    url = u;
  } else if (u && typeof u === "object") {
    const raw = String(u.raw || "");
    url = raw.split("?")[0];
    if (Array.isArray(u.query)) {
      for (const q of u.query as Array<Record<string, unknown>>) {
        query_params.push({
          key: String(q.key || ""),
          value: String(q.value || ""),
          enabled: !q.disabled,
        });
      }
    }
    if (Array.isArray(u.variable)) {
      for (const v of u.variable as Array<Record<string, unknown>>) {
        path_params.push({
          key: String(v.key || ""),
          value: String(v.value || ""),
          enabled: true,
        });
      }
    }
  }

  const headers: KeyValueItem[] = [];
  if (Array.isArray(req.header)) {
    for (const h of req.header as Array<Record<string, unknown>>) {
      headers.push({
        key: String(h.key || ""),
        value: String(h.value || ""),
        enabled: !h.disabled,
      });
    }
  }

  let body: RequestBodyConfig = { mode: "none" };
  const b = req.body as Record<string, unknown> | undefined;
  if (b && typeof b === "object") {
    const mode = String(b.mode || "none");
    if (mode === "raw") {
      const opts = b.options as Record<string, Record<string, string>> | undefined;
      body = {
        mode: "raw",
        raw: String(b.raw || ""),
        language: opts?.raw?.language || "json",
      };
    } else if (mode === "urlencoded" && Array.isArray(b.urlencoded)) {
      body = {
        mode: "url_encoded",
        items: (b.urlencoded as Array<Record<string, unknown>>).map((i) => ({
          key: String(i.key || ""),
          value: String(i.value || ""),
          enabled: !i.disabled,
        })),
      };
    } else if (mode === "formdata" && Array.isArray(b.formdata)) {
      body = {
        mode: "form_data",
        items: (b.formdata as Array<Record<string, unknown>>).map((i) => ({
          key: String(i.key || ""),
          value: i.type === "file" ? String(i.src || "") : String(i.value || ""),
          enabled: !i.disabled,
          type: i.type === "file" ? "file" : "text",
        })),
      };
    }
  }

  let auth: AuthConfig = { type: "inherit" };
  const a = req.auth as Record<string, unknown> | undefined;
  if (a && typeof a === "object") {
    const t = String(a.type || "");
    const getKv = (sec: string, k: string) => {
      const arr = a[sec] as Array<Record<string, unknown>> | undefined;
      return String(arr?.find((x) => x.key === k)?.value || "");
    };
    if (t === "noauth") auth = { type: "none" };
    else if (t === "bearer") auth = { type: "bearer", token: getKv("bearer", "token") };
    else if (t === "basic")
      auth = {
        type: "basic",
        username: getKv("basic", "username"),
        password: getKv("basic", "password"),
      };
    else if (t === "apikey")
      auth = {
        type: "api_key",
        key: getKv("apikey", "key"),
        value: getKv("apikey", "value"),
        add_to: getKv("apikey", "in") === "query" ? "query" : "header",
      };
  }

  return {
    id,
    name: item.name,
    method,
    url,
    query_params,
    path_params,
    headers,
    body,
    auth,
    settings: {
      ignore_ssl: false,
      timeout_ms: 30_000,
      follow_redirects: true,
      proxy_url: null,
    },
  };
}

export function requestSpecToPostmanRequest(spec: HttpRequestSpec): Record<string, unknown> {
  const activeQuery = spec.query_params.filter((q) => q.enabled && q.key.trim());
  const rawUrl =
    activeQuery.length > 0
      ? `${spec.url}?${activeQuery.map((q) => `${q.key}=${q.value}`).join("&")}`
      : spec.url;

  let body: unknown = undefined;
  if (spec.body.mode === "raw") {
    body = {
      mode: "raw",
      raw: spec.body.raw,
      options: { raw: { language: spec.body.language } },
    };
  } else if (spec.body.mode === "url_encoded") {
    body = {
      mode: "urlencoded",
      urlencoded: spec.body.items.map((i) => ({
        key: i.key,
        value: i.value,
        disabled: !i.enabled,
        type: "text",
      })),
    };
  } else if (spec.body.mode === "form_data") {
    body = {
      mode: "formdata",
      formdata: spec.body.items.map((i) =>
        i.type === "file"
          ? { key: i.key, src: i.value, disabled: !i.enabled, type: "file" }
          : { key: i.key, value: i.value, disabled: !i.enabled, type: "text" }
      ),
    };
  }

  let auth: unknown = undefined;
  if (spec.auth.type === "none") auth = { type: "noauth" };
  else if (spec.auth.type === "bearer")
    auth = { type: "bearer", bearer: [{ key: "token", value: spec.auth.token, type: "string" }] };
  else if (spec.auth.type === "basic")
    auth = {
      type: "basic",
      basic: [
        { key: "username", value: spec.auth.username, type: "string" },
        { key: "password", value: spec.auth.password, type: "string" },
      ],
    };
  else if (spec.auth.type === "api_key")
    auth = {
      type: "apikey",
      apikey: [
        { key: "key", value: spec.auth.key, type: "string" },
        { key: "value", value: spec.auth.value, type: "string" },
        { key: "in", value: spec.auth.add_to, type: "string" },
      ],
    };

  return {
    method: spec.method,
    header: spec.headers.map((h) => ({
      key: h.key,
      value: h.value,
      disabled: !h.enabled,
    })),
    url: {
      raw: rawUrl,
      query: spec.query_params.map((q) => ({
        key: q.key,
        value: q.value,
        disabled: !q.enabled,
      })),
      variable: spec.path_params.map((p) => ({
        key: p.key,
        value: p.value,
      })),
    },
    ...(body ? { body } : {}),
    ...(auth ? { auth } : {}),
  };
}

export function postmanResponseToSavedExample(
  resp: PostmanResponse,
  fallbackName: string
): SavedExample {
  const id = resp.id || crypto.randomUUID();
  const originalRequest = resp.originalRequest
    ? postmanItemToRequestSpec({ id, name: resp.name || fallbackName, request: resp.originalRequest })
    : createBlankRequest(resp.name || fallbackName);
  const body = resp.body || "";
  return {
    id,
    name: resp.name || "Example",
    original_request: originalRequest,
    response: {
      status_code: resp.code ?? 200,
      status_text: resp.status || "OK",
      headers: (resp.header || []).map((h) => ({
        key: h.key,
        value: h.value,
        enabled: !h.disabled,
        description: h.description ?? null,
      })),
      cookies: [],
      body,
      size_bytes: body.length,
      timing: {
        total_ms: Number(resp.responseTime || 0) || 0,
        ttfb_ms: null,
      },
      timestamp_utc: new Date().toISOString(),
    },
    preview_language: resp._postman_previewlanguage || "json",
    created_at_utc: new Date().toISOString(),
  };
}

export function savedExampleToPostmanResponse(ex: SavedExample): PostmanResponse {
  return {
    id: ex.id,
    name: ex.name,
    originalRequest: requestSpecToPostmanRequest(ex.original_request),
    status: ex.response.status_text,
    code: ex.response.status_code,
    _postman_previewlanguage: ex.preview_language || "json",
    header: ex.response.headers.map((h) => ({
      key: h.key,
      value: h.value,
      ...(h.enabled ? {} : { disabled: true }),
    })),
    cookie: [],
    body: ex.response.body,
    responseTime: ex.response.timing.total_ms,
  };
}

export function createEmptyCollection(name: string): PostmanCollection {
  return {
    info: {
      _postman_id: crypto.randomUUID(),
      name,
      schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    },
    item: [],
    variable: [],
  };
}
