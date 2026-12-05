import { AsyncLocalStorage } from 'async_hooks';
import {
  getApp,
  getApps,
  initializeApp,
  applicationDefault,
  cert,
  type App,
  type Credential,
  type GoogleOAuthAccessToken,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { ExternalAccountClient } from 'google-auth-library';
import { getVercelOidcToken } from '@vercel/oidc';
import { projectId, databaseId } from './db.ts';

const vercelOidcTokenStorage = new AsyncLocalStorage<string>();

export function runWithVercelOidcToken<T>(oidcToken: string | undefined, fn: () => T): T {
  const clean = String(oidcToken || '').trim();
  if (!clean) return fn();
  return vercelOidcTokenStorage.run(clean, fn);
}

export type AdminCredentialMode =
  | 'service_account_env'
  | 'vercel_oidc_wif'
  | 'external_account_json'
  | 'adc_gcp'
  | 'unconfigured_outside_gcp';

interface ParsedServiceAccountResult {
  valid: boolean;
  serviceAccount?: ServiceAccount;
  errorReason?: string;
}

function parseServiceAccountFromEnv(): ParsedServiceAccountResult | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;

  try {
    let jsonText = raw;
    if (!jsonText.startsWith('{')) {
      try {
        const decoded = Buffer.from(jsonText, 'base64').toString('utf8').trim();
        if (decoded.startsWith('{')) {
          jsonText = decoded;
        }
      } catch {}
    }

    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object') {
      return { valid: false, errorReason: 'invalid_json_object' };
    }
    if (parsed.type !== 'service_account') {
      return { valid: false, errorReason: 'invalid_credential_type' };
    }

    const saProjectId = String(parsed.project_id || '').trim();
    const clientEmail = String(parsed.client_email || '').trim();
    const privateKeyRaw = String(parsed.private_key || '');
    const privateKey = privateKeyRaw.includes('\\n') ? privateKeyRaw.replace(/\\n/g, '\n') : privateKeyRaw;

    if (!saProjectId || !clientEmail || !privateKey.includes('BEGIN PRIVATE KEY')) {
      return { valid: false, errorReason: 'missing_required_service_account_fields' };
    }

    if (projectId && projectId !== 'remixed-project-id' && saProjectId !== projectId) {
      return { valid: false, errorReason: 'project_id_mismatch' };
    }

    return {
      valid: true,
      serviceAccount: {
        projectId: saProjectId,
        clientEmail,
        privateKey,
      },
    };
  } catch {
    return { valid: false, errorReason: 'malformed_service_account_json' };
  }
}

interface WifEnvConfig {
  audience: string;
  serviceAccountEmail: string;
  oidcExchangeAudience?: string;
}

function getWifEnvConfig(): WifEnvConfig | null {
  const projectNumber = (process.env.GCP_PROJECT_NUMBER || '').trim();
  const poolId = (process.env.GCP_WORKLOAD_IDENTITY_POOL_ID || '').trim();
  const providerId = (process.env.GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID || '').trim();
  const serviceAccountEmail = (process.env.GCP_SERVICE_ACCOUNT_EMAIL || '').trim();
  const explicitAudience = (process.env.GCP_WORKLOAD_IDENTITY_AUDIENCE || '').trim();

  if (!serviceAccountEmail) return null;

  const audience =
    explicitAudience ||
    (projectNumber && poolId && providerId
      ? `//iam.googleapis.com/projects/${projectNumber}/locations/global/workloadIdentityPools/${poolId}/providers/${providerId}`
      : '');

  if (!audience) return null;

  const oidcExchangeAudience = (process.env.GCP_OIDC_TOKEN_AUDIENCE || '').trim() || undefined;
  return { audience, serviceAccountEmail, oidcExchangeAudience };
}

function hasExternalAccountJsonEnv(): boolean {
  return Boolean((process.env.GOOGLE_EXTERNAL_ACCOUNT_JSON || '').trim());
}

