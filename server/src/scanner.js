/**
 * Fast, local, rule-based checks. These run BEFORE Gemini and also feed it context.
 */
import { parse, walk } from "py-ast";

export const SECRET_PATTERNS = {
  "AWS access key": /AKIA[0-9A-Z]{16}/,
  "Google API key": /AIza[0-9A-Za-z_\-]{35}/,
  "GitHub token": /gh[pousr]_[A-Za-z0-9]{36,}/,
  "Private key block": /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  "JWT token": /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  "Hard-coded credential":
    /(password|passwd|pwd|secret|api[_-]?key|token)\s*[=:]\s*["'][^"'\s]{6,}["']/i,
};

// [regex, severity, title, suggestion]
export const RISKY_PATTERNS = [
  [/\beval\(/, "high", "Use of eval()", "Avoid eval; use ast.literal_eval or explicit parsing."],
  [/(?<![.\w])exec\(/, "high", "Use of exec()", "Avoid executing dynamic code."],
  [/shell\s*=\s*True/, "high", "subprocess with shell=True", "Pass an argument list and drop shell=True."],
  [/pickle\.loads?\(/, "high", "Unsafe deserialization (pickle)", "Use JSON or a safe format for untrusted data."],
  [/yaml\.load\((?!.*Loader)/, "medium", "yaml.load without safe Loader", "Use yaml.safe_load."],
  [/hashlib\.(md5|sha1)\(/, "medium", "Weak hash algorithm", "Use SHA-256+ (or bcrypt/argon2 for passwords)."],
  [/verify\s*=\s*False/, "medium", "TLS verification disabled", "Keep certificate verification enabled."],
  [/execute\(\s*f["']|execute\(["'].*["']\s*[%+]/, "high", "Possible SQL injection", "Use parameterized queries."],
  [/debug\s*=\s*True/, "low", "Debug mode enabled", "Disable debug mode outside local development."],
  [/(TODO|FIXME|HACK)\b/, "info", "Leftover TODO/FIXME marker", "Resolve or track it in an issue."],
];

export function finding(category, severity, line, title, detail = "", suggestion = "") {
  return {
    source: "static",
    category,
    severity,
    line,
    title,
    detail,
    suggestion,
  };
}

export function scanSecrets(code) {
  const out = [];
  const lines = code.split(/\r\n|\r|\n/);
  for (let idx = 0; idx < lines.length; idx++) {
    const i = idx + 1;
    const text = lines[idx];
    for (const [name, pat] of Object.entries(SECRET_PATTERNS)) {
      if (pat.test(text)) {
        out.push(
          finding(
            "secret_leak",
            "critical",
            i,
            `${name} found`,
            "A credential-like value is hard-coded in source.",
            "Move it to an environment variable or a secrets manager and rotate it."
          )
        );
      }
    }
  }
  return out;
}

/**
 * Mask secrets so they are never sent to the LLM.
 */
export function redact(code) {
  let result = code;
  for (const [name, pat] of Object.entries(SECRET_PATTERNS)) {
    const flags = pat.flags.includes("g") ? pat.flags : `${pat.flags}g`;
    const globalPat = new RegExp(pat.source, flags);
    if (name === "Hard-coded credential") {
      result = result.replace(globalPat, '$1 = "[REDACTED_SECRET]"');
    } else {
      result = result.replace(globalPat, "[REDACTED_SECRET]");
    }
  }
  return result;
}

export function scanRisky(code) {
  const out = [];
  const lines = code.split(/\r\n|\r|\n/);
  for (let idx = 0; idx < lines.length; idx++) {
    const i = idx + 1;
    const text = lines[idx];
    for (const [pat, sev, title, fix] of RISKY_PATTERNS) {
      if (pat.test(text)) {
        const cat = sev === "info" ? "quality" : "vulnerability";
        out.push(finding(cat, sev, i, title, text.trim().slice(0, 120), fix));
      }
    }
  }
  return out;
}

/**
 * AST checks: unused imports, uncalled top-level functions, very long functions.
 */
export function scanPython(code) {
  let tree;
  try {
    tree = parse(code);
  } catch (e) {
    return [
      finding(
        "quality",
        "medium",
        e?.lineno ?? null,
        "Syntax error",
        e?.message || String(e),
        "Fix the syntax error."
      ),
    ];
  }

  const out = [];
  const used = new Set();

  for (const n of walk(tree)) {
    if (n.nodeType === "Name" && n.id) {
      used.add(n.id);
    }
  }

  for (const n of walk(tree)) {
    if (n.nodeType === "Import" || n.nodeType === "ImportFrom") {
      for (const a of n.names || []) {
        const name = (a.asname || a.name).split(".")[0];
        if (name !== "*" && !used.has(name)) {
          out.push(
            finding(
              "unused_code",
              "low",
              n.lineno,
              `Unused import '${name}'`,
              "Imported but never referenced.",
              "Remove the import."
            )
          );
        }
      }
    }
  }

  for (const n of tree.body || []) {
    if (n.nodeType === "FunctionDef" || n.nodeType === "AsyncFunctionDef") {
      if (
        !used.has(n.name) &&
        n.name !== "main" &&
        (!n.decorator_list || n.decorator_list.length === 0) &&
        !n.name.startsWith("__")
      ) {
        out.push(
          finding(
            "unused_code",
            "low",
            n.lineno,
            `Function '${n.name}' is never called`,
            "No references found in this file.",
            "Remove it if it is truly dead code."
          )
        );
      }
      const length = (n.end_lineno || n.lineno) - n.lineno + 1;
      if (length > 50) {
        out.push(
          finding(
            "quality",
            "low",
            n.lineno,
            `Long function '${n.name}' (${length} lines)`,
            "",
            "Split into smaller functions."
          )
        );
      }
    }
  }

  return out;
}

export function runAll(code, filename = "") {
  let results = [...scanSecrets(code), ...scanRisky(code)];
  if (filename.endsWith(".py") || !filename) {
    results = results.concat(scanPython(code));
  }
  return results;
}
