// Order matters: specific prefixes first so the generic sk- pattern does not
// partially consume them (hyphenated keys such as sk-proj-… must match whole).
const SECRET_PATTERNS = [
  /sk-ant-[A-Za-z0-9_-]{10,}/g,      // Anthropic keys
  /sk-or-[A-Za-z0-9_-]{10,}/g,       // OpenRouter keys
  /sk-[A-Za-z0-9_-]{16,}/g,          // OpenAI-style keys (sk-…, sk-proj-…)
  /ghp_[A-Za-z0-9_]{20,}/g,          // GitHub classic PATs
  /github_pat_[A-Za-z0-9_]{20,}/g,   // GitHub fine-grained PATs
  /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, // JWTs
  /\b[A-Fa-f0-9]{32,64}\b/g,         // raw hex secrets
];

const PLACEHOLDER = '{{secret}}';

export function sanitize(text: string): { sanitized: string; placeholders: string[] } {
  const placeholders: string[] = [];
  let sanitized = text;
  for (const re of SECRET_PATTERNS) {
    sanitized = sanitized.replace(re, (m) => {
      placeholders.push(m);
      return PLACEHOLDER;
    });
  }
  return { sanitized, placeholders };
}

export function restore(text: string, placeholders: string[]): string {
  let out = text;
  let i = 0;
  out = out.replace(new RegExp(PLACEHOLDER, 'g'), () => placeholders[i++] ?? PLACEHOLDER);
  return out;
}
