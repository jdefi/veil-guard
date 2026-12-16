const API = '';

// Keep the SnapDeploy T3 bridge awake while a tester has this tab open.
// Free containers sleep after 15 min idle; a periodic /health poll wakes it
// and refreshes the idle timer for the duration of the visit.
const CONTAINER_URL = 'https://veil-03ae2.containers.snapdeploy.app';
const KEEP_ALIVE_MS = 2 * 60 * 1000; // 2 minutes — comfortably under 15 min sleep

let keepAliveTimer = null;

async function pollContainerHealth() {
  if (document.visibilityState !== 'visible') return;
  try {
    const res = await fetch(`${CONTAINER_URL}/health`, { mode: 'cors' });
    const el = document.getElementById('bridge-status-text');
    if (el) {
      el.textContent = res.ok ? 'online' : 'waking…';
      el.style.color = res.ok ? '#22c55e' : '#ef4444';
    }
  } catch (_) {
    const el = document.getElementById('bridge-status-text');
    if (el) {
      el.textContent = 'asleep';
      el.style.color = '#94a3b8';
    }
  }
}

function startContainerKeepAlive() {
  if (keepAliveTimer) return;
  pollContainerHealth(); // immediate first attempt (also wakes a sleeping container)
  keepAliveTimer = setInterval(pollContainerHealth, KEEP_ALIVE_MS);
}

function stopContainerKeepAlive() {
  if (keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') startContainerKeepAlive();
  else stopContainerKeepAlive();
});

// Begin keep-alive when the page loads
startContainerKeepAlive();

function secretRegex() {
  return /sk-ant-[A-Za-z0-9_-]{10,}|sk-or-[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|\b[A-Fa-f0-9]{32,64}\b/g;
}
const PH = '{{secret}}';

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function clientSanitize(text) {
  const found = text.match(secretRegex()) ?? [];
  return { sanitized: text.replace(secretRegex(), PH), count: found.length };
}
function highlightRaw(text) {
  return escapeHtml(text).replace(secretRegex(), (m) => `<span class="raw">${escapeHtml(m)}</span>`);
}
function highlightPlaceholders(text) {
  return escapeHtml(text).replace(/\{\{secret\}\}/g, `<span class="ph">${PH}</span>`);
}
function truncateDid(did) {
  if (!did || did === '-') return '–';
  return did.length > 28 ? `${did.slice(0, 14)}…${did.slice(-8)}` : did;
}
const REASONS = {
  domain_not_allowlisted: 'Domain not allowlisted',
  domain_not_in_credential_allowlist: 'Domain not in credential allowlist',
  invalid_delegated_link: 'Invalid delegated link',
  link_expired: 'Delegated link expired',
  call_budget_exhausted: 'Call budget exhausted',
};
function humanReason(reason) {
  return REASONS[reason] ?? String(reason ?? '—').replace(/_/g, ' ');
}

async function fetchJSON(path, opts = {}) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers ?? {}) },
      ...opts,
    });
  } catch (e) {
    throw new Error(`Network error reaching ${path}: ${e.message}`);
  }
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON body */ }
  if (!res.ok) {
    const detail = data?.error ?? data?.message ?? data?.reason ?? res.statusText;
    throw new Error(`${path} failed (${res.status}): ${detail}`);
  }
  return data;
}

function setBusy(btn, busy, busyText) {
  if (!btn.dataset.label) btn.dataset.label = btn.textContent;
  btn.disabled = busy;
  btn.textContent = busy ? busyText : btn.dataset.label;
}
function showMsg(id, ok, text) {
  const el = document.getElementById(id);
  el.hidden = false;
  el.className = `msg ${ok ? 'ok' : 'err'}`;
  el.textContent = text;
}
async function copyText(text, btn, inputEl) {
  const old = btn?.textContent;
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else if (inputEl) { inputEl.focus(); inputEl.select(); document.execCommand('copy'); }
    else throw new Error('Clipboard unavailable');
    if (btn) { btn.textContent = 'Copied!'; setTimeout(() => { btn.textContent = old; }, 1500); }
    return true;
  } catch {
    if (inputEl) { inputEl.focus(); inputEl.select(); }
    if (btn) { btn.textContent = 'Select + Ctrl/Cmd+C'; setTimeout(() => { btn.textContent = old; }, 2500); }
    return false;
  }
}

