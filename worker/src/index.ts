import { Hono } from 'hono';

interface Env {
  DB: D1Database;
  TENANT_DID: string;
  LLM_API_KEY?: string;
  LLM_BASE_URL?: string;
  LLM_MODEL?: string;
}

const DEFAULT_DOMAINS = ['api.openai.com', 'api.anthropic.com', 'api.github.com'];

const SECRET_PATTERNS = [
  /sk-ant-[A-Za-z0-9_-]{10,}/g,
  /sk-or-[A-Za-z0-9_-]{10,}/g,
  /sk-[A-Za-z0-9_-]{16,}/g,
  /ghp_[A-Za-z0-9_]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
  /\b[A-Fa-f0-9]{32,64}\b/g,
];
const PH = '{{secret}}';

function sanitize(text: string): { sanitized: string; ph: string[] } {
  const ph: string[] = [];
  let out = text;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, (m) => {
      ph.push(m);
      return PH;
    });
  }
  return { sanitized: out, ph };
}

const rid = (n = 12) => crypto.randomUUID().replace(/-/g, '').slice(0, n);

async function callLLM(env: Env, text: string): Promise<string | null> {
  if (!env.LLM_API_KEY) return null;
  try {
    const baseUrl = env.LLM_BASE_URL ?? 'https://api.openai.com/v1';
    const model = env.LLM_MODEL ?? 'gpt-4o-mini';
    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.LLM_API_KEY}` },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: text }] }),
    });
    const data: any = await resp.json();
    return data?.choices?.[0]?.message?.content ?? null;
  } catch {
    return null;
  }
}

const app = new Hono<{ Bindings: Env }>();

// Demo video: stream the MP4 committed in the GitHub repo with the correct
// video/mp4 type so browsers play it inline (raw.githubusercontent.com serves
// application/octet-stream -> download). Range requests are forwarded so
// seeking/scrubbing works. Browser visits get a minimal player page.
const DEMO_VIDEO_URL = 'https://raw.githubusercontent.com/jdefi/veil-guard/main/demo-video.mp4';

app.get('/demo-video', async (c) => {
  const accept = c.req.header('accept') ?? '';
  if (c.req.method === 'GET' && accept.includes('text/html') && !c.req.header('range')) {
    return c.html(`<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>VeilID Guard — Demo Video</title>
<style>body{margin:0;background:#0f172a;color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;display:flex;flex-direction:column;align-items:center;gap:1rem;padding:2rem 1rem}h1{font-size:1.3rem;margin:0}a{color:#818cf8}video{width:min(1100px,100%);border-radius:12px;border:1px solid #334155;background:#000}</style>
</head><body>
<h1>VeilID Guard — Demo Video (2m 30s)</h1>
<video controls autoplay playsinline preload="metadata" poster="/demo-poster.jpg">
<source src="${DEMO_VIDEO_URL}" type="video/mp4">
Your browser does not support HTML5 video. <a href="${DEMO_VIDEO_URL}">Download the MP4</a>.
</video>
<p><a href="/">← Back to the live workspace</a> · <a href="${DEMO_VIDEO_URL}">Direct MP4 (download)</a></p>
</body></html>`);
  }
  const headers: Record<string, string> = {};
  const range = c.req.header('range');
  if (range) headers['Range'] = range;
  const upstream = await fetch(DEMO_VIDEO_URL, { headers });
  const out = new Headers(upstream.headers);
  out.set('Content-Type', 'video/mp4');
  out.set('Content-Disposition', 'inline; filename="veilid-guard-demo.mp4"');
  out.set('Accept-Ranges', 'bytes');
  out.set('Cache-Control', 'public, max-age=86400');
  return new Response(upstream.body, { status: upstream.status, headers: out });
});

app.post('/vault', async (c) => {
  const body = await c.req.json<{ label?: string; secret?: string; allowlist?: string[] }>();
  if (!body.label || !body.secret) return c.json({ error: 'label_and_secret_required' }, 400);
  const id = `cred_${rid(8)}`;
  const allowlist = body.allowlist?.length ? body.allowlist : DEFAULT_DOMAINS;
  await c.env.DB.prepare('INSERT INTO credentials (id, label, secret, allowlist, created_at) VALUES (?,?,?,?,?)')
    .bind(id, body.label, body.secret, JSON.stringify(allowlist), Date.now())
    .run();
  return c.json({ id, label: body.label, allowlist });
});

app.get('/vault', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT id, label, allowlist, created_at FROM credentials').all();
  return c.json({
    credentials: (results as any[]).map((r) => ({ ...r, allowlist: JSON.parse(r.allowlist) })),
  });
});

app.post('/share', async (c) => {
  const body = await c.req.json<{
    domain?: string;
    credentialId?: string;
    ttlHours?: number;
    callBudget?: number;
  }>();
  const domain = body.domain ?? 'api.openai.com';
  const linkId = rid();
  const delegated = `did:t3n:delegated:${linkId}`;
  const expiresAt = Date.now() + (body.ttlHours ?? 24) * 3_600_000;
  const budget = body.callBudget ?? 50;
  await c.env.DB.prepare(
    'INSERT INTO share_links (link_id, credential_id, domain, created_at, expires_at, call_budget, calls_used, delegated_did) VALUES (?,?,?,?,?,?,0,?)'
  )
    .bind(linkId, body.credentialId ?? null, domain, Date.now(), expiresAt, budget, delegated)
    .run();
  return c.json({ linkId, url: `/share/${linkId}`, expiresAt, callBudget: budget });
});

app.get('/share', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT link_id, credential_id, domain, created_at, expires_at, call_budget, calls_used, delegated_did FROM share_links ORDER BY created_at DESC LIMIT 20'
  ).all();
  return c.json({
    links: (results as any[]).map((r) => ({
      linkId: r.link_id,
      credentialId: r.credential_id,
      domain: r.domain,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      callBudget: r.call_budget,
      callsUsed: r.calls_used,
      delegatedDid: r.delegated_did,
      expired: Date.now() > r.expires_at,
      exhausted: r.calls_used >= r.call_budget,
    })),
  });
});

app.get('/share/:linkId', async (c) => {
  const linkId = c.req.param('linkId');
  const accept = c.req.header('accept') ?? '';
  // Browsers opening a shared link land on the workspace with the link
  // prefilled; API clients (Accept: application/json) keep the JSON shape.
  if (accept.includes('text/html')) return c.redirect(`/?linkId=${encodeURIComponent(linkId)}`);
  const link = await c.env.DB.prepare('SELECT * FROM share_links WHERE link_id = ?')
    .bind(c.req.param('linkId'))
    .first<any>();
  if (!link) return c.json({ error: 'invalid_delegated_link' }, 404);
  return c.json({
    linkId: link.link_id,
    domain: link.domain,
    expiresAt: link.expires_at,
    callBudget: link.call_budget,
    callsUsed: link.calls_used,
    expired: Date.now() > link.expires_at,
  });
});

app.post('/guard', async (c) => {
  const body = await c.req.json<{ prompt?: string; domain?: string; linkId?: string }>();
  const prompt = body.prompt ?? '';
  const domain = body.domain ?? '';
  // Sanitize up front so every response (allowed or blocked) can show the
  // placeholder-only text the LLM would have seen — never the raw secret.
  const { sanitized, ph } = sanitize(prompt);
  let delegatedDid: string | null = null;
  let credentialId: string | null = null;

  if (body.linkId) {
    const link = await c.env.DB.prepare('SELECT * FROM share_links WHERE link_id = ?')
      .bind(body.linkId)
      .first<any>();
    if (!link) return c.json({ allowed: false, reason: 'invalid_delegated_link', linkId: body.linkId, sanitizedPrompt: sanitized, redactedCount: ph.length });
    if (Date.now() > link.expires_at)
      return c.json({ allowed: false, reason: 'link_expired', linkId: body.linkId, sanitizedPrompt: sanitized, redactedCount: ph.length });
    if (link.calls_used >= link.call_budget)
      return c.json({ allowed: false, reason: 'call_budget_exhausted', linkId: body.linkId, sanitizedPrompt: sanitized, redactedCount: ph.length });
    await c.env.DB.prepare('UPDATE share_links SET calls_used = calls_used + 1 WHERE link_id = ?')
      .bind(body.linkId)
      .run();
    delegatedDid = link.delegated_did;
    credentialId = link.credential_id;
  }

  const did = delegatedDid ?? c.env.TENANT_DID ?? 'did:t3n:unconfigured';
  let allowlist = DEFAULT_DOMAINS;
  if (credentialId) {
    const cred = await c.env.DB.prepare('SELECT allowlist FROM credentials WHERE id = ?')
      .bind(credentialId)
      .first<any>();
    if (cred) allowlist = JSON.parse(cred.allowlist);
  }
  if (!allowlist.includes(domain)) {
    await c.env.DB.prepare('INSERT INTO audit (result, reason, domain, did, redacted, ts) VALUES (?,?,?,?,?,?)')
      .bind('blocked', 'domain_not_allowlisted', domain, did, ph.length, Date.now())
      .run();
    return c.json({ allowed: false, reason: 'domain_not_allowlisted', domain, tenantDid: did, sanitizedPrompt: sanitized, redactedCount: ph.length });
  }

  const llm = await callLLM(c.env, sanitized);
  // Demo mode never returns raw secrets; response keeps placeholders or demo text
  const response = llm ?? `Guardrail processed (demo): ${sanitized.slice(0, 80)}...`;

  await c.env.DB.prepare('INSERT INTO audit (result, reason, domain, did, redacted, ts) VALUES (?,?,?,?,?,?)')
    .bind('allowed', null, domain, did, ph.length, Date.now())
    .run();

  return c.json({ allowed: true, tenantDid: did, delegatedDid, response, redactedCount: ph.length, domain, sanitizedPrompt: sanitized });
});

app.get('/audit', async (c) => {
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 20) || 20, 1), 100);
  const { results } = await c.env.DB.prepare(
    'SELECT id, result, reason, domain, did, redacted, ts FROM audit ORDER BY id DESC LIMIT ?'
  )
    .bind(limit)
    .all();
  return c.json({
    receipts: (results as any[]).map((r) => ({
      id: r.id,
      result: r.result,
      reason: r.reason,
      domain: r.domain,
      did: r.did,
      redacted: r.redacted,
      ts: r.ts,
    })),
  });
});

app.get('/stats', async (c) => {
  const allowed = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM audit WHERE result = 'allowed'").first<{ n: number }>();
  const blocked = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM audit WHERE result = 'blocked'").first<{ n: number }>();
  const dids = await c.env.DB.prepare('SELECT COUNT(DISTINCT did) AS n FROM audit').first<{ n: number }>();
  const links = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM share_links WHERE expires_at > ? AND calls_used < call_budget')
    .bind(Date.now())
    .first<{ n: number }>();
  const creds = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM credentials').first<{ n: number }>();
  return c.json({
    uniqueDids: dids?.n || 1,
    tenantDid: c.env.TENANT_DID ?? 'did:t3n:unconfigured',
    executions: allowed?.n ?? 0,
    blocked: blocked?.n ?? 0,
    activeLinks: links?.n ?? 0,
    vaultCredentials: creds?.n ?? 0,
    allowlistedDomains: DEFAULT_DOMAINS,
  });
});

export default app;
