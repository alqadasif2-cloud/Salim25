import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';
import type webpushType from 'web-push';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof webpushType;
import {
  firestoreClient,
  getChannelById,
  getAllUsersList,
  isChannelOpenPublic,
  isFirestoreRestBackoffActive,
  handleFirestoreQuotaOrError,
} from './db.ts';
import { getMessaging } from 'firebase-admin/messaging';
import {
  getFirebaseAdminApp,
  getAdminFirestore,
  getAdminCredentialMode,
  probeAdminFirestoreAccess,
  isAdminFirestoreDenied,
  adminAcquireDispatchLock,
  adminFirestoreGetDoc,
  adminFirestoreListCollection,
  adminFirestoreSetDoc,
  adminFirestoreDeleteDoc,
} from './gcpFirestoreAdmin.ts';

const isVercelRuntime = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
const isProdRuntime = process.env.NODE_ENV === 'production' || isVercelRuntime;

export interface WebPushSubscriptionData {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface DeviceRecord {
  id: string;
  token: string;
  userId: number | string;
  username?: string;
  deviceId: string;
  platform: 'web' | 'android' | string;
  deviceModel?: string;
  subscription?: WebPushSubscriptionData | null;
  updatedAt: number;
}

const DATA_DIR = isVercelRuntime ? path.join(os.tmpdir(), 'salim-data') : path.resolve('data');
const SUBSCRIPTIONS_FILE = path.join(DATA_DIR, 'push_subscriptions.json');
const VAPID_FILE = path.join(DATA_DIR, 'web_push_vapid.json');
const OUTBOX_FILE = path.join(DATA_DIR, 'push_outbox.json');
const PUSH_PREFS_FILE = path.join(DATA_DIR, 'push_prefs.json');
const NOTIFICATIONS_COLLECTION = 'community_notifications';
const PUSH_PREFS_COLLECTION = 'push_prefs';
const PUSH_OUTBOX_COLLECTION = 'push_outbox';
const SECRETS_COLLECTION = '_server_secrets';
const SERVER_STATE_COLLECTION = '_server_state';
const VAPID_SECRET_DOC_ID = 'vapid_config';
const WATCHER_STATE_DOC_ID = 'fcm_watcher';

export interface NotificationPrefs {
  userId: number;
  mutedAll: boolean;
  mutedChannels: string[];
  mutedPartners: number[];
  updatedAt: number;
}

interface PushOutboxJob {
  jobId: string;
  dedupeKey: string;
  recordId: string;
  userId: number;
  platform: string;
  token: string;
  subscription: WebPushSubscriptionData | null;
  title: string;
  body: string;
  chatType: string;
  data: Record<string, string>;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: number;
  createdAt: number;
  lastError?: string;
}

export interface PushDeliveryAttempt {
  userId: number;
  deviceId: string;
  platform: string;
  tokenPrefix: string;
  accepted: boolean;
  googleMessageId?: string;
  errorCode?: string;
  error?: string;
  action: 'sent' | 'queued_retry' | 'pruned_invalid' | 'failed';
}

export interface DispatchPushLogEntry {
  timestamp: number;
  source: string;
  chatType: string;
  channelId?: string;
  partnerId?: string;
  messageId: string;
  senderId: number;
  recipients: number[];
  deliveredCount: number;
  queuedCount: number;
  fcmInvoked: boolean;
  attempts: PushDeliveryAttempt[];
  error?: string;
}

export interface DispatchPushResult {
  success: boolean;
  deliveredCount: number;
  queuedCount?: number;
  fcmInvoked?: boolean;
  deduped?: boolean;
  recipients?: number[];
  attempts?: PushDeliveryAttempt[];
  error?: string;
}

const deviceTokens = new Map<string, DeviceRecord>();
const recentDispatchedMessages = new Map<string, number>();
const inFlightMessageDispatches = new Map<string, Promise<DispatchPushResult>>();
const deliveredMessageTargets = new Map<string, number>();
const inFlightTargetDeliveries = new Set<string>();
const processedFirestoreNotifIds = new Set<string>();
const recentDispatchLogs: DispatchPushLogEntry[] = [];
const pushPrefsMap = new Map<number, NotificationPrefs>();
const pushOutboxQueue = new Map<string, PushOutboxJob>();

let vapidKeysCache: { publicKey: string; privateKey: string } | null = null;
let diskLoaded = false;
let prefsLoaded = false;
let outboxLoaded = false;
let outboxTimer: NodeJS.Timeout | null = null;
let outboxRunning = false;
let lastFirestoreSyncAt = 0;
let lastPrefsFirestoreSyncAt = 0;
let lastOutboxFirestoreSyncAt = 0;
let firestoreWatcherStarted = false;
let firestoreWatcherBootTs = 0;
let firestoreWatcherMinLiveTs = 0;
let firestoreWatcherMode: 'admin_sdk' | 'web_sdk' | 'inactive' = 'inactive';
let firestoreAdminWritable = false;
let watcherRestartTimer: NodeJS.Timeout | null = null;
let watcherSweepTimer: NodeJS.Timeout | null = null;
let watcherRestartAttempts = 0;
let lastCheckpointFlushAt = 0;
let legacyMigratedToFirestore = false;
const firestoreWatcherUnsubs: Array<() => void> = [];
const FIRESTORE_SYNC_TTL_MS = 5 * 1000;

function ensureDataDir() {
  if (isProdRuntime) return;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function makeFirestoreSafeId(raw: string): string {
  const clean = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  if (clean.length > 0 && clean.length <= 120) return clean;
  return `job_${crypto.createHash('sha1').update(String(raw)).digest('hex')}`;
}

function loadPrefsFromDisk() {
  if (prefsLoaded) return;
  prefsLoaded = true;
  if (isProdRuntime) return;
  try {
    if (fs.existsSync(PUSH_PREFS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PUSH_PREFS_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        for (const [uidStr, val] of Object.entries(parsed)) {
          const uid = Number(uidStr);
          if (uid > 0 && val && typeof val === 'object') {
            const p = val as any;
            pushPrefsMap.set(uid, {
              userId: uid,
              mutedAll: Boolean(p.mutedAll),
              mutedChannels: Array.isArray(p.mutedChannels) ? p.mutedChannels.map(String) : [],
              mutedPartners: Array.isArray(p.mutedPartners) ? p.mutedPartners.map(Number).filter((n: number) => n > 0) : [],
              updatedAt: Number(p.updatedAt || Date.now()),
            });
          }
        }
      }
    }
  } catch {}
}

function savePrefsToDisk() {
  if (isProdRuntime) return;
  try {
    ensureDataDir();
    const out: Record<string, NotificationPrefs> = {};
    for (const [uid, pref] of pushPrefsMap.entries()) {
      out[String(uid)] = pref;
    }
    fs.writeFileSync(PUSH_PREFS_FILE, JSON.stringify(out, null, 2), 'utf8');
  } catch {}
}

export async function syncPrefsFromFirestore(force = false): Promise<void> {
  loadPrefsFromDisk();
  if (isFirestoreRestBackoffActive() || isAdminFirestoreDenied()) return;
  if (!force && Date.now() - lastPrefsFirestoreSyncAt < 30_000) return;
  lastPrefsFirestoreSyncAt = Date.now();
  try {
    const docs = await adminFirestoreListCollection(PUSH_PREFS_COLLECTION, 500);
    let changed = false;
    for (const doc of docs) {
      const d = doc.data;
      if (!d) continue;
      const uid = Number(d.userId || 0);
      if (!uid || uid <= 0) continue;
      const updatedAt = Number(d.updatedAt || 0);
      const existing = pushPrefsMap.get(uid);
      if (!existing || updatedAt >= existing.updatedAt) {
        pushPrefsMap.set(uid, {
          userId: uid,
          mutedAll: Boolean(d.mutedAll),
          mutedChannels: Array.isArray(d.mutedChannels) ? d.mutedChannels.map(String) : [],
          mutedPartners: Array.isArray(d.mutedPartners)
            ? d.mutedPartners.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)
            : [],
          updatedAt,
        });
        changed = true;
      }
    }
    if (changed) savePrefsToDisk();
  } catch (err) {
    handleFirestoreQuotaOrError(err, 'syncPrefsFromFirestore', PUSH_PREFS_COLLECTION);
  }
}

export function getUserNotificationPrefs(userId: number): NotificationPrefs {
  loadPrefsFromDisk();
  const uid = Number(userId || 0);
  return (
    pushPrefsMap.get(uid) || {
      userId: uid,
      mutedAll: false,
      mutedChannels: [],
      mutedPartners: [],
      updatedAt: 0,
    }
  );
}

export async function getUserNotificationPrefsAsync(userId: number): Promise<NotificationPrefs> {
  await syncPrefsFromFirestore();
  return getUserNotificationPrefs(userId);
}

export function saveUserNotificationPrefs(
  userId: number,
  patch: Partial<Omit<NotificationPrefs, 'userId'>>
): NotificationPrefs {
  loadPrefsFromDisk();
  const uid = Number(userId || 0);
  const current = getUserNotificationPrefs(uid);
  const next: NotificationPrefs = {
    userId: uid,
    mutedAll: patch.mutedAll !== undefined ? Boolean(patch.mutedAll) : current.mutedAll,
    mutedChannels: Array.isArray(patch.mutedChannels)
      ? Array.from(new Set(patch.mutedChannels.map(String).filter(Boolean)))
      : current.mutedChannels,
    mutedPartners: Array.isArray(patch.mutedPartners)
      ? Array.from(new Set(patch.mutedPartners.map(Number).filter((n) => Number.isFinite(n) && n > 0)))
      : current.mutedPartners,
    updatedAt: Date.now(),
  };
  pushPrefsMap.set(uid, next);
  savePrefsToDisk();
  if (!isFirestoreRestBackoffActive()) {
    adminFirestoreSetDoc(PUSH_PREFS_COLLECTION, `user_${uid}`, next).catch((err: any) =>
      handleFirestoreQuotaOrError(err, 'saveUserNotificationPrefs', PUSH_PREFS_COLLECTION)
    );
  }
  return next;
}

export async function saveUserNotificationPrefsAsync(
  userId: number,
  patch: Partial<Omit<NotificationPrefs, 'userId'>>
): Promise<NotificationPrefs> {
  await syncPrefsFromFirestore();
  const next = saveUserNotificationPrefs(userId, patch);
  if (!isFirestoreRestBackoffActive()) {
    try {
      await adminFirestoreSetDoc(PUSH_PREFS_COLLECTION, `user_${next.userId}`, next);
    } catch (err) {
      handleFirestoreQuotaOrError(err, 'saveUserNotificationPrefsAsync', PUSH_PREFS_COLLECTION);
    }
  }
  return next;
}

function isRecipientMuted(
  userId: number,
  chatType: string,
  channelId?: string,
  partnerOrSenderId?: number
): boolean {
  const pref = getUserNotificationPrefs(userId);
  if (pref.mutedAll) return true;
  if (chatType === 'channel' && channelId && pref.mutedChannels.includes(String(channelId))) {
    return true;
  }
  if (chatType === 'private' && partnerOrSenderId && pref.mutedPartners.includes(Number(partnerOrSenderId))) {
    return true;
  }
  return false;
}

function loadOutboxFromDisk() {
  if (outboxLoaded) return;
  outboxLoaded = true;
  if (!isProdRuntime) {
    try {
      if (fs.existsSync(OUTBOX_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(OUTBOX_FILE, 'utf8'));
        const now = Date.now();
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && item.jobId && now - Number(item.createdAt || now) < 24 * 60 * 60 * 1000) {
              pushOutboxQueue.set(String(item.jobId), item);
            }
          }
        }
      }
    } catch {}
  }
  scheduleOutboxProcessor();
}