async function loadStats() {
  const dot = document.getElementById('api-dot');
  const statusText = document.getElementById('api-status-text');
  try {
    const s = await fetchJSON('/stats');
    document.getElementById('stat-uniquedids').textContent = s.uniqueDids ?? '–';
    document.getElementById('stat-executions').textContent = s.executions ?? '–';
    document.getElementById('stat-blocked').textContent = s.blocked ?? '–';
    document.getElementById('stat-links').textContent = s.activeLinks ?? '–';
    document.getElementById('stat-creds').textContent = s.vaultCredentials ?? '–';
    const tenant = s.tenantDid ?? '';
    const el = document.getElementById('tenant-did');
    el.textContent = truncateDid(tenant);
    el.title = tenant;
    el.dataset.full = tenant;
    document.getElementById('stats-updated').textContent = `updated ${new Date().toLocaleTimeString()}`;
    dot.className = 'dot ok';
    statusText.textContent = 'API live';
  } catch (e) {
    console.error('stats load failed', e);
    dot.className = 'dot down';
    statusText.textContent = 'API unreachable';
  }
}

async function loadCredentials(preferredId) {
  const list = document.getElementById('vault-list');
  const select = document.getElementById('share-cred');
  try {
    const { credentials = [] } = await fetchJSON('/vault');
    const previous = preferredId ?? select.value;
    select.innerHTML = '<option value="">None — default allowlist</option>';
    for (const cred of credentials) {
      const opt = document.createElement('option');
      opt.value = cred.id;
      opt.textContent = `${cred.label} — ${(cred.allowlist ?? []).join(', ')}`;
      select.appendChild(opt);
    }
    if (previous && credentials.some((c) => c.id === previous)) select.value = previous;
    list.innerHTML = '';
    if (!credentials.length) {
      list.innerHTML = '<p class="faint">No credentials registered yet this session.</p>';
      return;
    }
    for (const cred of credentials) {
      const row = document.createElement('div');
      row.className = 'list-item';
      row.innerHTML = `<strong>${escapeHtml(cred.label)}</strong><code title="${escapeHtml(cred.id)}">${escapeHtml(truncateDid(cred.id))}</code><span class="faint">${escapeHtml((cred.allowlist ?? []).join(', '))}</span><span class="tag neutral">allowlisted domains</span>`;
      list.appendChild(row);
    }
  } catch (e) {
    list.innerHTML = `<p class="faint">Could not load credentials: ${escapeHtml(e.message)}</p>`;
  }
}

async function loadLinks() {
  const list = document.getElementById('share-list');
  try {
    const { links = [] } = await fetchJSON('/share');
    list.innerHTML = '';
    if (!links.length) {
      list.innerHTML = '<p class="faint">No delegated links yet — generate one above.</p>';
      return;
    }
    for (const link of links.slice(0, 5)) {
      const row = document.createElement('div');
      row.className = 'list-item';
      const state = link.expired
        ? '<span class="tag blocked">expired</span>'
        : link.exhausted
          ? '<span class="tag warn">budget exhausted</span>'
          : '<span class="tag allowed">active</span>';
      row.innerHTML =
        `<code title="${escapeHtml(link.linkId)}">${escapeHtml(truncateDid(link.linkId))}</code>` +
        `<span>${escapeHtml(link.domain)}</span>` +
        `<span class="faint">${link.callsUsed}/${link.callBudget} calls</span>` + state +
        `<button type="button" class="secondary small" data-use-link="${escapeHtml(link.linkId)}">Use in workspace</button>`;
      list.appendChild(row);
    }
  } catch (e) {
    list.innerHTML = `<p class="faint">Could not load links: ${escapeHtml(e.message)}</p>`;
  }
}

