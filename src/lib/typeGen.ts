export type TypeGenLang = "typescript" | "zod" | "go" | "pydantic";

function toPascalCase(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");
  return cleaned || "Item";
}

function toSafeIdent(name: string): string {
  if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) return name;
  return `"${name.replace(/"/g, '\\"')}"`;
}

interface FieldInfo {
  key: string;
  path: string;
  samples: unknown[];
}

function collectObjectFields(objects: Array<Record<string, unknown>>, basePath: string): FieldInfo[] {
  const map = new Map<string, FieldInfo>();
  for (const obj of objects) {
    for (const [k, v] of Object.entries(obj)) {
      const path = basePath ? `${basePath}.${k}` : k;
      const existing = map.get(k);
      if (existing) {
        existing.samples.push(v);
      } else {
        map.set(k, { key: k, path, samples: [v] });
      }
    }
  }
  return Array.from(map.values());
}

export function generateTypesFromJson(
  rawJson: string,
  lang: TypeGenLang,
  rootName = "ApiResponse",
  newPaths?: Set<string>
): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (e) {
    return `// Invalid JSON: ${(e as Error).message}`;
  }

  const blocks: string[] = [];
  const usedNames = new Set<string>();

  const uniqueTypeName = (hint: string): string => {
    let base = toPascalCase(hint);
    if (!usedNames.has(base)) {
      usedNames.add(base);
      return base;
    }
    let idx = 2;
    while (usedNames.has(`${base}${idx}`)) idx += 1;
    const finalName = `${base}${idx}`;
    usedNames.add(finalName);
    return finalName;
  };

  const isNewField = (path: string) => Boolean(newPaths?.has(path));

  const inferType = (samples: unknown[], path: string, hint: string): string => {
    const nonNull = samples.filter((v) => v !== null && v !== undefined);
    const hasNull = samples.some((v) => v === null);

    if (nonNull.length === 0) {
      if (lang === "typescript") return "unknown | null";
      if (lang === "zod") return "z.unknown().nullable()";
      if (lang === "go") return "any";
      return "Optional[Any] = None";
    }

    const first = nonNull[0];

    // Array
    if (Array.isArray(first)) {
      const allItems: unknown[] = [];
      for (const s of nonNull) {
        if (Array.isArray(s)) allItems.push(...s);
      }
      const elemType = inferType(allItems, `${path}[]`, `${hint}Item`);
      let res: string;
      if (lang === "typescript") res = `${elemType}[]`;
      else if (lang === "zod") res = `z.array(${elemType})`;
      else if (lang === "go") res = `[]${elemType}`;
      else res = `List[${elemType}]`;
      return wrapNullable(res, hasNull);
    }

    // Object
    if (typeof first === "object") {
      const objSamples = nonNull.filter(
        (v): v is Record<string, unknown> =>
          typeof v === "object" && v !== null && !Array.isArray(v)
      );
      const typeName = uniqueTypeName(hint);
      buildStruct(objSamples, path, typeName);
      return wrapNullable(typeName, hasNull);
    }

    // Primitives
    const types = new Set(nonNull.map((v) => typeof v));
    if (types.size === 1) {
      const t = Array.from(types)[0];
      if (t === "string") {
        const base =
          lang === "typescript"
            ? "string"
            : lang === "zod"
            ? "z.string()"
            : lang === "go"
            ? "string"
            : "str";
        return wrapNullable(base, hasNull);
      }
      if (t === "boolean") {
        const base =
          lang === "typescript"
            ? "boolean"
            : lang === "zod"
            ? "z.boolean()"
            : lang === "go"
            ? "bool"
            : "bool";
        return wrapNullable(base, hasNull);
      }
      if (t === "number") {
        const allInts = nonNull.every((v) => Number.isInteger(v));
        const base =
          lang === "typescript"
            ? "number"
            : lang === "zod"
            ? "z.number()"
            : lang === "go"
            ? allInts
              ? "int64"
              : "float64"
            : allInts
            ? "int"
            : "float";
        return wrapNullable(base, hasNull);
      }
    }

    // Mixed primitives
    if (lang === "typescript") return wrapNullable("unknown", hasNull);
    if (lang === "zod") return wrapNullable("z.unknown()", hasNull);
    if (lang === "go") return "any";
    return wrapNullable("Any", hasNull);
  };

  const wrapNullable = (base: string, hasNull: boolean): string => {
    if (!hasNull) return base;
    if (lang === "typescript") return `${base} | null`;
    if (lang === "zod") return `${base}.nullable()`;
    if (lang === "go") return base.startsWith("[]") || base === "any" ? base : `*${base}`;
    return `Optional[${base}]`;
  };

  const buildStruct = (
    objects: Array<Record<string, unknown>>,
    basePath: string,
    typeName: string
  ) => {
    const fields = collectObjectFields(objects, basePath);
    if (lang === "typescript") {
      const lines = fields.map((f) => {
        const t = inferType(f.samples, f.path, f.key);
        const tag = isNewField(f.path) ? " // [NEW]" : "";
        return `  ${toSafeIdent(f.key)}: ${t};${tag}`;
      });
      blocks.push(`export interface ${typeName} {\n${lines.join("\n")}\n}`);
    } else if (lang === "zod") {
      const lines = fields.map((f) => {
        const t = inferType(f.samples, f.path, f.key);
        const tag = isNewField(f.path) ? " // [NEW]" : "";
        return `  ${toSafeIdent(f.key)}: ${t},${tag}`;
      });
      blocks.push(`export const ${typeName}Schema = z.object({\n${lines.join("\n")}\n});`);
    } else if (lang === "go") {
      const lines = fields.map((f) => {
        const t = inferType(f.samples, f.path, f.key);
        const goField = toPascalCase(f.key);
        const tag = isNewField(f.path) ? " // [NEW]" : "";
        return `\t${goField} ${t} \`json:"${f.key}"\`${tag}`;
      });
      blocks.push(`type ${typeName} struct {\n${lines.join("\n")}\n}`);
    } else {
      const lines = fields.map((f) => {
        const t = inferType(f.samples, f.path, f.key);
        const tag = isNewField(f.path) ? " # [NEW]" : "";
        const pyField = f.key.replace(/[^a-zA-Z0-9_]/g, "_");
        return `    ${pyField}: ${t}${tag}`;
      });
      blocks.push(
        `class ${typeName}(BaseModel):\n${lines.length ? lines.join("\n") : "    pass"}`
      );
    }
  };

  if (Array.isArray(parsed)) {
    const rootType = inferType([parsed], "", rootName);
    if (lang === "typescript") {
      blocks.push(`export type ${toPascalCase(rootName)} = ${rootType};`);
    } else if (lang === "zod") {
      blocks.push(`export const ${toPascalCase(rootName)}Schema = ${rootType};`);
    } else if (lang === "go") {
      blocks.push(`type ${toPascalCase(rootName)} ${rootType}`);
    } else {
      blocks.push(`${toPascalCase(rootName)} = ${rootType}`);
    }
  } else if (typeof parsed === "object" && parsed !== null) {
    const name = uniqueTypeName(rootName);
    buildStruct([parsed as Record<string, unknown>], "", name);
  } else {
    return `// Root value is a primitive (${typeof parsed})`;
  }

  const header =
    lang === "zod"
      ? 'import { z } from "zod";\n\n'
      : lang === "pydantic"
      ? "from typing import Any, List, Optional\nfrom pydantic import BaseModel\n\n"
      : "";

  // Reverse blocks so root type appears first for TS/Go, or keep dependency order for Zod/Pydantic
  const ordered = lang === "zod" || lang === "pydantic" ? blocks : blocks.slice().reverse();
  return header + ordered.join("\n\n");
}