function saveOutboxToDisk() {
  if (isProdRuntime) return;
  try {
    ensureDataDir();
    const list = Array.from(pushOutboxQueue.values());
    fs.writeFileSync(OUTBOX_FILE, JSON.stringify(list, null, 2), 'utf8');
  } catch {}
}

function pruneDeliveredLog() {
  const now = Date.now();
  for (const [k, ts] of deliveredMessageTargets.entries()) {
    if (now - ts > 6 * 60 * 60 * 1000) {
      deliveredMessageTargets.delete(k);
    }
  }
}

function computeRetryDelayMs(attempt: number): number {
  const schedule = [10_000, 30_000, 90_000, 240_000, 600_000];
  return schedule[Math.min(Math.max(0, attempt - 1), schedule.length - 1)];
}

function persistOutboxJobToFirestore(job: PushOutboxJob) {
  if (isFirestoreRestBackoffActive()) return;
  const docId = makeFirestoreSafeId(job.jobId);
  adminFirestoreSetDoc(PUSH_OUTBOX_COLLECTION, docId, { ...job, firestoreDocId: docId }).catch((err: any) =>
    handleFirestoreQuotaOrError(err, 'persistOutboxJob', PUSH_OUTBOX_COLLECTION)
  );
}

function deleteOutboxJobFromFirestore(jobId: string) {
  if (isFirestoreRestBackoffActive()) return;
  const docId = makeFirestoreSafeId(jobId);
  adminFirestoreDeleteDoc(PUSH_OUTBOX_COLLECTION, docId).catch(() => {});
}

async function syncOutboxFromFirestore(force = false): Promise<void> {
  loadOutboxFromDisk();
  if (isFirestoreRestBackoffActive()) return;
  if (!force && Date.now() - lastOutboxFirestoreSyncAt < 30_000) return;
  lastOutboxFirestoreSyncAt = Date.now();
  try {
    const docs = await adminFirestoreListCollection(PUSH_OUTBOX_COLLECTION, 500);
    const now = Date.now();
    let changed = false;
    for (const doc of docs) {
      const item = doc.data;
      if (!item || !item.jobId) continue;
      if (now - Number(item.createdAt || now) >= 24 * 60 * 60 * 1000) {
        deleteOutboxJobFromFirestore(String(item.jobId));
        continue;
      }
      const key = String(item.jobId);
      const existing = pushOutboxQueue.get(key);
      if (!existing || Number(item.attempts || 0) >= existing.attempts) {
        pushOutboxQueue.set(key, item as PushOutboxJob);
        changed = true;
      }
    }
    if (changed) {
      saveOutboxToDisk();
      scheduleOutboxProcessor();
    }
  } catch (err) {
    handleFirestoreQuotaOrError(err, 'syncOutboxFromFirestore', PUSH_OUTBOX_COLLECTION);
  }
}

function enqueuePushOutboxJob(params: {
  recordId: string;
  userId: number;
  platform: string;
  token: string;
  subscription: WebPushSubscriptionData | null;
  title: string;
  body: string;
  chatType: string;
  data: Record<string, string>;
  errorMsg?: string;
}) {
  loadOutboxFromDisk();
  const msgId = params.data.messageId || '';
  const targetKey = params.subscription?.endpoint || params.token;
  if (!targetKey) return;
  const dedupeKey = msgId ? `${msgId}:${targetKey}` : `${Date.now()}:${targetKey}`;
  if (msgId && deliveredMessageTargets.has(dedupeKey)) {
    return;
  }
  const existing = pushOutboxQueue.get(dedupeKey);
  if (existing) {
    return;
  }
  const now = Date.now();
  const job: PushOutboxJob = {
    jobId: dedupeKey,
    dedupeKey,
    recordId: params.recordId,
    userId: params.userId,
    platform: params.platform,
    token: params.token,
    subscription: params.subscription,
    title: params.title,
    body: params.body,
    chatType: params.chatType,
    data: params.data,
    attempts: 1,
    maxAttempts: 5,
    nextAttemptAt: now + computeRetryDelayMs(1),
    createdAt: now,
    lastError: params.errorMsg,
  };
  pushOutboxQueue.set(dedupeKey, job);
  saveOutboxToDisk();
  persistOutboxJobToFirestore(job);
  scheduleOutboxProcessor();
}

function scheduleOutboxProcessor() {
  if (pushOutboxQueue.size === 0) {
    if (outboxTimer) {
      clearTimeout(outboxTimer);
      outboxTimer = null;
    }
    return;
  }
  if (outboxTimer) return;
  let earliest = Date.now() + 10_000;
  for (const job of pushOutboxQueue.values()) {
    if (job.nextAttemptAt < earliest) earliest = job.nextAttemptAt;
  }
  const waitMs = Math.max(2000, earliest - Date.now());
  outboxTimer = setTimeout(() => {
    outboxTimer = null;
    void processPushOutbox();
  }, waitMs);
  if (typeof outboxTimer.unref === 'function') {
    outboxTimer.unref();
  }
}

async function processPushOutbox(): Promise<void> {
  if (outboxRunning) return;
  loadOutboxFromDisk();
  if (pushOutboxQueue.size === 0) return;

  outboxRunning = true;
  try {
    loadVapidKeys();
    const now = Date.now();
    let changed = false;

    for (const [jobId, job] of Array.from(pushOutboxQueue.entries())) {
      if (job.nextAttemptAt > now) continue;
      if (now - job.createdAt > 24 * 60 * 60 * 1000) {
        pushOutboxQueue.delete(jobId);
        deleteOutboxJobFromFirestore(jobId);
        changed = true;
        continue;
      }
      if (job.data.messageId && deliveredMessageTargets.has(job.dedupeKey)) {
        pushOutboxQueue.delete(jobId);
        deleteOutboxJobFromFirestore(jobId);
        changed = true;
        continue;
      }

      if (job.subscription?.endpoint && job.subscription?.keys?.p256dh && job.subscription?.keys?.auth) {
        const webPayloadJson = JSON.stringify({
          title: job.title,
          body: job.body,
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          dir: 'rtl',
          lang: 'ar',
          renotify: true,
          tag: job.data.messageId ? `salim-msg-${job.data.messageId}` : `salim-msg-${Date.now()}`,
          data: job.data,
        });
        try {
          await webpush.sendNotification(
            job.subscription as webpushType.PushSubscription,
            webPayloadJson,
            { TTL: 86400, urgency: 'high' }
          );
          if (job.data.messageId) {
            deliveredMessageTargets.set(job.dedupeKey, Date.now());
          }
          pushOutboxQueue.delete(jobId);
          deleteOutboxJobFromFirestore(jobId);
          changed = true;
        } catch (err: any) {
          const code = Number(err?.statusCode || 0);
          if (code === 401 || code === 403 || code === 404 || code === 410) {
            await removeDeviceRecord(job.recordId);
            pushOutboxQueue.delete(jobId);
            deleteOutboxJobFromFirestore(jobId);
          } else if (job.attempts >= job.maxAttempts) {
            pushOutboxQueue.delete(jobId);
            deleteOutboxJobFromFirestore(jobId);
          } else {
            job.attempts += 1;
            job.nextAttemptAt = Date.now() + computeRetryDelayMs(job.attempts);
            job.lastError = String(err?.message || code);
            persistOutboxJobToFirestore(job);
          }
          changed = true;
        }
      } else if (job.platform === 'android' && job.token && !job.token.startsWith('https://')) {
        const res = await sendAndroidFcmV1(job.token, {
          title: job.title,
          body: job.body,
          data: job.data,
        });
        if (res.ok) {
          if (job.data.messageId) {
            deliveredMessageTargets.set(job.dedupeKey, Date.now());
          }
          pushOutboxQueue.delete(jobId);
          deleteOutboxJobFromFirestore(jobId);
          changed = true;
        } else if (res.unreg) {
          await removeDeviceRecord(job.recordId);
          pushOutboxQueue.delete(jobId);
          deleteOutboxJobFromFirestore(jobId);
          changed = true;
        } else if (job.attempts >= job.maxAttempts) {
          pushOutboxQueue.delete(jobId);
          deleteOutboxJobFromFirestore(jobId);
          changed = true;
        } else {
          job.attempts += 1;
          job.nextAttemptAt = Date.now() + computeRetryDelayMs(job.attempts);
          job.lastError = res.error || 'fcm_retry';
          persistOutboxJobToFirestore(job);
          changed = true;
        }
      } else {
        pushOutboxQueue.delete(jobId);
        deleteOutboxJobFromFirestore(jobId);
        changed = true;
      }
    }

    if (changed) {
      saveOutboxToDisk();
    }
  } finally {
    outboxRunning = false;
    scheduleOutboxProcessor();
  }
}

