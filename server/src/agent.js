/**
 * Gemini-powered review agent.
 */
import { GoogleGenAI } from "@google/genai";

export const SYSTEM_PROMPT = `You are a senior code reviewer and refactoring agent.
Review the given source file and return ONLY JSON with this exact shape:
{
  "summary": "2-3 sentence overview of the file",
  "quality_score": <integer 0-100>,
  "findings": [
    {"category": "unused_code|out_of_scope|vulnerability|quality|secret_leak",
     "severity": "critical|high|medium|low|info",
     "line": <integer or null>,
     "title": "short title",
     "detail": "what is wrong",
     "suggestion": "how to fix"}
  ],
  "cleaned_code": "the full cleaned file"
}
Rules:
- unused_code: unused imports, variables, functions, commented-out code, unreachable code.
- out_of_scope: code that does not belong to the file's main purpose (debug helpers, unrelated utilities, experiments).
- vulnerability: injection, unsafe deserialization, weak crypto, missing validation, insecure defaults, etc.
- quality: naming, duplication, complexity, missing error handling, missing docstrings.
- secret_leak: hard-coded credentials, tokens, personal data, internal URLs. Values shown as [REDACTED_SECRET] were masked before sending; keep them as an environment-variable lookup in cleaned_code.
- cleaned_code must keep the file's behavior, remove dead/out-of-scope code, and fix simple security issues. Do not invent new features.
- Do not repeat findings listed under 'Already detected by static scan' unless you add new information.
`;

export async function analyze(code, filename, staticFindings) {
  const client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";

  const hints =
    staticFindings.map((f) => `- line ${f.line}: ${f.title}`).join("\n") ||
    "none";

  const prompt =
    `File name: ${filename || "unknown"}\n\n` +
    `Already detected by static scan:\n${hints}\n\n` +
    `Source code:\n\`\`\`\n${code}\n\`\`\``;

  const resp = await client.models.generateContent({
    model,
    contents: prompt,
    config: {
      systemInstruction: SYSTEM_PROMPT,
      responseMimeType: "application/json",
      temperature: 0.2,
    },
  });

  const data = JSON.parse(resp.text);
  for (const f of data.findings || []) {
    f.source = "gemini";
  }
  return data;
}

export const CONTRACT_SAFE_SYSTEM_PROMPT = `You are a senior principal engineer and contract-safe refactoring agent.
Analyze the given source file along with static scan findings, its cross-module caller/contract context, and any Pull Request context provided, and return ONLY JSON with this exact shape:
{
  "cohort": "short 2-3 word architectural area e.g. Backend Security / Auth Routes / UI Components",
  "summary": "2-3 engaging, crystal-clear sentences summarizing what this file/change does, any technical debt or risk found, and the key fix",
  "layman_summary": "2-3 friendly, jargon-free sentences written so a non-specialist easily understands what the problem is, a concrete real-world scenario of how it could fail, and how fixing it keeps the app safe",
  "key_changes": "1-2 clear, punchy sentences highlighting the most important refactoring changes needed in this file",
  "quality_score": <integer 0-100>,
  "findings": [
    {
      "category": "unused_code|out_of_scope|vulnerability|quality|secret_leak|breaking_risk",
      "severity": "critical|high|medium|low|info",
      "line": <integer or null>,
      "title": "short readable title",
      "detail": "Clear, structured explanation covering: (1) What is happening in the code, (2) Why it causes a bug, security hole, duplication, or non-functionality, and (3) Concrete edge-case examples where it breaks.",
      "suggestion": "Practical step-by-step fix recommendation"
    }
  ],
  "cleaned_code": "the complete refactored file keeping the exact formatting and behavior of unaffected parts",
  "replacement_explanation": "Clear bullet-style summary explaining what changed in the suggested replacement code and why it resolves the issue safely without side effects.",
  "agent_prompt": "A sharp, ready-to-paste, multi-sentence instruction prompt for an AI Coding Agent citing exact file path, line numbers, root cause, desired secure fix, and caller compatibility constraints.",
  "compatibility_notes": "Explain cleanly how externally imported symbols and caller signatures were preserved (or flag any unavoidable breaking_risk)."
}
Rules:
1. CONTRACT PRESERVATION IS MANDATORY: Never rename, delete, or change parameter order/return shape of any exported symbol consumed by dependent modules listed in External Contract Context. Keep unrelated modules 100% compatible without requiring edits outside this file.
2. When Pull Request Context is provided (title, description, patch), tailor your review to evaluate whether the PR cleanly fulfills its stated intent without introducing subtle bugs, regressions, security leaks, or duplicated logic.
3. Refactor strictly internally: eliminate dead/unused code, fix vulnerabilities (SQLi, eval, shell injection, weak crypto, unsafe deserialization), resolve duplication, add missing input validation/error handling, and replace [REDACTED_SECRET] with environment variable lookups.
4. Preserve existing functionality cleanly; keep "cleaned_code" directly runnable and complete (no ellipses or truncated blocks).
5. Write clearly and engagingly—avoid robotic boilerplate; explain issues as a helpful senior reviewer mentoring a teammate.`;

