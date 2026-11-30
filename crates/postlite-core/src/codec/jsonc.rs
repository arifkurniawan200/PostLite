use std::collections::HashMap;

/// Strips `//` line comments, `/* ... */` block comments, and trailing commas
/// from JSONC text while preserving string literals (including `https://...`).
pub fn strip_jsonc(input: &str) -> String {
    let chars: Vec<char> = input.chars().collect();
    let len = chars.len();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    let mut in_string = false;
    let mut escaped = false;

    while i < len {
        let ch = chars[i];
        if in_string {
            out.push(ch);
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_string = false;
            }
            i += 1;
            continue;
        }

        if ch == '"' {
            in_string = true;
            out.push(ch);
            i += 1;
            continue;
        }

        // Line comment `//`
        if ch == '/' && i + 1 < len && chars[i + 1] == '/' {
            i += 2;
            while i < len && chars[i] != '\n' {
                i += 1;
            }
            continue;
        }

        // Block comment `/* ... */`
        if ch == '/' && i + 1 < len && chars[i + 1] == '*' {
            i += 2;
            while i + 1 < len && !(chars[i] == '*' && chars[i + 1] == '/') {
                if chars[i] == '\n' {
                    out.push('\n');
                }
                i += 1;
            }
            if i + 1 < len {
                i += 2;
            } else {
                i = len;
            }
            continue;
        }

        out.push(ch);
        i += 1;
    }

    // Remove trailing commas before `}` or `]` outside strings
    remove_trailing_commas(&out)
}

fn remove_trailing_commas(input: &str) -> String {
    let chars: Vec<char> = input.chars().collect();
    let len = chars.len();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    let mut in_string = false;
    let mut escaped = false;

    while i < len {
        let ch = chars[i];
        if in_string {
            out.push(ch);
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_string = false;
            }
            i += 1;
            continue;
        }

        if ch == '"' {
            in_string = true;
            out.push(ch);
            i += 1;
            continue;
        }

        if ch == ',' {
            let mut j = i + 1;
            while j < len && chars[j].is_whitespace() {
                j += 1;
            }
            if j < len && (chars[j] == '}' || chars[j] == ']') {
                i += 1;
                continue;
            }
        }

        out.push(ch);
        i += 1;
    }

    out
}

/// Extracts inline `// comment` annotations from active (non-commented-out) JSONC lines
/// keyed by the JSON property name (and dot-path when nested).
pub fn extract_jsonc_inline_comments(input: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let mut stack: Vec<(String, bool)> = Vec::new(); // (key_or_empty, is_array)
    let key_re = regex::Regex::new(r#"^\s*"([^"]+)"\s*:\s*(.*)$"#).unwrap();

    for raw_line in input.lines() {
        let trimmed = raw_line.trim_start();
        // Skip fully commented-out lines like `// {` or `// "email": "..."`
        if trimmed.starts_with("//") || trimmed.starts_with("/*") || trimmed.starts_with('*') {
            continue;
        }

        // Find inline `//` outside string literals
        let chars: Vec<char> = raw_line.chars().collect();
        let mut in_str = false;
        let mut esc = false;
        let mut comment_start: Option<usize> = None;
        let mut i = 0;
        while i < chars.len() {
            let c = chars[i];
            if in_str {
                if esc {
                    esc = false;
                } else if c == '\\' {
                    esc = true;
                } else if c == '"' {
                    in_str = false;
                }
            } else if c == '"' {
                in_str = true;
            } else if c == '/' && i + 1 < chars.len() && chars[i + 1] == '/' {
                comment_start = Some(i);
                break;
            }
            i += 1;
        }

        let (code_part, comment_part) = match comment_start {
            Some(idx) => {
                let code: String = chars[..idx].iter().collect();
                let comment: String = chars[idx + 2..].iter().collect();
                (code, Some(comment.trim().to_string()))
            }
            None => (raw_line.to_string(), None),
        };

        let code_trimmed = code_part.trim();
        if let Some(caps) = key_re.captures(code_trimmed) {
            let key = caps[1].to_string();
            let rest = caps[2].trim();

            let mut path_parts: Vec<String> = stack
                .iter()
                .filter_map(|(k, is_arr)| {
                    if k.is_empty() {
                        None
                    } else if *is_arr {
                        Some(format!("{k}[]"))
                    } else {
                        Some(k.clone())
                    }
                })
                .collect();
            path_parts.push(key.clone());
            let full_path = path_parts.join(".");

            if let Some(comment) = comment_part.filter(|c| !c.is_empty()) {
                out.entry(full_path).or_insert_with(|| comment.clone());
                out.entry(key.clone()).or_insert(comment);
            }

            if rest.ends_with('{') {
                stack.push((key, false));
            } else if rest.ends_with('[') {
                stack.push((key, true));
            }
        } else {
            if code_trimmed.starts_with('{') && !code_trimmed.ends_with('}') {
                stack.push((String::new(), false));
            } else if code_trimmed.starts_with('}') || code_trimmed.starts_with(']') {
                stack.pop();
            }
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_comments_and_trailing_commas_while_preserving_urls() {
        let jsonc = r#"
        // {
        //   "login_method": "email", //email or phone
        // }
        {
          "login_method": "phone", //email or phone
          "callback_url": "https://api.example.com/v1//cb", /* block */
          "pin": "123456", //Jika pake Nomor Telepon
        }
        "#;

        let clean = strip_jsonc(jsonc);
        let parsed: serde_json::Value = serde_json::from_str(&clean).expect("valid json after strip");
        assert_eq!(parsed["login_method"], "phone");
        assert_eq!(parsed["callback_url"], "https://api.example.com/v1//cb");
        assert_eq!(parsed["pin"], "123456");

        let comments = extract_jsonc_inline_comments(jsonc);
        assert_eq!(comments.get("login_method").map(String::as_str), Some("email or phone"));
        assert_eq!(comments.get("pin").map(String::as_str), Some("Jika pake Nomor Telepon"));
        assert!(!comments.contains_key("email"));
    }
}