export async function getPushSystemDiagnostics(forUserId?: number) {
  loadSubscriptionsFromDisk();
  await syncSubscriptionsFromFirestore();
  await syncOutboxFromFirestore();
  const devices = Array.from(deviceTokens.values());
  const androidCount = devices.filter((d) => d.platform === 'android').length;
  const webCount = devices.filter((d) => d.platform !== 'android').length;
  const uid = Number(forUserId || 0);
  const myDevices = uid > 0 && uid < 9_000_000 ? devices.filter((d) => Number(d.userId) === uid) : [];
  return {
    registeredDevices: deviceTokens.size,
    androidDevices: androidCount,
    webDevices: webCount,
    myWebDevices: myDevices.filter((d) => d.platform !== 'android').length,
    myAndroidDevices: myDevices.filter((d) => d.platform === 'android').length,
    pendingOutboxJobs: pushOutboxQueue.size,
    recentDeliveredCount: deliveredMessageTargets.size,
    firestoreWatcherActive: firestoreWatcherStarted,
    watcherMode: firestoreWatcherMode,
    firestoreAdminDurableStorage: firestoreAdminWritable,
    fcmCredentialMode: getAdminCredentialMode(),
    serverlessRuntime: isVercelRuntime,
    runtimeMode: isProdRuntime ? 'production' : 'development',
    vapidReady: Boolean(loadVapidKeys().publicKey),
    firestoreOutboxBacked: Boolean(firestoreAdminWritable || firestoreClient),
    recentDispatches: recentDispatchLogs.slice(0, 15),
  };
}

const FALLBACK_VAPID_KEYS = {
  publicKey: 'BAxCu1A3xvzXGjEkxI_7KBfy_29QNOzkWtFDSng5ejKgz7xducQIdFwL5-dS-PA7hj59XhyjvUGVELj1mtkufAU',
  privateKey: '1hm9M5iNdH33nSrciYVlnC8IrIbrE6-UlhBTU83waDw',
};

let vapidFirestoreSynced = false;

function applyVapidDetails(keys: { publicKey: string; privateKey: string }) {
  try {
    webpush.setVapidDetails(
      'mailto:notifications@salim-trading.app',
      keys.publicKey,
      keys.privateKey
    );
  } catch (err) {
    console.warn('[Salim Push] setVapidDetails warning:', err);
  }
}

async function ensureVapidKeysFromFirestore(): Promise<void> {
  if (vapidFirestoreSynced) return;
  vapidFirestoreSynced = true;
  if (isAdminFirestoreDenied()) return;
  const envPub = (process.env.WEB_PUSH_VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.WEB_PUSH_VAPID_PRIVATE_KEY || '').trim();
  if (envPub && envPriv) return;

  try {
    const remote = await adminFirestoreGetDoc(SECRETS_COLLECTION, VAPID_SECRET_DOC_ID);
    if (remote?.publicKey && remote?.privateKey) {
      vapidKeysCache = { publicKey: String(remote.publicKey), privateKey: String(remote.privateKey) };
      applyVapidDetails(vapidKeysCache);
      return;
    }
    const current = loadVapidKeys();
    await adminFirestoreSetDoc(SECRETS_COLLECTION, VAPID_SECRET_DOC_ID, {
      id: VAPID_SECRET_DOC_ID,
      publicKey: current.publicKey,
      privateKey: current.privateKey,
      updatedAt: Date.now(),
    });
  } catch {}
}

function loadVapidKeys(): { publicKey: string; privateKey: string } {
  if (vapidKeysCache) return vapidKeysCache;

  const envPub = (process.env.WEB_PUSH_VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.WEB_PUSH_VAPID_PRIVATE_KEY || '').trim();
  if (envPub && envPriv) {
    vapidKeysCache = { publicKey: envPub, privateKey: envPriv };
  } else {
    if (!isProdRuntime && fs.existsSync(VAPID_FILE)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8'));
        if (parsed?.publicKey && parsed?.privateKey) {
          vapidKeysCache = { publicKey: parsed.publicKey, privateKey: parsed.privateKey };
        }
      } catch {}
    }
    if (!vapidKeysCache) {
      vapidKeysCache = { ...FALLBACK_VAPID_KEYS };
      if (!isProdRuntime) {
        ensureDataDir();
        try {
          fs.writeFileSync(VAPID_FILE, JSON.stringify(vapidKeysCache, null, 2), 'utf8');
        } catch (err) {
          console.warn('[Salim Push] Failed to persist VAPID keys:', err);
        }
      }
    }
  }

  applyVapidDetails(vapidKeysCache);
  return vapidKeysCache;
}

export function getWebPushPublicKey(): string {
  return loadVapidKeys().publicKey;
}

