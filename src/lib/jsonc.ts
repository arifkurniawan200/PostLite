// Strips `//` line comments, block comments, and trailing commas
// from JSONC text while preserving string literals (e.g., `https://...`).
export function stripJsonc(input: string): string {
  const len = input.length;
  let out = "";
  let i = 0;
  let inString = false;
  let escaped = false;

  while (i < len) {
    const ch = input[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "/" && i + 1 < len && input[i + 1] === "/") {
      i += 2;
      while (i < len && input[i] !== "\n") {
        i += 1;
      }
      continue;
    }

    if (ch === "/" && i + 1 < len && input[i + 1] === "*") {
      i += 2;
      while (i + 1 < len && !(input[i] === "*" && input[i + 1] === "/")) {
        if (input[i] === "\n") out += "\n";
        i += 1;
      }
      i = i + 1 < len ? i + 2 : len;
      continue;
    }

    out += ch;
    i += 1;
  }

  return removeTrailingCommas(out);
}

function removeTrailingCommas(input: string): string {
  const len = input.length;
  let out = "";
  let i = 0;
  let inString = false;
  let escaped = false;

  while (i < len) {
    const ch = input[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === ",") {
      let j = i + 1;
      while (j < len && /\s/.test(input[j])) {
        j += 1;
      }
      if (j < len && (input[j] === "}" || input[j] === "]")) {
        i += 1;
        continue;
      }
    }

    out += ch;
    i += 1;
  }
  return out;
}
