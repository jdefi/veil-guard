import { T3nClient } from '@terminal3/t3n-sdk';

let client: T3nClient | null = null;
let tenantDid: string | null = null;
let mapsReady = false;

const REQUIRED_MAPS = ['z::secrets', 'z::policies', 'z::audit'];

export async function getClient() {
  if (!client) {
    try {
      client = new (T3nClient as any)({
        apiKey: process.env.T3_API_KEY,
        env: process.env.T3_ENV ?? 'sandbox',
        trustAnchor: { unsafe_trust_server: true }
      });
      await (client as any).authenticate();
      const me = await (client as any).tenant.me();
      tenantDid = me.did;
    } catch {
      tenantDid = (process.env.T3_FALLBACK_DID as string) ?? null;
    }
  }
  return { client, tenantDid };
}

export async function ensureTenantMaps() {
  if (mapsReady) return;
  try {
    const { client } = await getClient();
    if (client && (client as any).tenant?.maps) {
      for (const name of REQUIRED_MAPS) {
        try {
          await (client as any).tenant.maps.create(name, { ttl: 0 });
        } catch {
          // map may already exist
        }
      }
    }
  } catch {
    // offline fallback
  }
  mapsReady = true;
}

export async function writeAudit(event: Record<string, unknown>) {
  try {
    const { client, tenantDid: did } = await getClient();
    if (client && (client as any).tenant?.maps) {
      await (client as any).tenant.maps.create('z::audit', { ttl: 0 });
      await (client as any).tenant.maps.set(
        'z::audit',
        `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        JSON.stringify({ ...event, tenantDid: did, ts: new Date().toISOString() })
      );
    }
  } catch {
    // offline audit fallback
  }
}

export { tenantDid };
