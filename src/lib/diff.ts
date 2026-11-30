export type DiffKind = "missing_key" | "extra_key" | "type_mismatch" | "value_changed";

export interface JsonDiffEntry {
  path: string;
  kind: DiffKind;
  expected: string;
  actual: string;
}

function typeOfVal(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v;
}

function formatVal(v: unknown): string {
  if (v === undefined) return "<missing>";
  if (typeof v === "object" && v !== null) return JSON.stringify(v);
  return JSON.stringify(v);
}

export function diffJsonStrings(
  expectedRaw: string,
  actualRaw: string
): { entries: JsonDiffEntry[]; parseError: string | null } {
  let exp: unknown;
  let act: unknown;
  try {
    exp = JSON.parse(expectedRaw || "null");
    act = JSON.parse(actualRaw || "null");
  } catch (e) {
    return { entries: [], parseError: (e as Error).message };
  }

  const entries: JsonDiffEntry[] = [];

  const walk = (eVal: unknown, aVal: unknown, path: string) => {
    const eType = typeOfVal(eVal);
    const aType = typeOfVal(aVal);
    if (eType !== aType) {
      entries.push({
        path: path || "$",
        kind: "type_mismatch",
        expected: `${eType} (${formatVal(eVal)})`,
        actual: `${aType} (${formatVal(aVal)})`,
      });
      return;
    }

    if (eType === "object" && eVal !== null && aVal !== null) {
      const eObj = eVal as Record<string, unknown>;
      const aObj = aVal as Record<string, unknown>;
      const keys = new Set([...Object.keys(eObj), ...Object.keys(aObj)]);
      for (const k of keys) {
        const nextPath = path ? `${path}.${k}` : k;
        if (!(k in eObj)) {
          entries.push({
            path: nextPath,
            kind: "extra_key",
            expected: "<missing>",
            actual: formatVal(aObj[k]),
          });
        } else if (!(k in aObj)) {
          entries.push({
            path: nextPath,
            kind: "missing_key",
            expected: formatVal(eObj[k]),
            actual: "<missing>",
          });
        } else {
          walk(eObj[k], aObj[k], nextPath);
        }
      }
      return;
    }

    if (eType === "array" && Array.isArray(eVal) && Array.isArray(aVal)) {
      const maxLen = Math.max(eVal.length, aVal.length);
      for (let i = 0; i < Math.min(maxLen, 50); i++) {
        const nextPath = `${path}[${i}]`;
        if (i >= eVal.length) {
          entries.push({
            path: nextPath,
            kind: "extra_key",
            expected: "<missing>",
            actual: formatVal(aVal[i]),
          });
        } else if (i >= aVal.length) {
          entries.push({
            path: nextPath,
            kind: "missing_key",
            expected: formatVal(eVal[i]),
            actual: "<missing>",
          });
        } else {
          walk(eVal[i], aVal[i], nextPath);
        }
      }
      return;
    }

    if (eVal !== aVal) {
      entries.push({
        path: path || "$",
        kind: "value_changed",
        expected: formatVal(eVal),
        actual: formatVal(aVal),
      });
    }
  };

  walk(exp, act, "");
  return { entries, parseError: null };
}
