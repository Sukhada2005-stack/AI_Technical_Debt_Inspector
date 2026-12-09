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