/**
 * Stage 3: Contract-preserving AI comprehension, critique, prompt generation & refactoring.
 * Supports both branch-level repository reviews and Pull Request reviews (with optional prContext).
 */
export async function analyzeWithContractContext(
  code,
  filename,
  staticFindings = [],
  contractContext = {},
  prContext = null
) {
  const client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const primaryModel = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const candidateModels = Array.from(
    new Set([primaryModel, "gemini-3.5-flash-lite", "gemini-3.8-flash"].filter(Boolean))
  );

  const hints =
    staticFindings.map((f) => `- line ${f.line ?? "?"} [${f.severity}]: ${f.title}${f.detail ? ` (${f.detail})` : ""}`).join("\n") ||
    "none";

  const exportsList = (contractContext?.exportedSymbols || []).join(", ") || "none detected";
  const importsList = (contractContext?.importedModules || []).join(", ") || "none detected";
  const callerSnippets = (contractContext?.dependentCallers || [])
    .slice(0, 6)
    .map((c) => `- ${c.callerPath}: ${c.usageSnippet}`)
    .join("\n") || "no external callers detected within scanned files";

  const prSection = prContext
    ? `Pull Request Context (IMPORTANT — review changes in light of this PR description and diff):\n` +
      `- PR #${prContext.number}: ${prContext.title || "Untitled"}\n` +
      `- Branches: ${prContext.headBranch || "?"} -> ${prContext.baseBranch || "?"}\n` +
      `- PR Description / Author Context:\n${(prContext.fullDescription || "No description provided.").slice(0, 2000)}\n` +
      (prContext.patch ? `- PR Patch Snippet for this file:\n\`\`\`diff\n${prContext.patch.slice(0, 2500)}\n\`\`\`\n\n` : "\n")
    : "";

  const prompt =
    `File path: ${filename || "unknown"}\n\n` +
    prSection +
    `Already detected by Stage 1 static scan:\n${hints}\n\n` +
    `Stage 2 External Contract Context (DO NOT break these callers or exports):\n` +
    `- Exported symbols from this file: ${exportsList}\n` +
    `- Modules this file imports: ${importsList}\n` +
    `- Dependent sibling files importing/using this file:\n${callerSnippets}\n\n` +
    `Source code (redacted):\n\`\`\`\n${code}\n\`\`\``;

  let lastErr = null;
  for (const model of candidateModels) {
    try {
      const resp = await Promise.race([
        client.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction: CONTRACT_SAFE_SYSTEM_PROMPT,
            responseMimeType: "application/json",
            temperature: 0.2,
          },
        }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Model ${model} timed out after 25s`)), 25000)
        ),
      ]);

      const rawText = String(resp.text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      const data = JSON.parse(rawText);
      for (const f of data.findings || []) {
        f.source = "gemini";
      }
      data.modelUsed = model;
      return data;
    } catch (err) {
      lastErr = err;
      console.warn(`[Agent Fallback] Model ${model} failed on ${filename}:`, err.message);
    }
  }

  throw lastErr || new Error("All Gemini candidate models failed.");
}
