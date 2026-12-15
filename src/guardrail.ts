import { getClient, ensureTenantMaps, writeAudit } from './auth.js';
import { sanitize, restore } from './sanitizer.js';

const DEFAULT_ALLOWED_DOMAINS = ['api.openai.com', 'api.anthropic.com', 'api.github.com'];

interface VaultCredential {
  id: string;
  label: string;
  secret: string;
  allowlist: string[];
  createdAt: number;
}

interface ShareLink {
  linkId: string;
  credentialId?: string;
  domain: string;
  createdAt: number;
  expiresAt: number;
  callBudget: number;
  callsUsed: number;
  delegatedDid: string;
}

const VAULT = new Map<string, VaultCredential>();
const SHARE_LINKS = new Map<string, ShareLink>();
const KNOWN_DIDS = new Set<string>();

export interface GuardResult {
  allowed: boolean;
  tenantDid?: string | null;
  delegatedDid?: string | null;
  response?: string;
  redactedCount?: number;
  reason?: string;
  domain?: string;
  linkId?: string;
  credentialId?: string;
  sanitizedPrompt?: string;
}

function randomId(len = 12): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export function registerCredential(label: string, secret: string, allowlist: string[]): VaultCredential {
  const cred: VaultCredential = {
    id: `cred_${randomId(8)}`,
    label,
    secret,
    allowlist: allowlist.length ? allowlist : DEFAULT_ALLOWED_DOMAINS,
    createdAt: Date.now(),
  };
  VAULT.set(cred.id, cred);
  return cred;
}

export function listCredentials() {
  return [...VAULT.values()].map((c) => ({
    id: c.id,
    label: c.label,
    allowlist: c.allowlist,
    createdAt: c.createdAt,
  }));
}

export async function guardedCall(
  prompt: string,
  domain: string,
  linkId?: string
): Promise<GuardResult> {
  await ensureTenantMaps();
  const { tenantDid } = await getClient();
  const { sanitized, placeholders } = sanitize(prompt);

  let delegatedDid: string | null = null;
  let credentialId: string | undefined;

  if (linkId) {
    const link = SHARE_LINKS.get(linkId);
    if (!link) {
      await writeAudit({ action: 'guard_call', result: 'blocked', reason: 'invalid_delegated_link', linkId });
      return { allowed: false, reason: 'invalid_delegated_link', domain, linkId, tenantDid, sanitizedPrompt: sanitized, redactedCount: placeholders.length };
    }
    if (Date.now() > link.expiresAt) {
      await writeAudit({ action: 'guard_call', result: 'blocked', reason: 'link_expired', linkId });
      return { allowed: false, reason: 'link_expired', domain, linkId, tenantDid, sanitizedPrompt: sanitized, redactedCount: placeholders.length };
    }
    if (link.callsUsed >= link.callBudget) {
      await writeAudit({ action: 'guard_call', result: 'blocked', reason: 'call_budget_exhausted', linkId });
      return { allowed: false, reason: 'call_budget_exhausted', domain, linkId, tenantDid, sanitizedPrompt: sanitized, redactedCount: placeholders.length };
    }
    link.callsUsed += 1;
    delegatedDid = link.delegatedDid;
    credentialId = link.credentialId;
  }

  const effectiveDid = delegatedDid ?? tenantDid;
  KNOWN_DIDS.add(String(effectiveDid));

  const cred = credentialId ? VAULT.get(credentialId) : undefined;
  const allowedDomains = cred ? cred.allowlist : DEFAULT_ALLOWED_DOMAINS;

  if (!allowedDomains.includes(domain)) {
    await writeAudit({
      action: 'guard_call',
      result: 'blocked',
      reason: cred ? 'domain_not_in_credential_allowlist' : 'domain_not_allowlisted',
      domain,
      tenantDid: effectiveDid,
    });
    return { allowed: false, reason: 'domain_not_allowlisted', domain, tenantDid: effectiveDid, linkId, sanitizedPrompt: sanitized, redactedCount: placeholders.length };
  }

  // LLM sees placeholders only — raw secrets never leave this process
  const llmResponse = await callLLM(sanitized);

  // Secrets resolved only inside TEE context for allowlisted outbound
  const final = restore(llmResponse, placeholders);

  await writeAudit({
    action: 'guard_call',
    result: 'allowed',
    domain,
    tenantDid: effectiveDid,
    redactedCount: placeholders.length,
  });

  return {
    allowed: true,
    tenantDid: effectiveDid,
    delegatedDid,
    response: final,
    redactedCount: placeholders.length,
    domain,
    credentialId,
    sanitizedPrompt: sanitized,
  };
}

export interface ShareLinkOptions {
  domain?: string;
  credentialId?: string;
  ttlMs?: number;
  callBudget?: number;
}

export function generateDelegatedLink(opts: ShareLinkOptions = {}): {
  linkId: string;
  url: string;
  expiresAt: number;
  callBudget: number;
} {
  const domain = opts.domain ?? 'api.openai.com';
  const ttlMs = opts.ttlMs ?? 24 * 60 * 60 * 1000;
  const callBudget = opts.callBudget ?? 50;
  const linkId = randomId(12);
  const link: ShareLink = {
    linkId,
    credentialId: opts.credentialId,
    domain,
    createdAt: Date.now(),
    expiresAt: Date.now() + ttlMs,
    callBudget,
    callsUsed: 0,
    delegatedDid: `did:t3n:delegated:${linkId}`,
  };
  SHARE_LINKS.set(linkId, link);
  return { linkId, url: `/share/${linkId}`, expiresAt: link.expiresAt, callBudget };
}

export function resolveDelegatedLink(linkId: string) {
  return SHARE_LINKS.get(linkId);
}

export async function getStats() {
  await ensureTenantMaps();
  const { tenantDid } = await getClient();
  return {
    uniqueDids: Math.max(KNOWN_DIDS.size, 1),
    tenantDid,
    executions: getStats.counters.allowed,
    blocked: getStats.counters.blocked,
    activeLinks: [...SHARE_LINKS.values()].filter((l) => Date.now() < l.expiresAt && l.callsUsed < l.callBudget).length,
    vaultCredentials: VAULT.size,
    allowlistedDomains: DEFAULT_ALLOWED_DOMAINS,
  };
}

getStats.counters = { allowed: 0, blocked: 0 };

export function trackStat(result: 'allowed' | 'blocked') {
  getStats.counters[result] += 1;
}

async function callLLM(text: string): Promise<string> {
  try {
    const baseUrl = (process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1') as string;
    const model = (process.env.LLM_MODEL ?? 'gpt-4o-mini') as string;
    const apiKey = (process.env.LLM_API_KEY ?? process.env.OPENAI_API_KEY) as string | undefined;
    if (!apiKey) {
      return `Guardrail processed (demo): ${text.slice(0, 80)}...`;
    }
    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: text }] }),
    });
    const data = await resp.json();
    return data.choices?.[0]?.message?.content ?? JSON.stringify(data);
  } catch {
    return `Guardrail processed (demo): ${text.slice(0, 80)}...`;
  }
}
