import type { HttpRequestSpec } from "@/types/postlite";
import { interpolateText, type ResolvedVariableMap } from "@/lib/variables";
import { stripJsonc } from "@/lib/jsonc";

export type SnippetLang =
  | "fetch"
  | "axios"
  | "go"
  | "python"
  | "php"
  | "csharp";

function buildResolvedUrlString(
  spec: HttpRequestSpec,
  vars: ResolvedVariableMap
): string {
  let url = interpolateText(spec.url, vars);
  for (const p of spec.path_params) {
    if (p.enabled && p.key.trim()) {
      url = url.replace(`:${p.key.trim()}`, interpolateText(p.value, vars));
    }
  }
  const qParts = spec.query_params
    .filter((q) => q.enabled && q.key.trim())
    .map(
      (q) =>
        `${encodeURIComponent(interpolateText(q.key, vars))}=${encodeURIComponent(
          interpolateText(q.value, vars)
        )}`
    );
  if (qParts.length > 0) {
    url += (url.includes("?") ? "&" : "?") + qParts.join("&");
  }
  return url;
}

function buildResolvedHeaders(
  spec: HttpRequestSpec,
  vars: ResolvedVariableMap
): Array<[string, string]> {
  const headers: Array<[string, string]> = spec.headers
    .filter((h) => h.enabled && h.key.trim())
    .map((h) => [
      interpolateText(h.key, vars),
      interpolateText(h.value, vars),
    ]);

  if (spec.auth.type === "bearer") {
    headers.push([
      "Authorization",
      `Bearer ${interpolateText(spec.auth.token, vars)}`,
    ]);
  } else if (spec.auth.type === "basic") {
    const token = btoa(
      `${interpolateText(spec.auth.username, vars)}:${interpolateText(
        spec.auth.password,
        vars
      )}`
    );
    headers.push(["Authorization", `Basic ${token}`]);
  } else if (spec.auth.type === "api_key" && spec.auth.add_to === "header") {
    headers.push([
      interpolateText(spec.auth.key, vars),
      interpolateText(spec.auth.value, vars),
    ]);
  } else if (spec.auth.type === "o_auth2") {
    headers.push([
      "Authorization",
      `Bearer ${interpolateText(spec.auth.access_token, vars)}`,
    ]);
  }

  if (
    spec.body.mode === "raw" &&
    spec.body.language === "json" &&
    !headers.some(([k]) => k.toLowerCase() === "content-type")
  ) {
    headers.push(["Content-Type", "application/json"]);
  }
  return headers;
}

export function generateCodeSnippet(
  lang: SnippetLang,
  spec: HttpRequestSpec,
  vars: ResolvedVariableMap
): string {
  const url = buildResolvedUrlString(spec, vars);
  const headers = buildResolvedHeaders(spec, vars);
  const bodyRaw =
    spec.body.mode === "raw"
      ? spec.body.language === "json"
        ? stripJsonc(interpolateText(spec.body.raw, vars))
        : interpolateText(spec.body.raw, vars)
      : null;

  switch (lang) {
    case "fetch": {
      const hdrObj = Object.fromEntries(headers);
      const opts: Record<string, unknown> = { method: spec.method };
      if (headers.length > 0) opts.headers = hdrObj;
      if (bodyRaw && spec.method !== "GET" && spec.method !== "HEAD") {
        opts.body = bodyRaw;
      }
      return `const response = await fetch(${JSON.stringify(url)}, ${JSON.stringify(
        opts,
        null,
        2
      )});\nconst data = await response.json();\nconsole.log(data);`;
    }

    case "axios": {
      const hdrObj = Object.fromEntries(headers);
      let dataLine = "";
      if (bodyRaw && spec.method !== "GET") {
        try {
          dataLine = `,\n  data: ${JSON.stringify(JSON.parse(bodyRaw), null, 2)}`;
        } catch {
          dataLine = `,\n  data: ${JSON.stringify(bodyRaw)}`;
        }
      }
      return `import axios from "axios";\n\nconst { data } = await axios({\n  method: ${JSON.stringify(
        spec.method
      )},\n  url: ${JSON.stringify(url)},\n  headers: ${JSON.stringify(
        hdrObj,
        null,
        2
      )}${dataLine}\n});\nconsole.log(data);`;
    }

    case "go": {
      const bodyInit = bodyRaw
        ? `payload := strings.NewReader(${JSON.stringify(bodyRaw)})\n  req, err := http.NewRequest(${JSON.stringify(
            spec.method
          )}, ${JSON.stringify(url)}, payload)`
        : `req, err := http.NewRequest(${JSON.stringify(
            spec.method
          )}, ${JSON.stringify(url)}, nil)`;
      const hdrLines = headers
        .map(
          ([k, v]) => `  req.Header.Add(${JSON.stringify(k)}, ${JSON.stringify(v)})`
        )
        .join("\n");
      return `package main\n\nimport (\n  "fmt"\n  "io"\n  "net/http"\n  ${
        bodyRaw ? '"strings"\n' : ""
      })\n\nfunc main() {\n  ${bodyInit}\n  if err != nil { panic(err) }\n${hdrLines}\n  res, err := http.DefaultClient.Do(req)\n  if err != nil { panic(err) }\n  defer res.Body.Close()\n  body, _ := io.ReadAll(res.Body)\n  fmt.Println(string(body))\n}`;
    }

    case "python": {
      const hdrObj = Object.fromEntries(headers);
      const dataPart = bodyRaw ? `,\n    data=${JSON.stringify(bodyRaw)}` : "";
      return `import requests\n\nresponse = requests.request(\n    ${JSON.stringify(
        spec.method
      )},\n    ${JSON.stringify(url)},\n    headers=${JSON.stringify(
        hdrObj,
        null,
        4
      )}${dataPart}\n)\nprint(response.status_code, response.text)`;
    }

    case "php": {
      const hdrArr = headers
        .map(([k, v]) => `    ${JSON.stringify(`${k}: ${v}`)}`)
        .join(",\n");
      return `<?php\n$curl = curl_init();\ncurl_setopt_array($curl, [\n  CURLOPT_URL => ${JSON.stringify(
        url
      )},\n  CURLOPT_RETURNTRANSFER => true,\n  CURLOPT_CUSTOMREQUEST => ${JSON.stringify(
        spec.method
      )},${
        bodyRaw ? `\n  CURLOPT_POSTFIELDS => ${JSON.stringify(bodyRaw)},` : ""
      }\n  CURLOPT_HTTPHEADER => [\n${hdrArr}\n  ],\n]);\n$response = curl_exec($curl);\ncurl_close($curl);\necho $response;`;
    }

    case "csharp": {
      const hdrLines = headers
        .filter(([k]) => k.toLowerCase() !== "content-type")
        .map(
          ([k, v]) =>
            `request.Headers.TryAddWithoutValidation(${JSON.stringify(
              k
            )}, ${JSON.stringify(v)});`
        )
        .join("\n");
      const contentLine = bodyRaw
        ? `request.Content = new StringContent(${JSON.stringify(
            bodyRaw
          )}, Encoding.UTF8, "application/json");\n`
        : "";
      return `using System.Net.Http;\nusing System.Text;\n\nvar client = new HttpClient();\nvar request = new HttpRequestMessage(new HttpMethod(${JSON.stringify(
        spec.method
      )}), ${JSON.stringify(url)});\n${hdrLines}\n${contentLine}var response = await client.SendAsync(request);\nConsole.WriteLine(await response.Content.ReadAsStringAsync());`;
    }
  }
}