function makeRecordKey(userId: number | string, deviceId: string, token: string): string {
  const cleanDev = String(deviceId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  if (cleanDev) {
    return `fcm_tok_${userId}_${cleanDev}`;
  }
  const hash = crypto.createHash('sha1').update(String(token)).digest('hex').slice(0, 12);
  return `fcm_tok_${userId}_${hash}`;
}

function loadSubscriptionsFromDisk() {
  if (diskLoaded) return;
  diskLoaded = true;
  if (isProdRuntime) return;
  try {
    if (fs.existsSync(SUBSCRIPTIONS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(SUBSCRIPTIONS_FILE, 'utf8'));
      if (Array.isArray(raw)) {
        for (const item of raw) {
          if (item && (item.token || item.subscription?.endpoint)) {
            const key =
              item.id || makeRecordKey(item.userId, item.deviceId || '', item.token || item.subscription?.endpoint);
            deviceTokens.set(key, { ...item, id: key });
          }
        }
      }
    }
  } catch (err) {
    console.warn('[Salim Push] Failed to read disk push subscriptions:', err);
  }
}

function saveSubscriptionsToDisk() {
  if (isProdRuntime) return;
  try {
    ensureDataDir();
    const list = Array.from(deviceTokens.values());
    fs.writeFileSync(SUBSCRIPTIONS_FILE, JSON.stringify(list, null, 2), 'utf8');
  } catch (err) {
    console.warn('[Salim Push] Failed to save disk push subscriptions:', err);
  }
}

async function syncSubscriptionsFromFirestore(): Promise<void> {
  loadSubscriptionsFromDisk();
  if (!firestoreClient || isFirestoreRestBackoffActive()) return;
  if (Date.now() - lastFirestoreSyncAt < FIRESTORE_SYNC_TTL_MS) return;
  lastFirestoreSyncAt = Date.now();

  try {
    const snap = await firestoreClient
      .collection(NOTIFICATIONS_COLLECTION)
      .where('type', '==', 'fcm_device_token')
      .get();

    let changed = false;
    const seenFirestoreIds = new Set<string>();
    const latestByDeviceId = new Map<string, { id: string; updatedAt: number }>();

    snap.forEach((doc: { id: string; data: () => any }) => {
      const d = doc.data();
      if (!d) return;
      const uid = Number(d.userId || d.senderId || 0);
      if (!uid || uid <= 0) return;
      const sub: WebPushSubscriptionData | null =
        d.subscription && typeof d.subscription === 'object' && d.subscription.endpoint && d.subscription.keys
          ? {
              endpoint: String(d.subscription.endpoint),
              expirationTime: d.subscription.expirationTime ?? null,
              keys: {
                p256dh: String(d.subscription.keys.p256dh || ''),
                auth: String(d.subscription.keys.auth || ''),
              },
            }
          : null;
      const token = String(d.token || sub?.endpoint || '').trim();
      if (!token) return;

      const recordId = String(d.id || doc.id);
      const devId = String(d.deviceId || 'unknown');
      const existing = deviceTokens.get(recordId);
      const updatedAt = Number(d.updatedAt || d.timestamp || Date.now());

      seenFirestoreIds.add(recordId);
      if (devId && devId !== 'unknown' && devId !== 'web_default') {
        const prev = latestByDeviceId.get(devId);
        if (!prev || updatedAt > prev.updatedAt) {
          latestByDeviceId.set(devId, { id: recordId, updatedAt });
        }
      }

      if (!existing || updatedAt >= existing.updatedAt) {
        deviceTokens.set(recordId, {
          id: recordId,
          token,
          userId: uid,
          username: String(d.username || d.senderName || ''),
          deviceId: devId,
          platform: String(d.platform || (sub ? 'web' : 'android')),
          deviceModel: String(d.deviceModel || ''),
          subscription: sub || existing?.subscription || null,
          updatedAt,
        });
        changed = true;
      }
    });

    const pruneCutoff = Date.now() - 30_000;
    for (const [key, rec] of Array.from(deviceTokens.entries())) {
      const superseded =
        rec.deviceId &&
        latestByDeviceId.has(rec.deviceId) &&
        latestByDeviceId.get(rec.deviceId)!.id !== key &&
        latestByDeviceId.get(rec.deviceId)!.updatedAt >= rec.updatedAt;
      const missingFromFirestore = !seenFirestoreIds.has(key) && rec.updatedAt < pruneCutoff;
      if (superseded || missingFromFirestore) {
        deviceTokens.delete(key);
        changed = true;
      }
    }

    if (changed) {
      saveSubscriptionsToDisk();
    }
  } catch (err) {
    handleFirestoreQuotaOrError(err, 'syncSubscriptionsFromFirestore', NOTIFICATIONS_COLLECTION);
  }
}

async function removeDeviceRecord(recordId: string) {
  deviceTokens.delete(recordId);
  saveSubscriptionsToDisk();
  if (firestoreClient && !isFirestoreRestBackoffActive()) {
    try {
      await firestoreClient.collection(NOTIFICATIONS_COLLECTION).doc(recordId).delete();
    } catch {}
  }
}

export async function registerDeviceToken(params: {
  token?: string;
  userId: number | string;
  username?: string;
  deviceId?: string;
  platform?: string;
  deviceModel?: string;
  subscription?: WebPushSubscriptionData | null;
}): Promise<DeviceRecord> {
  loadSubscriptionsFromDisk();

  const uid = Number(params.userId || 0);
  const cleanSub: WebPushSubscriptionData | null =
    params.subscription &&
    typeof params.subscription === 'object' &&
    params.subscription.endpoint &&
    params.subscription.keys?.p256dh &&
    params.subscription.keys?.auth
      ? {
          endpoint: String(params.subscription.endpoint).trim(),
          expirationTime: params.subscription.expirationTime ?? null,
          keys: {
            p256dh: String(params.subscription.keys.p256dh).trim(),
            auth: String(params.subscription.keys.auth).trim(),
          },
        }
      : null;

  const cleanToken = String(params.token || cleanSub?.endpoint || `standby:${params.deviceId || 'android'}`).trim();
  const cleanDeviceId = String(params.deviceId || 'web_default')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
  const platform = params.platform || (cleanSub ? 'web' : 'android');
  const recordId = makeRecordKey(uid, cleanDeviceId, cleanToken);
  const now = Date.now();

  // Remove stale registrations on the same deviceId or endpoint belonging to another user
  const staleIds: string[] = [];
  for (const [key, rec] of deviceTokens.entries()) {
    if (key === recordId) continue;
    const sameDevice = rec.deviceId && cleanDeviceId && rec.deviceId === cleanDeviceId;
    const sameEndpoint =
      cleanSub?.endpoint &&
      (rec.subscription?.endpoint === cleanSub.endpoint || rec.token === cleanSub.endpoint);
    const sameToken = cleanToken && !cleanToken.startsWith('standby:') && rec.token === cleanToken;
    if (sameDevice || sameEndpoint || sameToken) {
      staleIds.push(key);
    }
  }
  for (const staleKey of staleIds) {
    await removeDeviceRecord(staleKey);
  }

  const record: DeviceRecord = {
    id: recordId,
    token: cleanToken,
    userId: uid,
    username: params.username || '',
    deviceId: cleanDeviceId,
    platform,
    deviceModel: params.deviceModel || '',
    subscription: cleanSub,
    updatedAt: now,
  };

  deviceTokens.set(recordId, record);
  saveSubscriptionsToDisk();

  if (firestoreClient && !isFirestoreRestBackoffActive()) {
    try {
      await firestoreClient
        .collection(NOTIFICATIONS_COLLECTION)
        .doc(recordId)
        .set(
          {
            id: recordId,
            type: 'fcm_device_token',
            title: 'fcm_token',
            body: '',
            token: cleanToken,
            userId: uid,
            senderId: uid,
            username: params.username || '',
            senderName: params.username || '',
            deviceId: cleanDeviceId,
            platform,
            deviceModel: params.deviceModel || '',
            subscription: cleanSub || null,
            targetUserIds: [],
            timestamp: now,
            updatedAt: now,
            createdAt: now,
          },
          { merge: true }
        );
    } catch (err) {
      handleFirestoreQuotaOrError(err, 'registerDeviceToken', NOTIFICATIONS_COLLECTION);
    }
  }

  return record;
}

export async function unregisterDeviceToken(
  userId: number | string,
  token?: string,
  deviceId?: string
): Promise<void> {
  loadSubscriptionsFromDisk();
  const uid = Number(userId || 0);
  const toDelete: string[] = [];

  for (const [key, rec] of deviceTokens.entries()) {
    const matchesUser = uid > 0 ? Number(rec.userId) === uid : true;
    const matchesToken = token && (rec.token === token || rec.subscription?.endpoint === token);
    const matchesDev = deviceId && rec.deviceId === deviceId;
    if (matchesUser && (matchesToken || matchesDev || (!token && !deviceId))) {
      toDelete.push(key);
    }
  }

  for (const key of toDelete) {
    await removeDeviceRecord(key);
  }
}

function resolveAndroidChannelId(data: Record<string, string>): string {
  if (data.type === 'app_update') return 'salim_app_updates_v2';
  if (data.chatType === 'private') return 'salim_private_messages_v2';
  return 'salim_channel_messages_v2';
}

async function sendAndroidFcmV1(
  fcmToken: string,
  payload: {
    title: string;
    body: string;
    data: Record<string, string>;
  }
): Promise<{
  ok: boolean;
  googleMessageId?: string;
  unreg?: boolean;
  transient?: boolean;
  errorCode?: string;
  error?: string;
}> {
  const adminApp = getFirebaseAdminApp();
  if (!adminApp) {
    console.error('[Salim FCM Admin SDK] Firebase Admin App / ADC unavailable; cannot invoke FCM.');
    return {
      ok: false,
      transient: false,
      errorCode: 'firebase_admin_adc_unavailable',
      error: 'firebase_admin_adc_unavailable',
    };
  }

  const androidChannelId = resolveAndroidChannelId(payload.data);

  try {
    // Send high-priority data-only payload so SalimFirebaseMessagingService.onMessageReceived()
    // ALWAYS executes even when the Android app is closed/killed or screen is locked.
    const fcmData: Record<string, string> = {
      ...payload.data,
      title: payload.title,
      body: payload.body,
      clickAction: 'OPEN_SALIM_CHAT',
      channelIdAndroid: androidChannelId,
    };
    const googleMessageId = await getMessaging(adminApp).send({
      token: fcmToken,
      data: fcmData,
      android: {
        priority: 'high',
        ttl: 86400 * 1000,
        collapseKey:
          payload.data.chatType === 'private'
            ? `salim_pm_${payload.data.partnerId || payload.data.senderId || 'chat'}`
            : `salim_ch_${payload.data.channelId || 'general'}`,
      },
    });

    console.log(
      `[Salim FCM Admin SDK] Accepted by Google -> ${googleMessageId} (token=${fcmToken.slice(0, 18)}..., chatType=${payload.data.chatType || ''}, msgId=${payload.data.messageId || ''})`
    );
    return { ok: true, googleMessageId };
  } catch (err: any) {
    const code = String(err?.code || '');
    const msg = String(err?.message || code || 'fcm_admin_error');

    const isPermissionOrAuthError =
      code === 'messaging/authentication-error' ||
      code === 'messaging/third-party-auth-error' ||
      msg.includes('PERMISSION_DENIED') ||
      msg.includes('cloudmessaging.messages.create') ||
      msg.includes('403') ||
      msg.includes('401');

    if (isPermissionOrAuthError) {
      console.error(`[Salim FCM Admin SDK] Delivery blocked (${code}): ${msg.slice(0, 200)}`);
      return { ok: false, transient: false, errorCode: code, error: code || 'fcm_permission_denied' };
    }

    if (
      code === 'messaging/registration-token-not-registered' ||
      code === 'messaging/invalid-registration-token' ||
      code === 'messaging/sender-id-mismatch' ||
      (code === 'messaging/invalid-argument' && msg.includes('registration token')) ||
      msg.includes('UNREGISTERED') ||
      msg.includes('Requested entity was not found') ||
      msg.includes('MismatchSenderId')
    ) {
      console.log(
        `[Salim FCM Admin SDK] Pruned invalid/unregistered Android device token (${code || 'stale'}, token=${fcmToken.slice(0, 18)}...).`
      );
      return { ok: false, unreg: true, errorCode: code, error: code || 'stale_token' };
    }

    console.error(`[Salim FCM Admin SDK] Delivery failed (${code}): ${msg.slice(0, 220)}`);

    const isTransient =
      code === 'messaging/server-unavailable' ||
      code === 'messaging/internal-error' ||
      code === 'messaging/quota-exceeded' ||
      msg.includes('500') ||
      msg.includes('503') ||
      msg.includes('429') ||
      msg.includes('timeout') ||
      msg.includes('ECONN');

    return {
      ok: false,
      transient: isTransient,
      errorCode: code || 'fcm_delivery_failed',
      error: code ? `${code}: ${msg.slice(0, 160)}` : msg.slice(0, 180),
    };
  }
}

export async function sendNotificationToUsers(
  targetUserIds: (number | string)[],
  payload: {
    title: string;
    body: string;
    chatType?: string;
    data?: Record<string, string>;
    excludeUserIds?: (number | string)[];
  }
): Promise<{
  success: boolean;
  sentCount: number;
  queuedCount?: number;
  fcmInvoked?: boolean;
  attempts?: PushDeliveryAttempt[];
}> {
  loadVapidKeys();
  loadOutboxFromDisk();
  pruneDeliveredLog();
  await syncSubscriptionsFromFirestore();
  await syncOutboxFromFirestore();

  const excludeSet = new Set(
    (payload.excludeUserIds || []).map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
  );
  const targetSet = new Set(
    (targetUserIds || [])
      .map((id) => Number(id))
      .filter((id) => Number.isFinite(id) && id > 0 && !excludeSet.has(id))
  );
  const broadcastAll = targetUserIds.length === 0;

  const stringData: Record<string, string> = {};
  for (const [k, v] of Object.entries(payload.data || {})) {
    if (v !== undefined && v !== null) {
      stringData[k] = String(v);
    }
  }
  stringData.title = payload.title;
  stringData.body = payload.body;
  if (payload.chatType && !stringData.chatType) {
    stringData.chatType = payload.chatType;
  }
  if (!stringData.timestamp) {
    stringData.timestamp = String(Date.now());
  }

  const webPayloadJson = JSON.stringify({
    title: payload.title,
    body: payload.body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    dir: 'rtl',
    lang: 'ar',
    renotify: true,
    tag: stringData.messageId ? `salim-msg-${stringData.messageId}` : `salim-msg-${Date.now()}`,
    data: stringData,
  });

  const matchingDevices = Array.from(deviceTokens.values()).filter((rec) => {
    const uid = Number(rec.userId || 0);
    if (uid <= 0 || excludeSet.has(uid)) return false;
    return broadcastAll ? true : targetSet.has(uid);
  });

  // Deduplicate by endpoint/token so same physical device doesn't get double alerts
  const seenEndpoints = new Set<string>();
  const uniqueDevices: DeviceRecord[] = [];
  for (const rec of matchingDevices) {
    const key = rec.subscription?.endpoint || rec.token;
    if (!key || seenEndpoints.has(key)) continue;
    seenEndpoints.add(key);
    uniqueDevices.push(rec);
  }

  let sentCount = 0;
  let queuedCount = 0;
  let fcmInvoked = false;
  const attempts: PushDeliveryAttempt[] = [];
  const msgId = stringData.messageId || '';

  await Promise.allSettled(
    uniqueDevices.map(async (rec) => {
      const targetKey = rec.subscription?.endpoint || rec.token;
      const dedupeKey = msgId ? `${msgId}:${targetKey}` : '';
      if (dedupeKey && (deliveredMessageTargets.has(dedupeKey) || inFlightTargetDeliveries.has(dedupeKey))) {
        return;
      }
      if (dedupeKey) {
        inFlightTargetDeliveries.add(dedupeKey);
      }

      try {
        if (rec.subscription?.endpoint && rec.subscription?.keys?.p256dh && rec.subscription?.keys?.auth) {
          try {
            await webpush.sendNotification(
              rec.subscription as webpushType.PushSubscription,
              webPayloadJson,
              {
                TTL: 86400,
                urgency: 'high',
              }
            );
            if (dedupeKey) deliveredMessageTargets.set(dedupeKey, Date.now());
            sentCount += 1;
            attempts.push({
              userId: Number(rec.userId),
              deviceId: rec.deviceId,
              platform: rec.platform || 'web',
              tokenPrefix: String(targetKey).slice(0, 22),
              accepted: true,
              action: 'sent',
            });
          } catch (err: any) {
            const code = Number(err?.statusCode || 0);
            if (code === 401 || code === 403 || code === 404 || code === 410) {
              await removeDeviceRecord(rec.id);
              attempts.push({
                userId: Number(rec.userId),
                deviceId: rec.deviceId,
                platform: rec.platform || 'web',
                tokenPrefix: String(targetKey).slice(0, 22),
                accepted: false,
                errorCode: String(code),
                error: String(err?.message || code),
                action: 'pruned_invalid',
              });
            } else {
              enqueuePushOutboxJob({
                recordId: rec.id,
                userId: Number(rec.userId),
                platform: rec.platform || 'web',
                token: rec.token,
                subscription: rec.subscription,
                title: payload.title,
                body: payload.body,
                chatType: stringData.chatType || 'channel',
                data: stringData,
                errorMsg: String(err?.message || code),
              });
              queuedCount += 1;
              attempts.push({
                userId: Number(rec.userId),
                deviceId: rec.deviceId,
                platform: rec.platform || 'web',
                tokenPrefix: String(targetKey).slice(0, 22),
                accepted: false,
                errorCode: String(code),
                error: String(err?.message || code),
                action: 'queued_retry',
              });
              console.warn('[Salim WebPush] Queued for retry:', code, err?.message || err);
            }
          }
          return;
        }

        if ((rec.platform === 'android' || rec.platform === 'android_standby') && rec.token && !rec.token.startsWith('https://') && !rec.token.startsWith('standby:')) {
          fcmInvoked = true;
          const res = await sendAndroidFcmV1(rec.token, {
            title: payload.title,
            body: payload.body,
            data: stringData,
          });
          if (res.ok) {
            if (dedupeKey) deliveredMessageTargets.set(dedupeKey, Date.now());
            sentCount += 1;
            attempts.push({
              userId: Number(rec.userId),
              deviceId: rec.deviceId,
              platform: 'android',
              tokenPrefix: rec.token.slice(0, 22),
              accepted: true,
              googleMessageId: res.googleMessageId,
              action: 'sent',
            });
          } else if (res.unreg) {
            await removeDeviceRecord(rec.id);
            attempts.push({
              userId: Number(rec.userId),
              deviceId: rec.deviceId,
              platform: 'android',
              tokenPrefix: rec.token.slice(0, 22),
              accepted: false,
              errorCode: res.errorCode,
              error: res.error,
              action: 'pruned_invalid',
            });
          } else if (res.transient) {
            enqueuePushOutboxJob({
              recordId: rec.id,
              userId: Number(rec.userId),
              platform: 'android',
              token: rec.token,
              subscription: null,
              title: payload.title,
              body: payload.body,
              chatType: stringData.chatType || 'channel',
              data: stringData,
              errorMsg: res.error,
            });
            queuedCount += 1;
            attempts.push({
              userId: Number(rec.userId),
              deviceId: rec.deviceId,
              platform: 'android',
              tokenPrefix: rec.token.slice(0, 22),
              accepted: false,
              errorCode: res.errorCode,
              error: res.error,
              action: 'queued_retry',
            });
          } else {
            attempts.push({
              userId: Number(rec.userId),
              deviceId: rec.deviceId,
              platform: 'android',
              tokenPrefix: rec.token.slice(0, 22),
              accepted: false,
              errorCode: res.errorCode,
              error: res.error,
              action: 'failed',
            });
          }
        }
      } finally {
        if (dedupeKey) {
          inFlightTargetDeliveries.delete(dedupeKey);
        }
      }
    })
  );

  return { success: true, sentCount, queuedCount, fcmInvoked, attempts };
}

function recordDispatchLog(entry: DispatchPushLogEntry) {
  recentDispatchLogs.unshift(entry);
  if (recentDispatchLogs.length > 40) {
    recentDispatchLogs.length = 40;
  }
}

async function syncPendingFirestoreNotifStatus(
  messageId: string,
  notifDocId: string | undefined,
  statusPatch: Record<string, any>
) {
  if (!firestoreClient || isFirestoreRestBackoffActive()) return;
  try {
    if (notifDocId) {
      await firestoreClient.collection(NOTIFICATIONS_COLLECTION).doc(notifDocId).set(statusPatch, { merge: true });
      return;
    }
    if (!messageId) return;
    const snap = await firestoreClient
      .collection(NOTIFICATIONS_COLLECTION)
      .where('messageId', '==', messageId)
      .get();
    const writes: Promise<any>[] = [];
    snap.forEach((d: { id: string; data: () => any }) => {
      const data = d.data();
      if (data && data.type !== 'fcm_device_token' && data.fcmStatus !== 'sent') {
        writes.push(firestoreClient.collection(NOTIFICATIONS_COLLECTION).doc(d.id).set(statusPatch, { merge: true }));
      }
    });
    if (writes.length > 0) {
      await Promise.allSettled(writes);
    }
  } catch (err: any) {
    console.warn('[Salim FCM] Could not update Firestore notification fcmStatus:', err?.message || err);
  }
}

export async function dispatchAuthorizedChatPush(params: {
  senderId: number | string;
  senderName: string;
  senderRole?: string;
  title?: string;
  chatType: 'private' | 'channel';
  channelId?: string;
  receiverId?: number | string;
  partnerId?: number | string;
  targetUserIds?: (number | string)[];
  messageId: string;
  snippet: string;
  allowSelfNotification?: boolean;
  source?: string;
  firestoreNotifDocId?: string;
}): Promise<DispatchPushResult> {
  const now = Date.now();
  // Clean old dedupe entries
  for (const [msgKey, ts] of recentDispatchedMessages.entries()) {
    if (now - ts > 120_000) recentDispatchedMessages.delete(msgKey);
  }
  const dedupeKey = params.messageId ? `${params.chatType}:${params.messageId}` : '';
  if (dedupeKey && recentDispatchedMessages.has(dedupeKey)) {
    return { success: true, deliveredCount: 0, queuedCount: 0, deduped: true };
  }
  if (dedupeKey && inFlightMessageDispatches.has(dedupeKey)) {
    return inFlightMessageDispatches.get(dedupeKey)!;
  }

  const runPromise = (async (): Promise<DispatchPushResult> => {
    const senderNum = Number(params.senderId || 0);
    if (dedupeKey) {
      const lockResult = await adminAcquireDispatchLock(dedupeKey, {
        chatType: params.chatType,
        channelId: params.channelId || null,
        partnerId: params.partnerId || null,
        messageId: params.messageId,
        senderId: senderNum,
        source: params.source || 'server_unified',
      });
      if (lockResult === 'already_exists') {
        recentDispatchedMessages.set(dedupeKey, Date.now());
        return { success: true, deliveredCount: 0, queuedCount: 0, deduped: true };
      }
    }
    const isPrivate = params.chatType === 'private';
    const allowSelf = Boolean(params.allowSelfNotification);
    const source = params.source || 'server_unified';

    // Authoritatively compute eligible recipients from DB records
    let recipients: number[] = [];

    try {
      const allUsers = await getAllUsersList();
      const activeUserIds = new Set<number>();
      for (const u of allUsers) {
        const uid = Number(u.id || 0);
        const anyU = u as any;
        if (uid > 0 && !anyU.banned && !anyU.disabled && !anyU.isDeleted && !anyU.deleted) {
          activeUserIds.add(uid);
        }
      }

      if (isPrivate) {
        const rawReceiver = Number(
          params.receiverId ||
            (Array.isArray(params.targetUserIds) && params.targetUserIds.length === 1
              ? params.targetUserIds[0]
              : 0)
        );
        if (rawReceiver > 0 && rawReceiver < 9_000_000 && (allowSelf || rawReceiver !== senderNum)) {
          recipients = [rawReceiver];
        }
      } else if (params.channelId) {
        loadSubscriptionsFromDisk();
        await syncSubscriptionsFromFirestore();
        const channel = await getChannelById(params.channelId);
        const clientTargetIds = Array.isArray(params.targetUserIds)
          ? params.targetUserIds
              .map((id) => Number(id))
              .filter((id) => id > 0 && id < 9_000_000 && (allowSelf || id !== senderNum))
          : [];
        const subscribedUserIds = Array.from(deviceTokens.values())
          .map((d) => Number(d.userId || 0))
          .filter((id) => id > 0 && id < 9_000_000 && (allowSelf || id !== senderNum));

        if (channel) {
          if (isChannelOpenPublic(channel)) {
            recipients = Array.from(
              new Set<number>([...activeUserIds, ...subscribedUserIds])
            ).filter((id) => id > 0 && id < 9_000_000 && (allowSelf || id !== senderNum));
          } else {
            const allowedSet = new Set<number>([
              ...(channel.allowedMemberIds || []).map((id) => Number(id)).filter((id) => id > 0),
              ...(channel.memberIds || []).map((id) => Number(id)).filter((id) => id > 0),
            ]);
            for (const u of allUsers) {
              const uid = Number(u.id || 0);
              if (uid > 0 && (u.role === 'owner' || uid === 1 || uid === 76 || uid === 77)) {
                allowedSet.add(uid);
              }
            }
            recipients = Array.from(allowedSet).filter(
              (id) =>
                id > 0 &&
                id < 9_000_000 &&
                (allowSelf || id !== senderNum) &&
                (activeUserIds.size === 0 || activeUserIds.has(id) || subscribedUserIds.includes(id))
            );
          }
        } else if (source !== 'api_fcm_dispatch' && clientTargetIds.length > 0) {
          recipients = Array.from(new Set<number>(clientTargetIds));
        } else if (source !== 'api_fcm_dispatch') {
          recipients = Array.from(new Set<number>([...activeUserIds, ...subscribedUserIds])).filter(
            (id) => id > 0 && id < 9_000_000 && (allowSelf || id !== senderNum)
          );
        }
      }
    } catch (err: any) {
      console.error('[Salim FCM Dispatch] Error computing recipients from DB:', err?.message || err);
      if (isPrivate) {
        const rNum = Number(
          params.receiverId ||
            (Array.isArray(params.targetUserIds) && params.targetUserIds.length === 1 ? params.targetUserIds[0] : 0)
        );
        if (rNum > 0 && (allowSelf || rNum !== senderNum)) recipients = [rNum];
      } else if (source !== 'api_fcm_dispatch' && Array.isArray(params.targetUserIds) && params.targetUserIds.length > 0) {
        recipients = params.targetUserIds
          .map((id) => Number(id))
          .filter((id) => id > 0 && id < 9_000_000 && (allowSelf || id !== senderNum));
      }
    }

    // Hydrate persistent mute prefs from Firestore before filtering
    await syncPrefsFromFirestore();

    // Enforce per-user mute preferences before dispatching
    recipients = recipients.filter(
      (uid) => !isRecipientMuted(uid, params.chatType, params.channelId, senderNum)
    );

    if (recipients.length === 0) {
      recordDispatchLog({
        timestamp: Date.now(),
        source,
        chatType: params.chatType,
        channelId: params.channelId,
        partnerId: params.partnerId ? String(params.partnerId) : undefined,
        messageId: String(params.messageId || ''),
        senderId: senderNum,
        recipients: [],
        deliveredCount: 0,
        queuedCount: 0,
        fcmInvoked: false,
        attempts: [],
      });
      await syncPendingFirestoreNotifStatus(params.messageId, params.firestoreNotifDocId, {
        fcmStatus: 'no_targets',
        fcmUpdatedAt: Date.now(),
      });
      return { success: true, deliveredCount: 0, queuedCount: 0, fcmInvoked: false, recipients: [], attempts: [] };
    }

    const pushTitle = params.title || params.senderName || 'Salim';
    const pushBody = params.snippet || 'رسالة جديدة';

    const result = await sendNotificationToUsers(recipients, {
      title: pushTitle,
      body: pushBody,
      chatType: params.chatType,
      excludeUserIds: allowSelf || senderNum <= 0 ? [] : [senderNum],
      data: {
        chatType: params.chatType,
        channelId: !isPrivate && params.channelId ? String(params.channelId) : '',
        partnerId: isPrivate ? String(params.partnerId || senderNum || '') : '',
        senderId: String(senderNum || ''),
        senderName: String(params.senderName || 'Salim'),
        messageId: String(params.messageId || ''),
      },
    });

    if (dedupeKey && (result.sentCount > 0 || (result.queuedCount || 0) > 0)) {
      recentDispatchedMessages.set(dedupeKey, Date.now());
    }

    const attempts = result.attempts || [];
    const googleIds = attempts.map((a) => a.googleMessageId).filter((x): x is string => Boolean(x));
    const firstError = attempts.find((a) => !a.accepted)?.error;

    recordDispatchLog({
      timestamp: Date.now(),
      source,
      chatType: params.chatType,
      channelId: params.channelId,
      partnerId: params.partnerId ? String(params.partnerId) : undefined,
      messageId: String(params.messageId || ''),
      senderId: senderNum,
      recipients,
      deliveredCount: result.sentCount,
      queuedCount: result.queuedCount || 0,
      fcmInvoked: Boolean(result.fcmInvoked),
      attempts,
      error: firstError,
    });

    const nextFcmStatus =
      result.sentCount > 0
        ? 'sent'
        : (result.queuedCount || 0) > 0
          ? 'queued'
          : attempts.length === 0
            ? 'no_tokens'
            : 'failed';

    await syncPendingFirestoreNotifStatus(params.messageId, params.firestoreNotifDocId, {
      fcmStatus: nextFcmStatus,
      fcmDeliveredCount: result.sentCount,
      fcmQueuedCount: result.queuedCount || 0,
      fcmGoogleIds: googleIds,
      fcmError: firstError || null,
      fcmSource: source,
      fcmUpdatedAt: Date.now(),
    });

    return {
      success: result.sentCount > 0 || (result.queuedCount || 0) > 0 || attempts.length === 0,
      deliveredCount: result.sentCount,
      queuedCount: result.queuedCount || 0,
      fcmInvoked: Boolean(result.fcmInvoked),
      recipients,
      attempts,
      error: firstError,
    };
  })();

  if (dedupeKey) {
    inFlightMessageDispatches.set(dedupeKey, runPromise);
  }
  try {
    return await runPromise;
  } finally {
    if (dedupeKey) {
      inFlightMessageDispatches.delete(dedupeKey);
    }
  }
}

export async function sendTestPushToUser(
  userId: number,
  customBody?: string
): Promise<{ success: boolean; sentCount: number; queuedCount: number; cloudSynced: boolean }> {
  const uid = Number(userId || 0);
  if (!uid || uid <= 0 || uid >= 9_000_000) {
    return { success: false, sentCount: 0, queuedCount: 0, cloudSynced: false };
  }
  const now = Date.now();
  const msgId = `test_${now}_${crypto.randomBytes(3).toString('hex')}`;
  const title = '👑 اختبار إشعارات Salim';
  const body = customBody || 'تم استلام الإشعار بنجاح! جهازك الآن يستقبل الرسائل سواء كان التطبيق مفتوحاً أو مقفلاً.';

  let cloudSynced = false;
  if (firestoreClient && !isFirestoreRestBackoffActive()) {
    try {
      const notifId = `notif_test_${now}_${uid}_${crypto.randomBytes(2).toString('hex')}`;
      await firestoreClient
        .collection(NOTIFICATIONS_COLLECTION)
        .doc(notifId)
        .set({
          id: notifId,
          type: 'test',
          title,
          body,
          senderId: 0,
          senderName: 'Salim',
          senderRole: 'owner',
          chatType: 'channel',
          channelId: 'general_trading',
          messageId: msgId,
          targetUserIds: [uid],
          fcmStatus: 'test_dispatched',
          timestamp: now,
        });
      cloudSynced = true;
    } catch {}
  }

  const res = await sendNotificationToUsers([uid], {
    title,
    body,
    chatType: 'channel',
    data: {
      type: 'test',
      chatType: 'channel',
      channelId: 'general_trading',
      senderId: '0',
      senderName: 'Salim',
      messageId: msgId,
    },
  });
  return {
    success: Boolean(res.success || cloudSynced),
    sentCount: res.sentCount,
    queuedCount: res.queuedCount || 0,
    cloudSynced,
  };
}

export async function getPendingNotificationsForUser(
  userId: number,
  sinceTs = 0,
  limit = 30
): Promise<Array<Record<string, any>>> {
  const uid = Number(userId || 0);
  if (!uid || uid <= 0 || uid >= 9_000_000) return [];
  if (!firestoreClient || isFirestoreRestBackoffActive()) return [];

  await syncPrefsFromFirestore();
  const minTs = sinceTs > 0 ? sinceTs : Date.now() - 30 * 60 * 1000;
  const maxItems = Math.min(50, Math.max(1, Number(limit) || 30));

  try {
    const snap = await firestoreClient
      .collection(NOTIFICATIONS_COLLECTION)
      .where('timestamp', '>', minTs)
      .orderBy('timestamp', 'asc')
      .limit(120)
      .get();

    const items: Array<Record<string, any>> = [];
    snap.forEach((doc: { id: string; data: () => any }) => {
      const d = doc.data();
      if (!d || d.type === 'fcm_device_token') return;
      const targets = Array.isArray(d.targetUserIds) ? d.targetUserIds.map((x: any) => Number(x)) : [];
      if (targets.length > 0 && !targets.includes(uid)) return;
      const senderId = Number(d.senderId || 0);
      const isTest = d.type === 'test';
      if (!isTest && senderId === uid) return;
      const chatType = d.chatType === 'private' || d.type === 'private_message' ? 'private' : 'channel';
      const channelId = d.channelId ? String(d.channelId) : '';
      const partnerId = Number(d.partnerId || senderId || 0);
      if (!isTest && isRecipientMuted(uid, chatType, channelId, partnerId)) return;

      items.push({
        id: String(d.id || doc.id),
        type: String(d.type || 'channel_important'),
        title: String(d.title || 'Salim'),
        body: String(d.body || 'رسالة جديدة'),
        chatType,
        channelId,
        channelName: d.channelName ? String(d.channelName) : '',
        partnerId: chatType === 'private' ? String(partnerId || '') : '',
        senderId: String(senderId || ''),
        senderName: String(d.senderName || 'Salim'),
        messageId: String(d.messageId || d.id || doc.id),
        timestamp: Number(d.timestamp || Date.now()),
      });
    });
    return items.slice(-maxItems);
  } catch {
    return [];
  }
}

function buildServerMessageSnippet(raw: any): string {
  if (raw?.audioUrl || typeof raw?.audioDuration === 'number' || String(raw?.fileType || '').startsWith('audio/')) {
    return '🎤 رسالة صوتية';
  }
  if (raw?.fileName) {
    return `📎 ملف: ${raw.fileName}`;
  }
  if (raw?.imageUrl) {
    return '📷 صورة';
  }
  return String(raw?.text || '').trim() || 'رسالة جديدة';
}

function clearFirestoreWatcherListeners() {
  while (firestoreWatcherUnsubs.length > 0) {
    const unsub = firestoreWatcherUnsubs.pop();
    try {
      unsub?.();
    } catch {}
  }
  if (watcherSweepTimer) {
    clearInterval(watcherSweepTimer);
    watcherSweepTimer = null;
  }
  if (watcherRestartTimer) {
    clearTimeout(watcherRestartTimer);
    watcherRestartTimer = null;
  }
}

export function stopFirestorePushWatcher(): void {
  firestoreWatcherStarted = false;
  firestoreWatcherMode = 'inactive';
  clearFirestoreWatcherListeners();
}

function scheduleWatcherRestart(reason: string) {
  if (!firestoreWatcherStarted) return;
  if (watcherRestartTimer) return;
  watcherRestartAttempts += 1;
  const delayMs = Math.min(30_000, 3_000 * watcherRestartAttempts);
  console.warn(`[Salim FCM Watcher] Scheduling listener recovery in ${delayMs}ms (${reason})`);
  watcherRestartTimer = setTimeout(() => {
    watcherRestartTimer = null;
    if (!firestoreWatcherStarted) return;
    clearFirestoreWatcherListeners();
    firestoreWatcherStarted = false;
    void startFirestorePushWatcher();
  }, delayMs);
  if (typeof watcherRestartTimer.unref === 'function') {
    watcherRestartTimer.unref();
  }
}

async function migrateLegacyLocalFilesToFirestoreIfReady(): Promise<void> {
  if (legacyMigratedToFirestore || !firestoreAdminWritable) return;
  legacyMigratedToFirestore = true;
  try {
    if (fs.existsSync(PUSH_PREFS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PUSH_PREFS_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        for (const [uidStr, val] of Object.entries(parsed)) {
          const uid = Number(uidStr);
          if (uid > 0 && val && typeof val === 'object') {
            await adminFirestoreSetDoc(PUSH_PREFS_COLLECTION, `user_${uid}`, { ...(val as any), userId: uid });
          }
        }
      }
    }
    if (fs.existsSync(OUTBOX_FILE)) {
      const list = JSON.parse(fs.readFileSync(OUTBOX_FILE, 'utf8'));
      const now = Date.now();
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item?.jobId && now - Number(item.createdAt || now) < 24 * 60 * 60 * 1000) {
            const docId = makeFirestoreSafeId(String(item.jobId));
            await adminFirestoreSetDoc(PUSH_OUTBOX_COLLECTION, docId, { ...item, firestoreDocId: docId });
          }
        }
      }
    }
  } catch (err: any) {
    console.warn('[Salim FCM] Legacy local state migration notice:', err?.message || err);
  }
}