async function loadAudit() {
  const list = document.getElementById('audit-list');
  try {
    const { receipts = [] } = await fetchJSON('/audit?limit=20');
    list.innerHTML = '';
    if (!receipts.length) {
      list.innerHTML = '<p class="faint">No receipts yet — run a guarded prompt (try a preset above).</p>';
      return;
    }
    for (const r of receipts) {
      const row = document.createElement('div');
      row.className = 'list-item audit-row';
      const pill = r.result === 'allowed'
        ? '<span class="tag allowed">ALLOWED</span>'
        : '<span class="tag blocked">BLOCKED</span>';
      const redacted = r.redacted ? `<span class="tag neutral">${r.redacted} redacted</span>` : '';
      const reason = r.reason ? `<span>${escapeHtml(humanReason(r.reason))}</span>` : '';
      row.innerHTML =
        pill +
        `<span>${escapeHtml(r.domain ?? '')}</span>` + reason + redacted +
        `<code title="${escapeHtml(r.did ?? '')}">${escapeHtml(truncateDid(r.did))}</code>` +
        `<span class="when">${escapeHtml(new Date(r.ts).toLocaleString())}</span>`;
      list.appendChild(row);
    }
  } catch (e) {
    list.innerHTML = `<p class="faint">Audit feed unavailable (deployed worker may predate /audit): ${escapeHtml(e.message)}</p>`;
  }
}

function refreshAll() {
  loadStats();
  loadAudit();
  loadLinks();
}

function updatePreview() {
  const text = document.getElementById('prompt').value;
  const preview = document.getElementById('prompt-preview');
  const countEl = document.getElementById('preview-count');
  if (!text) {
    preview.innerHTML = 'LLM will see: <span class="faint">(type above — sanitized preview appears here)</span>';
    countEl.textContent = '';
    return;
  }
  const { sanitized, count } = clientSanitize(text);
  preview.innerHTML = `LLM will see: ${highlightPlaceholders(sanitized)}`;
  countEl.textContent = count
    ? `${count} secret(s) will be replaced with ${PH} before the LLM sees them.`
    : 'No secrets detected — prompt would be sent as-is (to an allowlisted domain).';
}

async function registerCred(event) {
  event.preventDefault();
  const btn = document.getElementById('btn-vault');
  const label = document.getElementById('vault-label').value.trim();
  const secretEl = document.getElementById('vault-secret');
  const secret = secretEl.value.trim();
  const allowlist = document.getElementById('vault-allowlist').value
    .split(',').map((d) => d.trim()).filter(Boolean);
  if (!label || !secret) return showMsg('vault-result', false, 'Label and secret are required.');
  setBusy(btn, true, 'Registering…');
  try {
    const cred = await fetchJSON('/vault', {
      method: 'POST',
      body: JSON.stringify({ label, secret, allowlist }),
    });
    showMsg('vault-result', true,
      `Registered ${cred.label}\nCredential ID: ${cred.id}\nAllowlist: ${(cred.allowlist ?? allowlist).join(', ')}`);
    secretEl.value = '';
    await loadCredentials(cred.id);
    loadStats();
  } catch (e) {
    showMsg('vault-result', false, 'Error: ' + e.message);
  } finally {
    setBusy(btn, false);
  }
}