export function isRunningOnVercel(): boolean {
  return Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
}

export function getAdminCredentialMode(): AdminCredentialMode {
  const saParsed = parseServiceAccountFromEnv();
  if (saParsed?.valid) return 'service_account_env';
  if (getWifEnvConfig()) return 'vercel_oidc_wif';
  if (hasExternalAccountJsonEnv()) return 'external_account_json';
  if (isRunningOnVercel() && !(process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim()) {
    return 'unconfigured_outside_gcp';
  }
  return 'adc_gcp';
}

let cachedToken: { token: string; expiresAt: number } | null = null;
let adcCredential: Credential | null = null;
let adcUnavailable = false;
let adminFirestoreInstance: Firestore | null = null;
let adminFirestoreDeniedUntil = 0;

function createVercelWifClient(cfg: WifEnvConfig) {
  return ExternalAccountClient.fromJSON({
    type: 'external_account',
    audience: cfg.audience,
    subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
    token_url: 'https://sts.googleapis.com/v1/token',
    service_account_impersonation_url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(
      cfg.serviceAccountEmail
    )}:generateAccessToken`,
    subject_token_supplier: {
      getSubjectToken: async () => {
        if (cfg.oidcExchangeAudience) {
          const exchanged = await getVercelOidcToken({ audience: cfg.oidcExchangeAudience });
          if (exchanged) return exchanged;
        }
        const fromRequestContext = vercelOidcTokenStorage.getStore();
        if (fromRequestContext && !cfg.oidcExchangeAudience) {
          return fromRequestContext;
        }
        const token = await getVercelOidcToken();
        if (!token) {
          throw new Error('Vercel OIDC token unavailable in current request context');
        }
        return token;
      },
    },
  });
}

function createExternalAccountJsonClient() {
  const raw = (process.env.GOOGLE_EXTERNAL_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  if (parsed?.type !== 'external_account') {
    throw new Error('GOOGLE_EXTERNAL_ACCOUNT_JSON must be an external_account WIF config (not a private key)');
  }
  return ExternalAccountClient.fromJSON(parsed);
}

function createFirebaseCredentialFromExternalClient(
  client: ReturnType<typeof ExternalAccountClient.fromJSON>
): Credential {
  if (!client) {
    throw new Error('ExternalAccountClient initialization returned null');
  }
  return {
    getAccessToken: async (): Promise<GoogleOAuthAccessToken> => {
      const res = await client.getAccessToken();
      const accessToken = res?.token ? String(res.token) : '';
      if (!accessToken) {
        throw new Error('Failed to obtain Google OAuth2 access token via Workload Identity Federation');
      }
      const expireIso = (res?.res as any)?.data?.expireTime;
      let expiresIn = 3500;
      if (expireIso) {
        const msLeft = new Date(expireIso).getTime() - Date.now();
        if (Number.isFinite(msLeft) && msLeft > 60_000) {
          expiresIn = Math.floor(msLeft / 1000);
        }
      }
      return {
        access_token: accessToken,
        expires_in: expiresIn,
      };
    },
  };
}

function resolveAdminCredential(): Credential | null {
  if (adcCredential) return adcCredential;

  // Priority 1: FIREBASE_SERVICE_ACCOUNT_JSON (server-only env var, never logged or leaked)
  const saParsed = parseServiceAccountFromEnv();
  if (saParsed) {
    if (!saParsed.valid || !saParsed.serviceAccount) {
      console.warn(`[Salim Firebase Admin] Invalid FIREBASE_SERVICE_ACCOUNT_JSON (${saParsed.errorReason || 'invalid'})`);
      return null;
    }
    adcCredential = cert(saParsed.serviceAccount);
    return adcCredential;
  }

  // Priority 2: Vercel OIDC / Workload Identity Federation (or GOOGLE_EXTERNAL_ACCOUNT_JSON)
  const wifConfig = getWifEnvConfig();
  if (wifConfig) {
    const extClient = createVercelWifClient(wifConfig);
    adcCredential = createFirebaseCredentialFromExternalClient(extClient);
    return adcCredential;
  }

  if (hasExternalAccountJsonEnv()) {
    const extClient = createExternalAccountJsonClient();
    adcCredential = createFirebaseCredentialFromExternalClient(extClient);
    return adcCredential;
  }

  // Priority 3: applicationDefault() in AI Studio Preview & Google Cloud environments
  if (isRunningOnVercel() && !(process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim()) {
    return null;
  }

  adcCredential = applicationDefault();
  return adcCredential;
}

function stripUndefinedDeep<T>(val: T): T {
  if (val === undefined || val === null || typeof val !== 'object') {
    return val;
  }
  if (Array.isArray(val)) {
    return val.map((item) => (item === undefined ? null : stripUndefinedDeep(item))) as unknown as T;
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (v !== undefined) {
      out[k] = stripUndefinedDeep(v);
    }
  }
  return out as T;
}

function isPermissionDeniedError(err: any): boolean {
  const code = String(err?.code ?? '');
  const msg = String(err?.message || err || '');
  return (
    code === '7' ||
    code === 'permission-denied' ||
    code === 'PERMISSION_DENIED' ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('Missing or insufficient permissions') ||
    msg.includes('403')
  );
}

function markPermissionDenied(err: any) {
  if (isPermissionDeniedError(err)) {
    adminFirestoreDeniedUntil = Date.now() + 60_000;
  }
}

export function isAdminFirestoreDenied(): boolean {
  return Date.now() < adminFirestoreDeniedUntil;
}

export function getFirebaseAdminApp(): App | null {
  if (!projectId || projectId === 'remixed-project-id') {
    return null;
  }
  try {
    if (getApps().length > 0) {
      return getApp();
    }
    const credential = resolveAdminCredential();
    if (!credential) {
      return null;
    }
    return initializeApp({
      credential,
      projectId,
    });
  } catch (err: any) {
    console.warn('[Salim Firebase Admin] Init notice:', err?.message ? 'credential_init_failed' : 'init_error');
    return null;
  }
}

export function getAdminFirestore(): Firestore | null {
  if (adminFirestoreInstance) return adminFirestoreInstance;
  const app = getFirebaseAdminApp();
  if (!app) return null;
  try {
    const db =
      databaseId && databaseId !== '(default)'
        ? getFirestore(app, databaseId)
        : getFirestore(app);
    db.settings({ ignoreUndefinedProperties: true });
    adminFirestoreInstance = db;
    return adminFirestoreInstance;
  } catch (err: any) {
    console.warn('[Salim Admin Firestore] Init notice:', err?.message || 'firestore_init_error');
    return null;
  }
}

export async function probeAdminFirestoreAccess(): Promise<boolean> {
  if (isAdminFirestoreDenied()) return false;
  const db = getAdminFirestore();
  if (!db) return false;
  try {
    await db.collection('_server_state').doc('health_probe').get();
    adminFirestoreDeniedUntil = 0;
    return true;
  } catch (err: any) {
    if (isPermissionDeniedError(err)) {
      markPermissionDenied(err);
      return false;
    }
    return true;
  }
}

export async function getGcpAdminAccessToken(): Promise<string | null> {
  if (cachedToken && Date.now() < cachedToken.expiresAt - 60_000) {
    return cachedToken.token;
  }
  if (adcUnavailable && !isRunningOnVercel()) {
    return null;
  }

  try {
    const credential = resolveAdminCredential();
    if (!credential) {
      return null;
    }
    const tokenResult = await credential.getAccessToken();
    if (tokenResult?.access_token) {
      cachedToken = {
        token: String(tokenResult.access_token),
        expiresAt: Date.now() + Number(tokenResult.expires_in || 3600) * 1000,
      };
      return cachedToken.token;
    }
  } catch {
    if (!isRunningOnVercel()) {
      adcUnavailable = true;
    }
  }

  return null;
}

export async function adminFirestoreGetDoc(
  collectionName: string,
  docId: string
): Promise<Record<string, any> | null> {
  if (isAdminFirestoreDenied()) return null;
  const db = getAdminFirestore();
  if (!db) return null;

  try {
    const snap = await db.collection(collectionName).doc(String(docId)).get();
    return snap.exists ? (snap.data() as Record<string, any>) || null : null;
  } catch (err: any) {
    if (isPermissionDeniedError(err)) {
      markPermissionDenied(err);
      return null;
    }
    throw new Error(`Firestore Admin GET ${collectionName}/${docId} failed: ${err?.message || err}`);
  }
}

export async function adminFirestoreSetDoc(
  collectionName: string,
  docId: string,
  data: Record<string, any>,
  merge = true
): Promise<boolean> {
  if (isAdminFirestoreDenied()) return false;
  const db = getAdminFirestore();
  if (!db) return false;

  try {
    const clean = stripUndefinedDeep(data);
    await db.collection(collectionName).doc(String(docId)).set(clean, { merge });
    return true;
  } catch (err: any) {
    if (isPermissionDeniedError(err)) {
      markPermissionDenied(err);
      return false;
    }
    throw new Error(`Firestore Admin SET ${collectionName}/${docId} failed: ${err?.message || err}`);
  }
}

export async function adminFirestoreListCollection(
  collectionName: string,
  pageSize = 200
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  if (isAdminFirestoreDenied()) return [];
  const db = getAdminFirestore();
  if (!db) return [];

  try {
    const limitCount = Math.min(1000, Math.max(1, Number(pageSize) || 200));
    const snap = await db.collection(collectionName).limit(limitCount).get();
    return snap.docs.map((d) => ({
      id: d.id,
      data: (d.data() as Record<string, any>) || {},
    }));
  } catch (err: any) {
    if (isPermissionDeniedError(err)) {
      markPermissionDenied(err);
      return [];
    }
    throw new Error(`Firestore Admin LIST ${collectionName} failed: ${err?.message || err}`);
  }
}

export async function adminFirestoreDeleteDoc(collectionName: string, docId: string): Promise<boolean> {
  if (isAdminFirestoreDenied()) return false;
  const db = getAdminFirestore();
  if (!db) return false;

  try {
    await db.collection(collectionName).doc(String(docId)).delete();
    return true;
  } catch (err: any) {
    if (isPermissionDeniedError(err)) {
      markPermissionDenied(err);
      return false;
    }
    return false;
  }
}

/**
 * Atomically claim an at-most-once dispatch lock in Firestore across instances/restarts.
 */
export async function adminAcquireDispatchLock(
  lockId: string,
  metadata: Record<string, any>
): Promise<'acquired' | 'already_exists' | 'unavailable'> {
  if (isAdminFirestoreDenied()) return 'unavailable';
  const db = getAdminFirestore();
  if (!db) return 'unavailable';

  const safeId = String(lockId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 140);
  if (!safeId) return 'unavailable';

  try {
    await db
      .collection('fcm_dispatch_locks')
      .doc(safeId)
      .create(
        stripUndefinedDeep({
          ...metadata,
          lockId: safeId,
          acquiredAt: Date.now(),
        })
      );
    return 'acquired';
  } catch (err: any) {
    const code = String(err?.code ?? '');
    const msg = String(err?.message || err || '');
    if (code === '6' || code === 'already-exists' || msg.includes('ALREADY_EXISTS')) {
      return 'already_exists';
    }
    if (isPermissionDeniedError(err)) {
      markPermissionDenied(err);
      return 'unavailable';
    }
    console.warn('[Salim Admin Firestore] Dispatch lock error:', msg);
    return 'unavailable';
  }
}