function flushWatcherCheckpoint(ts: number) {
  if (!firestoreAdminWritable || ts <= 0) return;
  const now = Date.now();
  if (now - lastCheckpointFlushAt < 10_000) return;
  lastCheckpointFlushAt = now;
  adminFirestoreSetDoc(SERVER_STATE_COLLECTION, WATCHER_STATE_DOC_ID, {
    id: WATCHER_STATE_DOC_ID,
    lastProcessedTimestamp: ts,
    updatedAt: now,
  }).catch(() => {});
}

function handlePendingNotificationDoc(notifId: string, d: any) {
  if (!d || d.type === 'fcm_device_token') return;
  if (d.fcmStatus && d.fcmStatus !== 'pending') return;
  const ts = Number(d.timestamp || 0);
  if (ts > 0 && ts < firestoreWatcherMinLiveTs) {
    return;
  }
  if (processedFirestoreNotifIds.has(notifId)) return;
  processedFirestoreNotifIds.add(notifId);
  if (processedFirestoreNotifIds.size > 1000) {
    const first = processedFirestoreNotifIds.values().next().value;
    if (first) processedFirestoreNotifIds.delete(first);
  }

  const chatType: 'private' | 'channel' =
    d.chatType === 'private' || d.type === 'private_message' ? 'private' : 'channel';
  const senderId = Number(d.senderId || 0);
  const senderName = String(d.senderName || 'Salim');
  const senderRole = String(d.senderRole || 'user');
  const messageId = String(d.messageId || notifId);
  const targetUserIds = Array.isArray(d.targetUserIds) ? d.targetUserIds : [];
  const partnerId = chatType === 'private' ? Number(d.partnerId || senderId || 0) : undefined;
  const receiverId =
    chatType === 'private'
      ? Number(d.privateChatWithUserId || (targetUserIds.length > 0 ? targetUserIds[0] : 0))
      : undefined;

  if (ts > 0) flushWatcherCheckpoint(ts);

  void dispatchAuthorizedChatPush({
    senderId,
    senderName,
    senderRole,
    title: d.title ? String(d.title) : undefined,
    chatType,
    channelId: chatType === 'channel' && d.channelId ? String(d.channelId) : undefined,
    receiverId,
    partnerId,
    targetUserIds,
    messageId,
    snippet: String(d.body || 'رسالة جديدة'),
    source: 'firestore_notif_watcher',
    firestoreNotifDocId: notifId,
  }).catch((err) => {
    console.error('[Salim FCM Watcher] Pending notif dispatch failed:', notifId, err);
  });
}

