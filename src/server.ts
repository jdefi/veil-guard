import { createServer, IncomingMessage, ServerResponse } from 'http';
import {
  guardedCall,
  generateDelegatedLink,
  resolveDelegatedLink,
  getStats,
  registerCredential,
  listCredentials,
  trackStat,
} from './guardrail.js';

const PORT = Number(process.env.PORT ?? 3000);
// Public frontend lives ONLY on the Cloudflare Worker (static assets in
// worker/public/). This SnapDeploy container is the stateless T3-SDK
// bridge API only — it must not serve its own copy of the UI.
const FRONTEND_URL = process.env.FRONTEND_URL ?? 'https://veil-guard-worker.nobtx-io.workers.dev/';

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk: string | Buffer) => { body += chunk; });
    req.on('end', () => resolve(body));
  });
}

const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url ?? '', `http://localhost:${PORT}`);
  const pathName = url.pathname;

  try {
    // API-only bridge: root/health describe the bridge and point at the
    // Worker-hosted frontend (also used for SnapDeploy health checks).
    if (req.method === 'GET' && (pathName === '/' || pathName === '/health')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        service: 'veil-guard-t3-bridge',
        status: 'ok',
        frontend: FRONTEND_URL,
        endpoints: ['POST /vault', 'GET /vault', 'POST /guard', 'POST /share', 'GET /share/:id', 'GET /stats'],
      }));
      return;
    }

    if (req.method === 'POST' && pathName === '/vault') {
      const body = await readBody(req);
      const { label, secret, allowlist } = JSON.parse(body || '{}');
      if (!label || !secret) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: 'label_and_secret_required' }));
        return;
      }
      const cred = registerCredential(
        String(label),
        String(secret),
        Array.isArray(allowlist) ? allowlist.map(String) : []
      );
      await trackAfterRegistration();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ id: cred.id, label: cred.label, allowlist: cred.allowlist }));
      return;
    }

    if (req.method === 'GET' && pathName === '/vault') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ credentials: listCredentials() }));
      return;
    }

    if (req.method === 'POST' && pathName === '/guard') {
      const body = await readBody(req);
      const { prompt, domain, linkId } = JSON.parse(body || '{}');
      const result = await guardedCall(String(prompt ?? ''), String(domain ?? ''), linkId ? String(linkId) : undefined);
      trackStat(result.allowed ? 'allowed' : 'blocked');
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(result));
      return;
    }

    if (req.method === 'POST' && pathName === '/share') {
      const body = await readBody(req);
      const { domain, credentialId, ttlHours, callBudget } = JSON.parse(body || '{}');
      const link = generateDelegatedLink({
        domain: domain ? String(domain) : 'api.openai.com',
        credentialId: credentialId ? String(credentialId) : undefined,
        ttlMs: ttlHours ? Number(ttlHours) * 60 * 60 * 1000 : undefined,
        callBudget: callBudget ? Number(callBudget) : undefined,
      });
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(link));
      return;
    }

    if (req.method === 'GET' && pathName.startsWith('/share/')) {
      const linkId = pathName.slice('/share/'.length);
      const link = resolveDelegatedLink(linkId);
      if (!link) {
        res.writeHead(404);
        res.end(JSON.stringify({ error: 'invalid_delegated_link' }));
        return;
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        linkId: link.linkId,
        domain: link.domain,
        expiresAt: link.expiresAt,
        callBudget: link.callBudget,
        callsUsed: link.callsUsed,
        expired: Date.now() > link.expiresAt,
      }));
      return;
    }

    if (req.method === 'GET' && pathName === '/stats') {
      const stats = await getStats();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(stats));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
  } catch (err) {
    if (res.headersSent) return;
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'internal_error', message: err instanceof Error ? err.message : String(err) }));
  }
});

async function trackAfterRegistration() {
  // keep stats counters consistent for vault registrations (no-op hook point)
}

server.listen(PORT, () => {
  console.log(`VeilID Guard demo listening on :${PORT}`);
});
