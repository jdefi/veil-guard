const API = location.origin;

async function fetchJSON(path, opts = {}) {
  const res = await fetch(`${API}${path}`, {
    headers: { 'Content-Type': 'application/json', ...opts.headers },
    ...opts,
  });
  return res.json();
}

function box(id, ok, text) {
  const el = document.getElementById(id);
  el.className = `result ${ok ? 'allowed' : 'blocked'}`;
  el.textContent = text;
}

async function loadStats() {
  try {
    const s = await fetchJSON('/stats');
    document.getElementById('stat-uniquedids').textContent = s.uniqueDids ?? '-';
    document.getElementById('stat-executions').textContent = s.executions ?? '-';
    document.getElementById('stat-blocked').textContent = s.blocked ?? '-';
    document.getElementById('stat-links').textContent = s.activeLinks ?? '-';
    document.getElementById('stat-creds').textContent = s.vaultCredentials ?? '-';
    document.getElementById('stat-tenant').textContent = (s.tenantDid ?? '-').slice(0, 20) + '...';
  } catch (e) {
    console.error('stats load failed', e);
  }
}

async function registerCred() {
  const label = document.getElementById('vault-label').value.trim();
  const secret = document.getElementById('vault-secret').value.trim();
  const allowlist = document.getElementById('vault-allowlist').value
    .split(',')
    .map((d) => d.trim())
    .filter(Boolean);
  if (!label || !secret) return box('vault-result', false, 'Label and secret are required.');
  try {
    const cred = await fetchJSON('/vault', {
      method: 'POST',
      body: JSON.stringify({ label, secret, allowlist }),
    });
    box('vault-result', true, `Registered ${cred.label}\nCredential ID: ${cred.id}\nAllowlist: ${cred.allowlist.join(', ')}`);
    document.getElementById('vault-secret').value = '';
    loadStats();
  } catch (e) {
    box('vault-result', false, 'Error: ' + (e.message ?? String(e)));
  }
}

async function runGuard() {
  const btn = document.getElementById('btn-guard');
  const prompt = document.getElementById('prompt').value;
  const domain = document.getElementById('domain').value;
  const linkId = document.getElementById('link-id').value.trim();
  if (!prompt.trim()) return box('guard-result', false, 'Enter a prompt.');
  btn.disabled = true;
  btn.textContent = 'Processing...';
  try {
    const result = await fetchJSON('/guard', {
      method: 'POST',
      body: JSON.stringify({ prompt, domain, linkId: linkId || undefined }),
    });
    const badge = result.allowed ? 'ALLOWED' : 'BLOCKED';
    let text = `${badge}\nTenant DID: ${result.tenantDid ?? '-'}\n`;
    if (result.delegatedDid) text += `Delegated DID: ${result.delegatedDid}\n`;
    if (result.redactedCount !== undefined) text += `Secrets Redacted: ${result.redactedCount}\n`;
    if (result.reason) text += `Reason: ${result.reason}\n`;
    if (result.domain) text += `Domain: ${result.domain}\n`;
    if (result.response) text += `Response:\n${result.response}\n`;
    box('guard-result', result.allowed, text);
  } catch (e) {
    box('guard-result', false, 'Error: ' + (e.message ?? String(e)));
  } finally {
    btn.disabled = false;
    btn.textContent = 'Run Guarded Prompt';
  }
}

async function createShare() {
  const domain = document.getElementById('share-domain').value;
  const credentialId = document.getElementById('share-cred').value.trim();
  const callBudget = Number(document.getElementById('share-budget').value) || undefined;
  try {
    const link = await fetchJSON('/share', {
      method: 'POST',
      body: JSON.stringify({ domain, credentialId: credentialId || undefined, callBudget }),
    });
    const fullUrl = `${API}/share/${link.linkId}`;
    document.getElementById('share-url').value = fullUrl;
    document.getElementById('share-result').style.display = 'flex';
    document.getElementById('share-note').innerHTML =
      `Link ID: <span class="link-id">${link.linkId}</span> — expires ${new Date(link.expiresAt).toLocaleString()} · budget ${link.callBudget} calls. Recipients authenticate under their own unique DID.`;
    loadStats();
  } catch (e) {
    alert('Failed to generate link: ' + e.message);
  }
}

document.getElementById('btn-copy').addEventListener('click', async () => {
  const input = document.getElementById('share-url');
  await navigator.clipboard.writeText(input.value);
  const btn = document.getElementById('btn-copy');
  const old = btn.textContent;
  btn.textContent = 'Copied!';
  setTimeout(() => { btn.textContent = old; }, 1500);
});

document.getElementById('btn-vault').addEventListener('click', registerCred);
document.getElementById('btn-guard').addEventListener('click', runGuard);
document.getElementById('btn-share').addEventListener('click', createShare);

loadStats();
setInterval(loadStats, 10000);