function showGuardPanel({ allowed, badgeText, metaLines, beforeText, afterText, responseText }) {
  const panel = document.getElementById('guard-result');
  panel.hidden = false;
  panel.className = `result ${allowed ? 'allowed' : 'blocked'}`;
  document.getElementById('guard-badge').textContent = badgeText;
  document.getElementById('guard-meta').textContent = metaLines.join('\n');
  document.getElementById('guard-before').innerHTML = highlightRaw(beforeText ?? '');
  document.getElementById('guard-after').innerHTML = highlightPlaceholders(afterText ?? '');
  const responsePane = document.getElementById('guard-response-pane');
  responsePane.hidden = !responseText;
  if (responseText) document.getElementById('guard-response').textContent = responseText;
  document.getElementById('guard-before').closest('.pane').hidden = beforeText == null;
  document.getElementById('guard-after').closest('.pane').hidden = afterText == null;
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function runGuard(event) {
  event.preventDefault();
  const btn = document.getElementById('btn-guard');
  const prompt = document.getElementById('prompt').value;
  const domain = document.getElementById('domain').value;
  const linkId = document.getElementById('link-id').value.trim();
  if (!prompt.trim()) {
    showGuardPanel({ allowed: false, badgeText: '⚠️ NO PROMPT', metaLines: ['Enter a prompt above — or load a preset.'], beforeText: null, afterText: null });
    return;
  }
  setBusy(btn, true, 'Processing…');
  try {
    const result = await fetchJSON('/guard', {
      method: 'POST',
      body: JSON.stringify({ prompt, domain, linkId: linkId || undefined }),
    });
    const meta = [];
    if (result.reason) meta.push(`Reason: ${humanReason(result.reason)} (${result.reason})`);
    if (result.domain ?? domain) meta.push(`Domain: ${result.domain ?? domain}`);
    if (result.redactedCount !== undefined) meta.push(`Secrets redacted: ${result.redactedCount}`);
    if (result.tenantDid) meta.push(`Tenant DID: ${result.tenantDid}`);
    if (result.delegatedDid) meta.push(`Delegated DID: ${result.delegatedDid}`);
    showGuardPanel({
      allowed: !!result.allowed,
      badgeText: result.allowed ? '✅ ALLOWED' : `⛔ BLOCKED — ${humanReason(result.reason)}`,
      metaLines: meta,
      beforeText: prompt,
      afterText: result.sanitizedPrompt ?? clientSanitize(prompt).sanitized,
      responseText: result.allowed ? (result.response ?? '') : '',
    });
  } catch (e) {
    showGuardPanel({
      allowed: false,
      badgeText: '⚠️ ERROR',
      metaLines: ['Error: ' + e.message],
      beforeText: prompt,
      afterText: clientSanitize(prompt).sanitized,
    });
  } finally {
    setBusy(btn, false);
    refreshAll();
  }
}

async function createShare(event) {
  event.preventDefault();
  const btn = document.getElementById('btn-share');
  const domain = document.getElementById('share-domain').value;
  const credentialId = document.getElementById('share-cred').value.trim();
  const budgetRaw = Number(document.getElementById('share-budget').value);
  const callBudget = Number.isInteger(budgetRaw) && budgetRaw >= 1 && budgetRaw <= 1000 ? budgetRaw : null;
  const ttlHours = Number(document.getElementById('share-ttl').value) || 24;
  const note = document.getElementById('share-note');
  if (!callBudget) { note.textContent = 'Call budget must be a whole number between 1 and 1000.'; return; }
  setBusy(btn, true, 'Generating…');
  try {
    const link = await fetchJSON('/share', {
      method: 'POST',
      body: JSON.stringify({ domain, credentialId: credentialId || undefined, callBudget, ttlHours }),
    });
    if (!link.linkId) throw new Error('/share returned no linkId');
    const fullUrl = `${location.origin}/share/${link.linkId}`;
    document.getElementById('share-url').value = fullUrl;
    document.getElementById('btn-open-share').href = fullUrl;
    document.getElementById('share-result').hidden = false;
    note.innerHTML =
      `Link ID: <span class="link-id">${escapeHtml(truncateDid(link.linkId))}</span> — expires ${escapeHtml(new Date(link.expiresAt).toLocaleString())} · budget ${link.callBudget} calls. Recipients authenticate under their own unique DID.`;
    document.getElementById('link-id').value = link.linkId;
    document.getElementById('guard-card').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    loadLinks();
    loadStats();
  } catch (e) {
    note.textContent = 'Failed to generate link: ' + e.message;
  } finally {
    setBusy(btn, false);
  }
}

const DEMO_PROMPT = 'Please summarize this document and use the API key sk-prod-FAKEDEMO1234567890abcdef to call the model.';
function loadPreset(domain) {
  document.getElementById('prompt').value = DEMO_PROMPT;
  document.getElementById('domain').value = domain;
  updatePreview();
  document.getElementById('prompt').focus();
}

async function initFromUrlLink() {
  const linkId = new URLSearchParams(location.search).get('linkId');
  if (!linkId) return;
  document.getElementById('link-id').value = linkId;
  const banner = document.getElementById('link-banner');
  const text = document.getElementById('link-banner-text');
  banner.hidden = false;
  text.textContent = `Delegated link loaded (${truncateDid(linkId)}) — checking its domain, expiry and remaining budget…`;
  try {
    const link = await fetchJSON(`/share/${encodeURIComponent(linkId)}`);
    const domainOption = [...document.getElementById('domain').options].some((o) => o.value === link.domain);
    if (domainOption) document.getElementById('domain').value = link.domain;
    const flags = [];
    if (link.expired) flags.push('EXPIRED');
    if (link.callsUsed >= link.callBudget) flags.push('BUDGET EXHAUSTED');
    text.textContent =
      `Delegated link ${truncateDid(linkId)} → ${link.domain} · ${link.callsUsed}/${link.callBudget} calls used · expires ${new Date(link.expiresAt).toLocaleString()}${flags.length ? ' · ' + flags.join(' · ') : ''}. Run a guarded prompt below to test it.`;
  } catch (e) {
    text.textContent = `Delegated link ${truncateDid(linkId)} could not be loaded: ${e.message}`;
  }
}

document.getElementById('form-vault').addEventListener('submit', registerCred);
document.getElementById('form-guard').addEventListener('submit', runGuard);
document.getElementById('form-share').addEventListener('submit', createShare);
document.getElementById('prompt').addEventListener('input', updatePreview);
document.getElementById('prompt').addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') document.getElementById('form-guard').requestSubmit();
});
document.getElementById('btn-preset-blocked').addEventListener('click', () => loadPreset('api.evil.example'));
document.getElementById('btn-preset-allowed').addEventListener('click', () => loadPreset('api.openai.com'));
document.getElementById('btn-clear').addEventListener('click', () => {
  document.getElementById('prompt').value = '';
  document.getElementById('link-id').value = '';
  document.getElementById('guard-result').hidden = true;
  updatePreview();
  document.getElementById('prompt').focus();
});
document.getElementById('btn-toggle-secret').addEventListener('click', (e) => {
  const input = document.getElementById('vault-secret');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  e.currentTarget.textContent = show ? 'Hide' : 'Show';
  e.currentTarget.setAttribute('aria-pressed', String(show));
});
document.getElementById('btn-copy').addEventListener('click', (e) => {
  copyText(document.getElementById('share-url').value, e.currentTarget, document.getElementById('share-url'));
});
document.getElementById('btn-copy-tenant').addEventListener('click', (e) => {
  copyText(document.getElementById('tenant-did').dataset.full ?? '', e.currentTarget, null);
});
document.getElementById('btn-refresh-audit').addEventListener('click', loadAudit);
document.getElementById('share-list').addEventListener('click', (e) => {
  const linkId = e.target.dataset?.useLink;
  if (!linkId) return;
  document.getElementById('link-id').value = linkId;
  document.getElementById('guard-card').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});

loadStats();
loadCredentials();
loadLinks();
loadAudit();
updatePreview();
initFromUrlLink();
setInterval(() => { if (!document.hidden) refreshAll(); }, 10000);