async function runWatcherSweep(watcherDb: any) {
  try {
    await syncOutboxFromFirestore();
    await processPushOutbox();
    if (!watcherDb) return;
    const snap = await watcherDb
      .collection(NOTIFICATIONS_COLLECTION)
      .where('fcmStatus', '==', 'pending')
      .get();
    snap.forEach((doc: { id: string; data: () => any }) => {
      const d = doc.data();
      handlePendingNotificationDoc(String(d?.id || doc.id), d);
    });
  } catch (err: any) {
    console.warn('[Salim FCM Watcher] Periodic sweep notice:', err?.message || err);
  }
}

export async function startFirestorePushWatcher(): Promise<void> {
  if (firestoreWatcherStarted) return;
  firestoreWatcherStarted = true;
  loadSubscriptionsFromDisk();
  loadOutboxFromDisk();

  firestoreAdminWritable = await probeAdminFirestoreAccess();
  await ensureVapidKeysFromFirestore();
  await migrateLegacyLocalFilesToFirestoreIfReady();
  await syncSubscriptionsFromFirestore();
  await syncPrefsFromFirestore(true);
  await syncOutboxFromFirestore(true);

  const adminDb = firestoreAdminWritable ? getAdminFirestore() : null;
  const watcherDb: any = adminDb || firestoreClient;
  if (!watcherDb) {
    firestoreWatcherStarted = false;
    firestoreWatcherMode = 'inactive';
    console.warn('[Salim FCM Watcher] Firestore client unavailable; skipping real-time watcher.');
    return;
  }

  firestoreWatcherMode = adminDb ? 'admin_sdk' : 'web_sdk';
  firestoreWatcherBootTs = Date.now();
  const maxRecoveryLookback = firestoreWatcherBootTs - 15 * 60 * 1000;
  let minLiveTimestamp = firestoreWatcherBootTs - 120_000;

  if (firestoreAdminWritable) {
    try {
      const stateDoc = await adminFirestoreGetDoc(SERVER_STATE_COLLECTION, WATCHER_STATE_DOC_ID);
      const savedTs = Number(stateDoc?.lastProcessedTimestamp || 0);
      if (savedTs > 0) {
        minLiveTimestamp = Math.max(maxRecoveryLookback, savedTs - 15_000);
      }
    } catch {}
  }
  firestoreWatcherMinLiveTs = minLiveTimestamp;

  try {
    // 1. Live sync of FCM device token registrations & removals
    const unsubTokens = watcherDb
      .collection(NOTIFICATIONS_COLLECTION)
      .where('type', '==', 'fcm_device_token')
      .onSnapshot(
        (snap: any) => {
          watcherRestartAttempts = 0;
          let changed = false;
          for (const change of snap.docChanges()) {
            const d = change.doc.data();
            const docId = String(d?.id || change.doc.id);
            if (change.type === 'removed') {
              if (deviceTokens.has(docId)) {
                deviceTokens.delete(docId);
                changed = true;
              }
              continue;
            }
            if (!d) continue;
            const uid = Number(d.userId || d.senderId || 0);
            const cleanToken = String(d.token || d.subscription?.endpoint || '').trim();
            if (uid <= 0 || !cleanToken) continue;
            const updatedAt = Number(d.updatedAt || d.timestamp || Date.now());
            const existing = deviceTokens.get(docId);
            if (!existing || updatedAt >= existing.updatedAt || existing.token !== cleanToken || Number(existing.userId) !== uid) {
              const devId = String(d.deviceId || 'unknown');
              for (const [otherKey, otherRec] of Array.from(deviceTokens.entries())) {
                if (
                  otherKey !== docId &&
                  devId &&
                  devId !== 'unknown' &&
                  devId !== 'web_default' &&
                  otherRec.deviceId === devId &&
                  otherRec.updatedAt <= updatedAt
                ) {
                  deviceTokens.delete(otherKey);
                }
              }
              deviceTokens.set(docId, {
                id: docId,
                token: cleanToken,
                userId: uid,
                username: String(d.username || d.senderName || ''),
                deviceId: devId,
                platform: String(d.platform || (d.subscription ? 'web' : 'android')),
                deviceModel: String(d.deviceModel || ''),
                subscription: d.subscription || existing?.subscription || null,
                updatedAt,
              });
              changed = true;
            }
          }
          if (changed) {
            saveSubscriptionsToDisk();
          }
        },
        (err: Error) => {
          console.warn('[Salim FCM Watcher] Device token listener error:', err?.message || err);
          scheduleWatcherRestart('token_listener_error');
        }
      );
    firestoreWatcherUnsubs.push(unsubTokens);

    // 2. Live trigger for pending community_notifications
    const unsubPending = watcherDb
      .collection(NOTIFICATIONS_COLLECTION)
      .where('fcmStatus', '==', 'pending')
      .onSnapshot(
        (snap: any) => {
          watcherRestartAttempts = 0;
          for (const change of snap.docChanges()) {
            if (change.type !== 'added' && change.type !== 'modified') continue;
            const d = change.doc.data();
            const notifId = String(d?.id || change.doc.id);
            handlePendingNotificationDoc(notifId, d);
          }
        },
        (err: Error) => {
          console.warn('[Salim FCM Watcher] Pending notifications listener error:', err?.message || err);
          scheduleWatcherRestart('pending_listener_error');
        }
      );
    firestoreWatcherUnsubs.push(unsubPending);

    // 3. Safety-net watcher on chat_messages & private_messages
    const unsubChannelMsgs = watcherDb
      .collection('chat_messages')
      .where('timestamp', '>=', minLiveTimestamp)
      .onSnapshot(
        (snap: any) => {
          watcherRestartAttempts = 0;
          for (const change of snap.docChanges()) {
            if (change.type !== 'added') continue;
            const m = change.doc.data();
            if (!m || !m.id || !m.channelId || m.isDeleted) continue;
            const msgId = String(m.id);
            const dedupeKey = `channel:${msgId}`;
            const timer = setTimeout(() => {
              if (recentDispatchedMessages.has(dedupeKey) || inFlightMessageDispatches.has(dedupeKey)) {
                return;
              }
              const senderId = Number(m.senderId || 0);
              const senderName = String(m.senderName || 'Salim');
              const senderRole = String(m.senderRole || 'user');
              void getChannelById(String(m.channelId))
                .then((ch) => {
                  const prefix =
                    senderRole === 'owner' || senderId === 1
                      ? '👑 القائد Salim'
                      : senderRole === 'moderator'
                        ? `🛡️ المشرف ${senderName}`
                        : senderName;
                  return dispatchAuthorizedChatPush({
                    senderId,
                    senderName,
                    senderRole,
                    title: ch ? `${prefix} • ${ch.name}` : prefix,
                    chatType: 'channel',
                    channelId: String(m.channelId),
                    messageId: msgId,
                    snippet: buildServerMessageSnippet(m),
                    source: 'firestore_channel_fallback',
                  });
                })
                .catch((err) => {
                  console.error('[Salim FCM Watcher] Channel fallback dispatch error:', msgId, err);
                });
            }, 1500);
            if (typeof timer.unref === 'function') timer.unref();
          }
        },
        (err: Error) => {
          console.warn('[Salim FCM Watcher] Channel messages fallback error:', err?.message || err);
          scheduleWatcherRestart('channel_listener_error');
        }
      );
    firestoreWatcherUnsubs.push(unsubChannelMsgs);

    const unsubPrivateMsgs = watcherDb
      .collection('private_messages')
      .where('timestamp', '>=', minLiveTimestamp)
      .onSnapshot(
        (snap: any) => {
          watcherRestartAttempts = 0;
          for (const change of snap.docChanges()) {
            if (change.type !== 'added') continue;
            const m = change.doc.data();
            if (!m || !m.id || !m.receiverId || m.isDeleted) continue;
            const msgId = String(m.id);
            const dedupeKey = `private:${msgId}`;
            const timer = setTimeout(() => {
              if (recentDispatchedMessages.has(dedupeKey) || inFlightMessageDispatches.has(dedupeKey)) {
                return;
              }
              const senderId = Number(m.senderId || 0);
              const receiverId = Number(m.receiverId || 0);
              if (senderId <= 0 || receiverId <= 0 || senderId === receiverId) return;
              const senderName = String(m.senderName || 'Salim');
              const senderRole = String(m.senderRole || 'user');
              const pmTitle =
                senderId === 1 || senderRole === 'owner'
                  ? `👑 رسالة خاصة من ${senderName || 'القائد Salim'}`
                  : m.isReport
                    ? `📋 بلاغ وتقرير من المشرف ${senderName}`
                    : senderRole === 'moderator'
                      ? `🛡️ رسالة خاصة من المشرف ${senderName}`
                      : `💬 رسالة خاصة من ${senderName}`;
              void dispatchAuthorizedChatPush({
                senderId,
                senderName,
                senderRole,
                title: pmTitle,
                chatType: 'private',
                receiverId,
                partnerId: senderId,
                targetUserIds: [receiverId],
                messageId: msgId,
                snippet: buildServerMessageSnippet(m),
                source: 'firestore_private_fallback',
              }).catch((err) => {
                console.error('[Salim FCM Watcher] Private fallback dispatch error:', msgId, err);
              });
            }, 1500);
            if (typeof timer.unref === 'function') timer.unref();
          }
        },
        (err: Error) => {
          console.warn('[Salim FCM Watcher] Private messages fallback error:', err?.message || err);
          scheduleWatcherRestart('private_listener_error');
        }
      );
    firestoreWatcherUnsubs.push(unsubPrivateMsgs);

    watcherSweepTimer = setInterval(() => {
      void runWatcherSweep(watcherDb);
    }, 30_000);
    if (typeof watcherSweepTimer.unref === 'function') {
      watcherSweepTimer.unref();
    }

    flushWatcherCheckpoint(firestoreWatcherBootTs);
    console.log(
      `[Salim FCM Watcher] Real-time Firestore (${firestoreWatcherMode}) -> Admin SDK (ADC) push watcher active.`
    );
  } catch (err: any) {
    firestoreWatcherStarted = false;
    firestoreWatcherMode = 'inactive';
    console.error('[Salim FCM Watcher] Failed to initialize real-time watcher:', err?.message || err);
    scheduleWatcherRestart('init_exception');
  }
}
