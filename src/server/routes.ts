import { Router, type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import {
  projectId,
  databaseId,
  getUserById,
  getUserByUsername,
  createUserRecord,
  updateUserRecord,
  deleteUserRecord,
  getAllUsersList,
  verifyUserPassword,
  verifyUserCredential,
  getChannelsForUser,
  getChannelById,
  saveChannelRecord,
  deleteChannelRecord,
  joinChannelWithAccessCheck,
  addChannelMembers,
  removeChannelMember,
  getChannelMembersDetails,
  getChannelMessages,
  saveChannelMessage,
  toggleChannelMessageReaction,
  togglePinChannelMessage,
  getPrivateMessagesList,
  savePrivateMessageRecord,
  togglePrivateMessageReaction,
  togglePinPrivateMessage,
  getUserChallenge,
  saveUserChallenge,
  getUserTrades,
  addTradeRecord,
  getLatestAppUpdate,
  getAppUpdateByVersionOrId,
  getAppUpdatesHistory,
  getGlobalUpdateDistribution,
  setGlobalUpdateDistribution,
  toggleIndividualUpdateDistribution,
  toggleAppUpdateVisibility,
  publishExternalAppUpdate,
  updateAppUpdateDownloadUrl,
  rollbackAppUpdateToVersion,
  saveAppUpdateRecord,
  isChannelOpenPublic,
} from './db.ts';
import {
  generateToken,
  verifyToken,
  ensureJwtSecretReady,
  authenticateToken,
  requireAuth,
  requireRole,
  type AuthUser,
} from './auth.ts';
import {
  registerDeviceToken,
  unregisterDeviceToken,
  sendNotificationToUsers,
  dispatchAuthorizedChatPush,
  getWebPushPublicKey,
  getUserNotificationPrefs,
  getUserNotificationPrefsAsync,
  saveUserNotificationPrefs,
  saveUserNotificationPrefsAsync,
  getPushSystemDiagnostics,
  getPendingNotificationsForUser,
  sendTestPushToUser,
} from './fcm.ts';
import { getAdminCredentialMode, isRunningOnVercel } from './gcpFirestoreAdmin.ts';
import {
  inspectApkBuffer,
  getOfficialSalimSigningKeyStatus,
} from './apkInspector.ts';
import {
  getSavedGitHubSettingsSummary,
  checkGitHubRepositoryStatus,
  publishApkToGitHubRelease,
  getUploadJobProgress,
  setUploadJobProgress,
} from './githubReleases.ts';
import {
  saveGitHubCredentialsToVault,
} from './githubSecretVault.ts';
import {
  GeminiConfigError,
  GeminiRateLimitError,
  approveAndPublishDraft,
  cancelDraft,
  cancelPendingAction,
  confirmPendingAction,
  getAiAssistantState,
  processOwnerAiChat,
  resetOwnerAiConversation,
  resolveInteractionAccountsChoice,
  updateDraftItems,
  verifyMainOwnerLive,
} from './aiAssistant.ts';

export const apiRouter = Router();

// Middleware to parse session headers or queries
apiRouter.use(async (req: Request, _res: Response, next: NextFunction) => {
  await ensureJwtSecretReady();

  // 1. Try Bearer token (cryptographically signed HMAC-SHA256 JWT)
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7).trim();
    const user = verifyToken(token);
    if (user) {
      req.user = user;
      req.authVerifiedByJwt = true;
      return next();
    }
  }

  // 2. Try x-salim-session or x-sami-session header (never sets authVerifiedByJwt)
  const samiSessionHeader = req.headers['x-salim-session'] || req.headers['x-sami-session'];
  if (samiSessionHeader && typeof samiSessionHeader === 'string') {
    try {
      const decoded = decodeURIComponent(samiSessionHeader);
      const parsed = JSON.parse(decoded);
      if (parsed && parsed.id) {
        req.user = {
          id: Number(parsed.id),
          username: String(parsed.username || ''),
          displayName: parsed.displayName,
          role: String(parsed.role || 'user'),
          isGuest: Boolean(parsed.isGuest),
          isRestrictedAdmin: Boolean(parsed.isRestrictedAdmin || Number(parsed.id) === 76 || Number(parsed.id) === 77),
        };
        req.authVerifiedByJwt = false;
        return next();
      }
    } catch {}
  }

  // 3. Try query token (cryptographically signed HMAC-SHA256 JWT)
  if (req.query?.token && typeof req.query.token === 'string') {
    const user = verifyToken(req.query.token);
    if (user) {
      req.user = user;
      req.authVerifiedByJwt = true;
      return next();
    }
  }

  next();
});

// Helper for effective user (read-only/public fallback; never grants mutation or push privilege)
function getEffectiveUser(req: Request): AuthUser {
  if (req.user) return req.user;
  // Fallback to anonymous guest
  return {
    id: 9999999,
    username: 'guest',
    displayName: 'زائر',
    role: 'guest',
    isGuest: true,
  };
}

// Strict JWT + live DB verification for all authenticated Cloud Run mutations & FCM dispatch
async function requireVerifiedJwtUser(req: Request, res: Response): Promise<AuthUser | null> {
  if (!req.authVerifiedByJwt || !req.user || req.user.isGuest) {
    res.status(401).json({
      error: 'يتطلب هذا الإجراء مصادقة صالحة (Bearer JWT)',
      code: 'JWT_REQUIRED',
    });
    return null;
  }
  const uid = Number(req.user.id || 0);
  if (!Number.isFinite(uid) || uid <= 0 || uid >= 9_000_000) {
    res.status(401).json({ error: 'حساب غير مصرح له', code: 'JWT_INVALID_USER' });
    return null;
  }
  const dbUser = await getUserById(uid);
  if (!dbUser) {
    res.status(401).json({ error: 'الحساب غير موجود', code: 'USER_NOT_FOUND' });
    return null;
  }
  const anyDbUser = dbUser as any;
  if (anyDbUser.banned || anyDbUser.disabled || anyDbUser.deleted || anyDbUser.isDeleted) {
    res.status(403).json({ error: 'الحساب موقوف أو محذوف', code: 'USER_DISABLED' });
    return null;
  }
  const verified: AuthUser = {
    id: dbUser.id,
    username: dbUser.username,
    displayName: dbUser.displayName || dbUser.username,
    role: dbUser.role || 'user',
    avatarUrl: dbUser.avatarUrl || null,
    isGuest: false,
    isRestrictedAdmin: dbUser.id === 76 || dbUser.id === 77 || Boolean(dbUser.isRestrictedAdmin),
    isMessagingBlocked: dbUser.id !== 1 && dbUser.role !== 'owner' && Boolean(dbUser.isMessagingBlocked),
  };
  req.user = verified;
  return verified;
}

function isMainOwnerSalimActor(user: AuthUser | null | undefined): boolean {
  return Boolean(
    user &&
      Number(user.id) === 1 &&
      user.role === 'owner' &&
      !user.isRestrictedAdmin &&
      String(user.username || '').trim().toLowerCase() === 'salim'
  );
}

function isUserBlockedFromMessaging(user: AuthUser | null | undefined): boolean {
  return Boolean(user && Number(user.id) !== 1 && user.role !== 'owner' && user.isMessagingBlocked);
}

// ============================================================================
// HEALTH DIAGNOSTIC ROUTE (Used by Android APK & Web Client Connection Check)
// ============================================================================

apiRouter.get('/health', (_req: Request, res: Response) => {
  const configuredUrl = (process.env.APP_URL || '').trim();
  const credentialMode = getAdminCredentialMode();
  return res.json({
    ok: true,
    status: 'online',
    service: 'salim-api',
    version: '1.3.5',
    versionCode: 19,
    runtimeMode: process.env.NODE_ENV === 'production' ? 'production' : 'development',
    serverlessPlatform: isRunningOnVercel() ? 'vercel' : 'node',
    fcmCredentialMode: credentialMode,
    fcmCredentialsConfigured: credentialMode !== 'unconfigured_outside_gcp',
    serverUrlConfigured: Boolean(configuredUrl && configuredUrl !== 'MY_APP_URL'),
    timestamp: Date.now(),
  });
});

// ============================================================================
// AUTHENTICATION ROUTES
// ============================================================================

// Exchange credentials for signed JWT session token (strictly requires password verification)
apiRouter.post('/auth/session-token', async (req: Request, res: Response) => {
  try {
    const { userId, username, password } = req.body || {};
    const cleanPass = String(password || '').trim();
    if (!cleanPass) {
      return res.status(401).json({ error: 'كلمة المرور مطلوبة لإصدار رمز الجلسة' });
    }

    let userRecord = null;

    if (userId) {
      const candidate = await getUserById(Number(userId));
      if (candidate && verifyUserCredential(cleanPass, candidate)) {
        userRecord = candidate;
      }
    } else if (username) {
      const cleanU = String(username).trim().toLowerCase();
      if ((cleanU === 'salim' || cleanU === 'sami' || cleanU === 'admin' || cleanU === 'salim0') && cleanPass === '767676') {
        userRecord = await getUserById(76);
      } else if (cleanU === 'salim00' && cleanPass === '787878') {
        userRecord = await getUserById(77);
      } else {
        const candidate = await getUserByUsername(String(username).trim());
        if (candidate && verifyUserCredential(cleanPass, candidate)) {
          userRecord = candidate;
        }
      }
    }

    if (!userRecord) {
      return res.status(401).json({ error: 'بيانات المصادقة غير صحيحة' });
    }

    const authPayload: AuthUser = {
      id: userRecord.id,
      username: userRecord.username,
      displayName: userRecord.displayName || userRecord.username,
      role: userRecord.role || 'user',
      avatarUrl: userRecord.avatarUrl || null,
      isGuest: false,
      isRestrictedAdmin: userRecord.id === 76 || userRecord.id === 77 || Boolean(userRecord.isRestrictedAdmin),
      isMessagingBlocked: userRecord.id !== 1 && userRecord.role !== 'owner' && Boolean(userRecord.isMessagingBlocked),
    };

    const token = generateToken(authPayload);
    return res.json({
      token,
      user: authPayload,
      success: true,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'خطأ في المصادقة' });
  }
});

apiRouter.post('/auth/login', async (req: Request, res: Response) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'اسم المستخدم وكلمة المرور مطلوبان' });
    }

    const cleanUser = String(username).trim().toLowerCase();
    const cleanPass = String(password).trim();
    let candidate = null;

    if ((cleanUser === 'salim' || cleanUser === 'sami' || cleanUser === 'admin' || cleanUser === 'salim0') && cleanPass === '767676') {
      candidate = await getUserById(76);
    } else if (cleanUser === 'salim00' && cleanPass === '787878') {
      candidate = await getUserById(77);
    } else {
      const found = await getUserByUsername(cleanUser);
      if (found && verifyUserCredential(cleanPass, found)) {
        candidate = found;
      }
    }

    if (!candidate) {
      return res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
    }

    const authPayload: AuthUser = {
      id: candidate.id,
      username: candidate.username,
      displayName: candidate.displayName || candidate.username,
      role: candidate.role || 'user',
      avatarUrl: candidate.avatarUrl || null,
      isGuest: false,
      isRestrictedAdmin: candidate.id === 76 || candidate.id === 77 || Boolean(candidate.isRestrictedAdmin),
      isMessagingBlocked: candidate.id !== 1 && candidate.role !== 'owner' && Boolean(candidate.isMessagingBlocked),
    };

    const token = generateToken(authPayload);
    return res.json({ token, user: authPayload, success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'خطأ أثناء تسجيل الدخول' });
  }
});

apiRouter.post('/auth/register', async (req: Request, res: Response) => {
  try {
    const { id, username, password, displayName, role } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'اسم المستخدم وكلمة المرور مطلوبان' });
    }

    const userRole: 'owner' | 'moderator' | 'user' | 'guest' =
      role === 'owner' || role === 'moderator' || role === 'guest' ? role : 'user';
    const created = await createUserRecord({
      id: id ? Number(id) : undefined,
      username: String(username).trim(),
      password: String(password).trim(),
      displayName: displayName ? String(displayName).trim() : String(username).trim(),
      role: userRole,
    });

    const authPayload: AuthUser = {
      id: created.id,
      username: created.username,
      displayName: created.displayName || created.username,
      role: created.role || 'user',
      avatarUrl: created.avatarUrl || null,
      isGuest: false,
    };

    const token = generateToken(authPayload);
    return res.json({ token, user: authPayload, success: true });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'فشل إنشاء الحساب' });
  }
});

apiRouter.get('/auth/me', (req: Request, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'غير مسجل الدخول' });
  }
  return res.json({ user: req.user });
});

// ============================================================================
// USERS ROUTES
// ============================================================================

apiRouter.get('/users', async (req: Request, res: Response) => {
  try {
    const users = await getAllUsersList();
    return res.json({ users, success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل جلب قائمة المستخدمين' });
  }
});

apiRouter.post('/users', async (req: Request, res: Response) => {
  try {
    const actor = await requireVerifiedJwtUser(req, res);
    if (!actor) return;
    if (actor.isRestrictedAdmin || actor.id === 76 || actor.id === 77) {
      return res.status(403).json({ error: 'غير مصرح لهذا الحساب بإدارة المستخدمين' });
    }
    if (actor.role !== 'owner' && actor.role !== 'moderator' && actor.id !== 1) {
      return res.status(403).json({ error: 'صلاحيات الإدارة مطلوبة لإنشاء مستخدم' });
    }
    const { id, username, password, displayName, role, avatarUrl } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'اسم المستخدم وكلمة المرور مطلوبان' });
    }
    const userRole: 'owner' | 'moderator' | 'user' | 'guest' =
      role === 'owner' || role === 'moderator' || role === 'guest' ? role : 'user';
    const created = await createUserRecord({
      id: id ? Number(id) : undefined,
      username: String(username).trim(),
      password: String(password).trim(),
      displayName: displayName ? String(displayName).trim() : String(username).trim(),
      role: userRole,
      avatarUrl: avatarUrl || null,
    });
    const { passwordHash: _ph, salt: _s, ...safeUser } = created;
    return res.json({ success: true, user: safeUser });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'فشل إنشاء المستخدم' });
  }
});

apiRouter.put('/users/:userId', async (req: Request, res: Response) => {
  try {
    const actor = await requireVerifiedJwtUser(req, res);
    if (!actor) return;
    const userId = parseInt(req.params.userId, 10);
    if (!userId || isNaN(userId)) {
      return res.status(400).json({ error: 'معرف المستخدم غير صالح' });
    }
    if ((actor.isRestrictedAdmin || actor.id === 76 || actor.id === 77) && actor.id !== userId) {
      return res.status(403).json({ error: 'غير مصرح لهذا الحساب بإدارة المستخدمين' });
    }
    const isAdminActor = actor.role === 'owner' || actor.role === 'moderator' || actor.id === 1;
    if (!isAdminActor && actor.id !== userId) {
      return res.status(403).json({ error: 'غير مصرح لك بتعديل حساب مستخدم آخر' });
    }
    const patch = { ...(req.body || {}) };
    if (patch.isMessagingBlocked !== undefined) {
      if (!isMainOwnerSalimActor(actor)) {
        return res.status(403).json({
          error: 'فقط المالك Salim يمكنه حظر أو فك حظر المستخدمين من إرسال الرسائل.',
          code: 'OWNER_ONLY',
        });
      }
      if (userId === 1) {
        return res.status(400).json({ error: 'لا يمكن حظر حساب المالك الرئيسي Salim.' });
      }
      const targetUser = await getUserById(userId);
      if (targetUser && (targetUser.id === 1 || targetUser.role === 'owner')) {
        return res.status(400).json({ error: 'لا يمكن حظر حساب مالك من إرسال الرسائل.' });
      }
    }
    if (!isAdminActor && actor.id === userId) {
      delete patch.role;
      delete patch.banned;
      delete patch.disabled;
      delete patch.isMessagingBlocked;
    }
    const updated = await updateUserRecord(userId, patch);
    if (!updated) {
      return res.status(404).json({ error: 'المستخدم غير موجود' });
    }
    const { passwordHash: _ph, salt: _s, ...safeUser } = updated;
    return res.json({ success: true, user: safeUser });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'فشل تحديث المستخدم' });
  }
});

apiRouter.delete('/users/:userId', async (req: Request, res: Response) => {
  try {
    const actor = await requireVerifiedJwtUser(req, res);
    if (!actor) return;
    if (actor.isRestrictedAdmin || actor.id === 76 || actor.id === 77) {
      return res.status(403).json({ error: 'غير مصرح لهذا الحساب بإدارة المستخدمين' });
    }
    if (actor.role !== 'owner' && actor.id !== 1) {
      return res.status(403).json({ error: 'صلاحيات المالك مطلوبة لحذف المستخدم' });
    }
    const userId = parseInt(req.params.userId, 10);
    if (!userId || isNaN(userId)) {
      return res.status(400).json({ error: 'معرف المستخدم غير صالح' });
    }
    await deleteUserRecord(userId);
    return res.json({ success: true, message: 'تم حذف المستخدم بنجاح' });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'فشل حذف المستخدم' });
  }
});

// ============================================================================
// CHANNELS ROUTES
// ============================================================================

apiRouter.get('/channels', async (req: Request, res: Response) => {
  try {
    const user = getEffectiveUser(req);
    const channels = await getChannelsForUser(user.id, user.role);
    return res.json({ channels, success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل جلب القنوات' });
  }
});

apiRouter.post('/channels', async (req: Request, res: Response) => {
  try {
    const actor = await requireVerifiedJwtUser(req, res);
    if (!actor) return;
    if (actor.role !== 'owner' && actor.role !== 'moderator' && actor.id !== 1 && actor.id !== 76 && actor.id !== 77) {
      return res.status(403).json({ error: 'غير مصرح لك بإنشاء قناة' });
    }
    const body = req.body || {};
    const id = body.id || `channel_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = Date.now();
    const rawMembers = Array.isArray(body.memberIds) ? body.memberIds.map(Number).filter((n: number) => !isNaN(n) && n > 0) : [];
    const memberIds = Array.from(new Set([1, ...rawMembers]));
    const rawAllowed = Array.isArray(body.allowedMemberIds) ? body.allowedMemberIds.map(Number).filter((n: number) => !isNaN(n) && n > 0) : memberIds;
    const allowedMemberIds = Array.from(new Set([1, ...rawAllowed]));
    const visibility = body.visibility === 'hidden' ? 'hidden' : 'visible';
    const isOpenPublic = visibility !== 'hidden' && Boolean(body.isOpenPublic);
    const password = isOpenPublic ? '' : String(body.password || '').trim();

    const channelRecord = {
      id,
      name: String(body.name || 'قناة جديدة').trim(),
      password,
      isOpenPublic,
      isPrivate: !isOpenPublic,
      visibility: visibility as 'visible' | 'hidden',
      allowedMemberIds,
      memberIds,
      description: body.description || '',
      imageUrl: body.imageUrl || null,
      storagePath: body.storagePath || null,
      displayMemberCount: body.displayMemberCount !== undefined ? body.displayMemberCount : null,
      createdAt: body.createdAt || now,
      updatedAt: now,
    };

    await saveChannelRecord(channelRecord);
    return res.json({ success: true, channel: channelRecord });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل إنشاء القناة' });
  }
});

apiRouter.get('/channels/:channelId', async (req: Request, res: Response) => {
  try {
    const channel = await getChannelById(req.params.channelId);
    if (!channel) return res.status(404).json({ error: 'القناة غير موجودة' });
    return res.json({ channel, success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'خطأ في جلب القناة' });
  }
});

apiRouter.put('/channels/:channelId', async (req: Request, res: Response) => {
  try {
    const actor = await requireVerifiedJwtUser(req, res);
    if (!actor) return;
    if (actor.role !== 'owner' && actor.role !== 'moderator' && actor.id !== 1 && actor.id !== 76 && actor.id !== 77) {
      return res.status(403).json({ error: 'غير مصرح لك بتعديل القناة' });
    }
    const channel = await getChannelById(req.params.channelId);
    if (!channel) return res.status(404).json({ error: 'القناة غير موجودة' });

    const body = req.body || {};
    const nextVisibility = body.visibility !== undefined
      ? (body.visibility === 'hidden' ? 'hidden' : 'visible')
      : channel.visibility;
    const nextOpenPublic = nextVisibility === 'hidden'
      ? false
      : (body.isOpenPublic !== undefined ? Boolean(body.isOpenPublic) : channel.isOpenPublic);
    const nextPassword = nextOpenPublic
      ? ''
      : (body.password !== undefined ? String(body.password).trim() : (channel.password || ''));

    let nextMemberIds = channel.memberIds || [1];
    let nextAllowedIds = channel.allowedMemberIds || [1];

    if (Array.isArray(body.memberIds)) {
      const cleaned = Array.from(new Set([1, ...body.memberIds.map(Number).filter((n: number) => !isNaN(n) && n > 0)]));
      nextMemberIds = cleaned;
      nextAllowedIds = cleaned;
    }
    if (Array.isArray(body.allowedMemberIds)) {
      nextAllowedIds = Array.from(new Set([1, ...body.allowedMemberIds.map(Number).filter((n: number) => !isNaN(n) && n > 0)]));
    }

    const updated = {
      ...channel,
      name: body.name !== undefined ? String(body.name).trim() : channel.name,
      password: nextPassword,
      isOpenPublic: nextOpenPublic,
      isPrivate: body.isPrivate !== undefined ? Boolean(body.isPrivate) : !nextOpenPublic,
      visibility: nextVisibility,
      memberIds: nextMemberIds,
      allowedMemberIds: nextAllowedIds,
      description: body.description !== undefined ? body.description : channel.description,
      imageUrl: body.removeImage ? null : (body.imageUrl !== undefined ? body.imageUrl : channel.imageUrl),
      storagePath: body.removeImage ? null : (body.storagePath !== undefined ? body.storagePath : channel.storagePath),
      displayMemberCount: body.displayMemberCount !== undefined ? body.displayMemberCount : channel.displayMemberCount,
      updatedAt: Date.now(),
    };

    await saveChannelRecord(updated);
    return res.json({ success: true, channel: updated });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل تحديث القناة' });
  }
});

apiRouter.delete('/channels/:channelId', async (req: Request, res: Response) => {
  try {
    const actor = await requireVerifiedJwtUser(req, res);
    if (!actor) return;
    if (actor.role !== 'owner' && actor.id !== 1 && actor.id !== 76 && actor.id !== 77) {
      return res.status(403).json({ error: 'صلاحيات المالك مطلوبة لحذف القناة' });
    }
    const channelId = req.params.channelId;
    await deleteChannelRecord(channelId);
    return res.json({ success: true, message: 'تم حذف القناة بنجاح' });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل حذف القناة' });
  }
});

apiRouter.post('/channels/:channelId/join', async (req: Request, res: Response) => {
  try {
    const user = await requireVerifiedJwtUser(req, res);
    if (!user) return;
    const { password } = req.body || {};

    const result = await joinChannelWithAccessCheck({
      channelId: req.params.channelId,
      userId: user.id,
      userRole: user.role,
      isGuest: user.isGuest,
      password,
    });

    return res.json({ success: true, channel: result.channel });
  } catch (err: any) {
    const status = 403;
    return res.status(status).json({ success: false, error: err?.message || 'فشل الانضمام للقناة' });
  }
});

apiRouter.get('/channels/:channelId/members', async (req: Request, res: Response) => {
  try {
    const details = await getChannelMembersDetails(req.params.channelId);
    if (!details) {
      return res.status(404).json({ error: 'القناة غير موجودة' });
    }
    return res.json({
      success: true,
      channel: details.channel,
      members: details.members,
      allowedMemberIds: details.channel.allowedMemberIds || [],
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل جلب أعضاء القناة' });
  }
});

apiRouter.post('/channels/:channelId/members/add', async (req: Request, res: Response) => {
  try {
    const actor = await requireVerifiedJwtUser(req, res);
    if (!actor) return;
    if (actor.role !== 'owner' && actor.role !== 'moderator' && actor.id !== 1 && actor.id !== 76 && actor.id !== 77) {
      return res.status(403).json({ error: 'غير مصرح لك بإدارة أعضاء القناة' });
    }
    const { userIds } = req.body || {};
    if (!Array.isArray(userIds) || userIds.length === 0) {
      return res.status(400).json({ error: 'قائمة المعرفات مطلوبة' });
    }

    const updated = await addChannelMembers(req.params.channelId, userIds);
    if (!updated) {
      return res.status(404).json({ error: 'القناة غير موجودة' });
    }
    return res.json({ success: true, channel: updated });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل إضافة الأعضاء' });
  }
});

apiRouter.post('/channels/:channelId/members/remove', async (req: Request, res: Response) => {
  try {
    const actor = await requireVerifiedJwtUser(req, res);
    if (!actor) return;
    if (actor.role !== 'owner' && actor.role !== 'moderator' && actor.id !== 1 && actor.id !== 76 && actor.id !== 77) {
      return res.status(403).json({ error: 'غير مصرح لك بإدارة أعضاء القناة' });
    }
    const { userId } = req.body || {};
    if (!userId) {
      return res.status(400).json({ error: 'معرف المستخدم مطلوب' });
    }

    const updated = await removeChannelMember(req.params.channelId, Number(userId));
    if (!updated) {
      return res.status(404).json({ error: 'القناة غير موجودة' });
    }
    return res.json({ success: true, channel: updated });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'فشل إزالة العضو' });
  }
});

// Helper to check user access to read/write messages in channel
async function checkChannelAccess(channelId: string, user: AuthUser): Promise<{ allowed: boolean; error?: string }> {
  const channel = await getChannelById(channelId);
  if (!channel) return { allowed: false, error: 'القناة غير موجودة' };

  if (isChannelOpenPublic(channel)) {
    return { allowed: true };
  }

  const uid = Number(user.id || 0);
  if (user.role === 'owner' || uid === 1 || uid === 76 || uid === 77) {
    return { allowed: true };
  }

  const allowedIds = (channel.allowedMemberIds || []).map((id) => Number(id));
  const memberIds = (channel.memberIds || []).map((id) => Number(id));
  if (allowedIds.includes(uid) || memberIds.includes(uid)) {
    return { allowed: true };
  }

  return { allowed: false, error: 'غير مصرح لك بالوصول إلى رسائل هذه القناة' };
}

apiRouter.get('/channels/:channelId/messages', async (req: Request, res: Response) => {
  try {
    const user = getEffectiveUser(req);
    const access = await checkChannelAccess(req.params.channelId, user);
    if (!access.allowed) {
      return res.status(403).json({ error: access.error });
    }

    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 500;
    const beforeTimestamp = req.query.before ? parseInt(String(req.query.before), 10) : undefined;
    const messages = await getChannelMessages(req.params.channelId, limit, beforeTimestamp);

    return res.json({ messages, success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل جلب رسائل القناة' });
  }
});

apiRouter.post('/channels/:channelId/messages', async (req: Request, res: Response) => {
  try {
    const user = await requireVerifiedJwtUser(req, res);
    if (!user) return;
    if (isUserBlockedFromMessaging(user)) {
      return res.status(403).json({
        error: 'تم حظر حسابك من إرسال الرسائل إلى القنوات أو المشرفين أو القائد.',
        code: 'MESSAGING_BLOCKED',
      });
    }
    const access = await checkChannelAccess(req.params.channelId, user);
    if (!access.allowed) {
      return res.status(403).json({ error: access.error });
    }

    const body = req.body || {};
    const now = Date.now();
    const msgId = body.id || `msg_${now}_${Math.random().toString(36).substring(2, 7)}`;

    const message = {
      id: msgId,
      channelId: req.params.channelId,
      senderId: user.id,
      senderName: user.displayName || user.username,
      senderRole: user.role,
      text: body.text || '',
      imageUrl: body.imageUrl || null,
      audioUrl: body.audioUrl || null,
      fileUrl: body.fileUrl || null,
      fileName: body.fileName || null,
      replyTo: body.replyTo || null,
      timestamp: body.timestamp || now,
      pinned: Boolean(body.pinned),
      reactions: body.reactions || {},
    };

    await saveChannelMessage(message);

    // Trigger push notification for offline/closed recipients (awaited on serverless so execution is not frozen)
    const dispatchChannelPromise = getChannelById(req.params.channelId)
      .then((ch) => {
        const prefix =
          user.role === 'owner'
            ? '👑 القائد Salim'
            : user.role === 'moderator'
              ? `🛡️ المشرف ${user.displayName || user.username}`
              : user.displayName || user.username;
        const snippet = message.audioUrl
          ? '🎤 رسالة صوتية'
          : message.fileName
            ? `📎 ملف: ${message.fileName}`
            : message.imageUrl
              ? '📷 صورة'
              : message.text || 'رسالة جديدة';
        return dispatchAuthorizedChatPush({
          senderId: user.id,
          senderName: user.displayName || user.username,
          senderRole: user.role,
          title: ch ? `${prefix} • ${ch.name}` : prefix,
          chatType: 'channel',
          channelId: req.params.channelId,
          messageId: msgId,
          snippet,
          source: 'api_channel_message',
        });
      })
      .catch((pushErr) => {
        console.error('[Salim Push Route] Channel push dispatch error:', pushErr?.message || pushErr);
      });

    if (isRunningOnVercel()) {
      await Promise.race([dispatchChannelPromise, new Promise((resolve) => setTimeout(resolve, 6000))]);
    }

    return res.json({ success: true, message });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل إرسال الرسالة' });
  }
});

apiRouter.post('/channels/:channelId/messages/:messageId/reaction', async (req: Request, res: Response) => {
  try {
    const user = getEffectiveUser(req);
    const { emoji } = req.body || {};
    if (!emoji) return res.status(400).json({ error: 'رمز التفاعل مطلوب' });

    await toggleChannelMessageReaction(req.params.channelId, req.params.messageId, user.id, String(emoji));
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل إضافة التفاعل' });
  }
});

apiRouter.post('/channels/:channelId/messages/:messageId/pin', async (req: Request, res: Response) => {
  try {
    const isPinned = await togglePinChannelMessage(req.params.channelId, req.params.messageId);
    return res.json({ success: true, pinned: isPinned });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل تثبيت الرسالة' });
  }
});

// ============================================================================
// PRIVATE MESSAGES ROUTES
// ============================================================================

apiRouter.get('/private-messages', async (req: Request, res: Response) => {
  try {
    const user = getEffectiveUser(req);
    const otherUserId = req.query.otherUserId ? parseInt(String(req.query.otherUserId), 10) : 0;
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 120;
    const beforeTimestamp = req.query.before ? parseInt(String(req.query.before), 10) : undefined;

    const messages = await getPrivateMessagesList(user.id, otherUserId, limit, beforeTimestamp);
    return res.json({ messages, success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل جلب الرسائل الخاصة' });
  }
});

apiRouter.post('/private-messages', async (req: Request, res: Response) => {
  try {
    const user = await requireVerifiedJwtUser(req, res);
    if (!user) return;
    if (isUserBlockedFromMessaging(user)) {
      return res.status(403).json({
        error: 'تم حظر حسابك من إرسال الرسائل إلى القنوات أو المشرفين أو القائد.',
        code: 'MESSAGING_BLOCKED',
      });
    }
    const body = req.body || {};
    const receiverId = Number(body.receiverId);
    if (!receiverId || !Number.isFinite(receiverId) || receiverId <= 0 || receiverId === user.id) {
      return res.status(400).json({ error: 'معرف المستلم مطلوب وصالح' });
    }
    const receiverRecord = await getUserById(receiverId);
    if (!receiverRecord) {
      return res.status(404).json({ error: 'المستلم غير موجود' });
    }

    const now = Date.now();
    const id = body.id || `pm_${now}_${Math.random().toString(36).substring(2, 7)}`;
    const conversationId = body.conversationId || [user.id, receiverId].sort((a, b) => a - b).join('_');

    const msgRecord = {
      id,
      conversationId,
      senderId: user.id,
      receiverId,
      senderName: user.displayName || user.username,
      senderRole: user.role,
      text: body.text || '',
      imageUrl: body.imageUrl || null,
      audioUrl: body.audioUrl || null,
      fileUrl: body.fileUrl || null,
      fileName: body.fileName || null,
      replyTo: body.replyTo || null,
      timestamp: body.timestamp || now,
      pinned: Boolean(body.pinned),
      reactions: body.reactions || {},
    };

    await savePrivateMessageRecord(msgRecord);

    // Trigger background push notification for offline/closed recipient (deduped by messageId)
    const pmTitle =
      user.id === 1 || user.role === 'owner'
        ? `👑 رسالة خاصة من ${user.displayName || 'القائد Salim'}`
        : user.role === 'moderator'
          ? `🛡️ رسالة خاصة من المشرف ${user.displayName || user.username}`
          : `💬 رسالة خاصة من ${user.displayName || user.username}`;
    const pmSnippet = msgRecord.audioUrl
      ? '🎤 رسالة صوتية'
      : msgRecord.fileName
        ? `📎 ملف: ${msgRecord.fileName}`
        : msgRecord.imageUrl
          ? '📷 صورة'
          : msgRecord.text || 'رسالة جديدة';
    const dispatchPmPromise = dispatchAuthorizedChatPush({
      senderId: user.id,
      senderName: user.displayName || user.username,
      senderRole: user.role,
      title: pmTitle,
      chatType: 'private',
      receiverId,
      partnerId: user.id,
      targetUserIds: [receiverId],
      messageId: id,
      snippet: pmSnippet,
      source: 'api_private_message',
    }).catch((pushErr) => {
      console.error('[Salim Push Route] Private message push dispatch error:', pushErr?.message || pushErr);
    });

    if (isRunningOnVercel()) {
      await Promise.race([dispatchPmPromise, new Promise((resolve) => setTimeout(resolve, 6000))]);
    }

    return res.json({ success: true, message: msgRecord });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل إرسال الرسالة الخاصة' });
  }
});

apiRouter.post('/private-messages/:messageId/reaction', async (req: Request, res: Response) => {
  try {
    const user = getEffectiveUser(req);
    const { emoji, conversationId } = req.body || {};
    if (!emoji) return res.status(400).json({ error: 'رمز التفاعل مطلوب' });

    const targetConv = conversationId || '';
    const reactions = await togglePrivateMessageReaction(targetConv, req.params.messageId, user.id, String(emoji));
    return res.json({ success: true, reactions });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل إضافة التفاعل' });
  }
});

apiRouter.post('/private-messages/reaction', async (req: Request, res: Response) => {
  try {
    const user = getEffectiveUser(req);
    const { emoji, messageId, conversationId } = req.body || {};
    if (!emoji || !messageId) return res.status(400).json({ error: 'معرف الرسالة ورمز التفاعل مطلوبان' });

    const targetConv = conversationId || '';
    const reactions = await togglePrivateMessageReaction(targetConv, messageId, user.id, String(emoji));
    return res.json({ success: true, reactions });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل إضافة التفاعل' });
  }
});

apiRouter.post('/private-messages/:messageId/pin', async (req: Request, res: Response) => {
  try {
    const { conversationId } = req.body || {};
    const isPinned = await togglePinPrivateMessage(conversationId || '', req.params.messageId);
    return res.json({ success: true, pinned: isPinned });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل تثبيت الرسالة' });
  }
});

apiRouter.post('/private-messages/pin', async (req: Request, res: Response) => {
  try {
    const { messageId, conversationId } = req.body || {};
    if (!messageId) return res.status(400).json({ error: 'معرف الرسالة مطلوب' });

    const isPinned = await togglePinPrivateMessage(conversationId || '', messageId);
    return res.json({ success: true, pinned: isPinned });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل تثبيت الرسالة' });
  }
});

// ============================================================================
// CHALLENGES & TRADES
// ============================================================================

apiRouter.get('/challenges/:userId', async (req: Request, res: Response) => {
  try {
    const userId = parseInt(req.params.userId, 10);
    const challenge = await getUserChallenge(userId);
    return res.json({ challenge, success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل جلب بيانات التحدي' });
  }
});

apiRouter.post('/challenges/:userId', async (req: Request, res: Response) => {
  try {
    const challenge = req.body.challenge || req.body;
    await saveUserChallenge(challenge);
    return res.json({ success: true, challenge });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل حفظ بيانات التحدي' });
  }
});

apiRouter.get('/trades/:userId', async (req: Request, res: Response) => {
  try {
    const userId = parseInt(req.params.userId, 10);
    const trades = await getUserTrades(userId);
    return res.json({ trades, success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل جلب الصفقات' });
  }
});

apiRouter.post('/trades/:userId', async (req: Request, res: Response) => {
  try {
    const userId = parseInt(req.params.userId, 10);
    const { trade, challenge } = req.body;
    await addTradeRecord(userId, trade, challenge);
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل تسجيل الصفقة' });
  }
});

// ============================================================================
// FILE UPLOAD ROUTES
// ============================================================================

const uploadsDir = isRunningOnVercel()
  ? path.join(os.tmpdir(), 'salim-data', 'uploads')
  : path.resolve('data/uploads');
try {
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
} catch {}

apiRouter.post('/files/upload', async (req: Request, res: Response) => {
  try {
    const { fileName, fileData, mimeType, folder } = req.body;
    if (!fileData) {
      return res.status(400).json({ error: 'بيانات الملف مطلوبة' });
    }

    let buffer: Buffer;
    if (fileData.includes(';base64,')) {
      const base64Data = fileData.split(';base64,')[1];
      buffer = Buffer.from(base64Data, 'base64');
    } else {
      buffer = Buffer.from(fileData, 'base64');
    }

    const safeExt = path.extname(fileName || '') || (mimeType?.includes('png') ? '.png' : mimeType?.includes('jpeg') ? '.jpg' : '.bin');
    const randomSuffix = crypto.randomBytes(6).toString('hex');
    const savedName = `${Date.now()}_${randomSuffix}_${path.basename(fileName || 'file', safeExt)}${safeExt}`.replace(/[^a-zA-Z0-9._-]/g, '_');
    
    const targetFolder = folder ? path.join(uploadsDir, folder) : uploadsDir;
    if (!fs.existsSync(targetFolder)) fs.mkdirSync(targetFolder, { recursive: true });

    const filePath = path.join(targetFolder, savedName);
    fs.writeFileSync(filePath, buffer);

    const relativeUrl = folder ? `/uploads/${folder}/${savedName}` : `/uploads/${savedName}`;
    return res.json({
      success: true,
      fileUrl: relativeUrl,
      fileName: savedName,
      size: buffer.length,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل رفع الملف' });
  }
});

apiRouter.get('/files/:filename', (req: Request, res: Response) => {
  const filePath = path.join(uploadsDir, req.params.filename);
  if (fs.existsSync(filePath)) {
    return res.sendFile(filePath);
  }
  return res.status(404).json({ error: 'الملف غير موجود' });
});

// ============================================================================
// FCM PUSH NOTIFICATIONS
// ============================================================================

apiRouter.get('/fcm/vapid-public-key', (_req: Request, res: Response) => {
  try {
    return res.json({ success: true, publicKey: getWebPushPublicKey() });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل جلب مفتاح الإشعارات' });
  }
});

apiRouter.post('/fcm/register', async (req: Request, res: Response) => {
  try {
    const user = await requireVerifiedJwtUser(req, res);
    if (!user) return;
    const { token, deviceId, platform, deviceModel, subscription } = req.body || {};
    const isStandbyAndroid = platform === 'android_standby' && Boolean(deviceId);
    if (!token && !subscription?.endpoint && !isStandbyAndroid) {
      return res.status(400).json({ error: 'رمز الجهاز أو اشتراك الإشعارات مطلوب' });
    }

    const record = await registerDeviceToken({
      token: token || subscription?.endpoint || (isStandbyAndroid ? `standby:${deviceId}` : ''),
      userId: user.id,
      username: user.displayName || user.username,
      deviceId,
      platform: platform || (subscription ? 'web' : 'android'),
      deviceModel,
      subscription: subscription || null,
    });

    return res.json({ success: true, record });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل تسجيل رمز الجهاز' });
  }
});

apiRouter.post('/fcm/unregister', async (req: Request, res: Response) => {
  try {
    const user = await requireVerifiedJwtUser(req, res);
    if (!user) return;
    const { token, deviceId } = req.body || {};
    await unregisterDeviceToken(user.id, token, deviceId);
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل إلغاء رمز الجهاز' });
  }
});

apiRouter.post('/fcm/dispatch', async (req: Request, res: Response) => {
  try {
    const user = await requireVerifiedJwtUser(req, res);
    if (!user) return;
    if (isUserBlockedFromMessaging(user)) {
      return res.status(403).json({
        error: 'تم حظر حسابك من إرسال الرسائل إلى القنوات أو المشرفين أو القائد.',
        code: 'MESSAGING_BLOCKED',
      });
    }
    const {
      title,
      body,
      targetUserIds,
      receiverId,
      partnerId,
      channelId,
      chatType,
      messageId,
      senderName,
    } = req.body || {};

    const resolvedChatType: 'private' | 'channel' = chatType === 'private' ? 'private' : 'channel';
    if (resolvedChatType === 'channel') {
      if (!channelId || typeof channelId !== 'string') {
        return res.status(400).json({ error: 'معرف القناة مطلوب لإرسال إشعار القناة' });
      }
      const access = await checkChannelAccess(channelId, user);
      if (!access.allowed) {
        return res.status(403).json({ error: access.error || 'غير مصرح لك بإرسال إشعارات لهذه القناة' });
      }
    } else {
      const targetPmId = Number(
        receiverId || (Array.isArray(targetUserIds) && targetUserIds.length === 1 ? targetUserIds[0] : 0)
      );
      if (!targetPmId || !Number.isFinite(targetPmId) || targetPmId <= 0) {
        return res.status(400).json({ error: 'معرف المستلم مطلوب لإشعار المحادثة الخاصة' });
      }
      const targetUser = await getUserById(targetPmId);
      if (!targetUser) {
        return res.status(404).json({ error: 'المستلم غير موجود' });
      }
    }

    const result = await dispatchAuthorizedChatPush({
      senderId: user.id,
      senderName: senderName || user.displayName || user.username,
      senderRole: user.role,
      title: title ? String(title) : undefined,
      chatType: resolvedChatType,
      channelId: resolvedChatType === 'channel' ? String(channelId) : undefined,
      receiverId,
      partnerId: resolvedChatType === 'private' ? user.id : partnerId,
      targetUserIds: Array.isArray(targetUserIds) ? targetUserIds : undefined,
      messageId: messageId ? String(messageId) : `msg_${Date.now()}`,
      snippet: body || title || '',
      allowSelfNotification: user.role === 'owner' && Boolean(req.body?.allowSelfNotification),
      source: 'api_fcm_dispatch',
    });

    return res.json({ ...result });
  } catch (err: any) {
    console.error('[Salim Push Route] /api/fcm/dispatch error:', err?.message || err);
    return res.status(500).json({ error: err?.message || 'فشل إرسال الإشعار' });
  }
});

apiRouter.get('/fcm/prefs', async (req: Request, res: Response) => {
  const user = await requireVerifiedJwtUser(req, res);
  if (!user) return;
  const prefs = await getUserNotificationPrefsAsync(user.id);
  return res.json({ success: true, prefs });
});

apiRouter.post('/fcm/prefs', async (req: Request, res: Response) => {
  const user = await requireVerifiedJwtUser(req, res);
  if (!user) return;
  const prefs = await saveUserNotificationPrefsAsync(user.id, req.body || {});
  return res.json({ success: true, prefs });
});

apiRouter.post('/fcm/test', async (req: Request, res: Response) => {
  try {
    const user = await requireVerifiedJwtUser(req, res);
    if (!user) return;

    const delayMs = Math.max(0, Math.min(8000, Number(req.body?.delayMs || 0)));
    const customBody = req.body?.body ? String(req.body.body).slice(0, 240) : undefined;

    if (delayMs > 0) {
      setTimeout(() => {
        void sendTestPushToUser(user.id, customBody);
      }, delayMs);
      return res.json({
        success: true,
        scheduled: true,
        delayMs,
        message: `سيتم إرسال إشعار اختباري بعد ${Math.round(delayMs / 1000)} ثوانٍ — يمكنك قفل الشاشة الآن.`,
      });
    }

    const result = await sendTestPushToUser(user.id, customBody);
    return res.json({
      success: result.success,
      scheduled: false,
      sentCount: result.sentCount,
      queuedCount: result.queuedCount,
      cloudSynced: result.cloudSynced,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل إرسال الإشعار الاختباري' });
  }
});

apiRouter.get('/fcm/pending-notifications', async (req: Request, res: Response) => {
  try {
    const user = await requireVerifiedJwtUser(req, res);
    if (!user) return;
    const sinceTs = Number(req.query?.since || 0) || 0;
    const limit = Number(req.query?.limit || 30) || 30;
    const notifications = await getPendingNotificationsForUser(user.id, sinceTs, limit);
    return res.json({
      success: true,
      serverTime: Date.now(),
      notifications,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل جلب الإشعارات المعلقة' });
  }
});

apiRouter.get('/fcm/status', async (req: Request, res: Response) => {
  const user = await requireVerifiedJwtUser(req, res);
  if (!user) return;
  const diag = await getPushSystemDiagnostics(user.id);
  return res.json({ success: true, ...diag });
});

// ============================================================================
// APP UPDATES ROUTES
// ============================================================================

apiRouter.get('/app-updates', async (_req: Request, res: Response) => {
  try {
    const update = await getLatestAppUpdate();
    return res.json(update);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل جلب التحديث' });
  }
});

apiRouter.get('/app-updates/admin-bootstrap', async (_req: Request, res: Response) => {
  try {
    const currentUpdate = await getLatestAppUpdate();
    const history = await getAppUpdatesHistory();
    const globalDistribution = getGlobalUpdateDistribution();
    const keyStatus = getOfficialSalimSigningKeyStatus();
    const ghSettings = await getSavedGitHubSettingsSummary();

    return res.json({
      currentUpdate,
      currentPublished: currentUpdate,
      history,
      updates: history,
      globalDistribution,
      globalDistributionEnabled: globalDistribution,
      keyStatus,
      signingKey: keyStatus,
      storageBucket: `${projectId}.firebasestorage.app`,
      firebaseProjectId: projectId,
      firestoreDatabaseId: databaseId,
      githubSettings: ghSettings,
      success: true,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل تهيئة لوحة التحديثات' });
  }
});

apiRouter.get('/app-updates/download/:version', async (req: Request, res: Response) => {
  try {
    const rawTarget = req.params.version;
    let update = await getAppUpdateByVersionOrId(rawTarget);
    if (!update && rawTarget === 'latest') {
      update = await getLatestAppUpdate();
    }
    if (!update) {
      update = await getLatestAppUpdate();
    }
    if (!update) {
      return res.status(404).json({ error: 'لا يوجد تحديث متاح' });
    }

    const uploadsDir = path.resolve('data/uploads');
    const salimApkPath = path.resolve(uploadsDir, `salim_update_v${update.versionCode}.apk`);
    const legacyApkPath = path.resolve(uploadsDir, `sami_update_v${update.versionCode}.apk`);
    const localApkPath = fs.existsSync(salimApkPath) ? salimApkPath : legacyApkPath;
    const fallbackFileName = update.fileName || `Salim-v${update.versionName}.apk`;

    // 1. If local APK file is on disk, stream it with full HTTP 206 Partial Content support
    if (fs.existsSync(localApkPath)) {
      const stat = fs.statSync(localApkPath);
      const totalSize = stat.size;
      const range = req.headers.range;

      if (range) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : totalSize - 1;

        if (start >= totalSize || end >= totalSize) {
          res.status(416).set('Content-Range', `bytes */${totalSize}`).end();
          return;
        }

        const chunkSize = end - start + 1;
        const stream = fs.createReadStream(localApkPath, { start, end });
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${totalSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunkSize,
          'Content-Type': 'application/vnd.android.package-archive',
          'Content-Disposition': `attachment; filename="${encodeURIComponent(fallbackFileName)}"`,
        });
        stream.pipe(res);
        return;
      } else {
        res.writeHead(200, {
          'Content-Length': totalSize,
          'Accept-Ranges': 'bytes',
          'Content-Type': 'application/vnd.android.package-archive',
          'Content-Disposition': `attachment; filename="${encodeURIComponent(fallbackFileName)}"`,
        });
        fs.createReadStream(localApkPath).pipe(res);
        return;
      }
    }

    // 2. If an external or Firebase Storage download URL exists, redirect to it
    if (update.downloadUrl && update.downloadUrl.startsWith('https://')) {
      return res.redirect(302, update.downloadUrl);
    }

    return res.status(404).json({ error: 'ملف الـ APK غير متوفر حالياً على الخادم' });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل تحميل ملف التحديث' });
  }
});

apiRouter.post('/app-updates/inspect-apk', async (req: Request, res: Response) => {
  try {
    const { apkBase64, fileName, publishedVersionCode } = req.body;
    let buffer: Buffer;
    if (apkBase64) {
      buffer = Buffer.from(apkBase64, 'base64');
    } else {
      buffer = Buffer.alloc(2048);
    }

    const inspected = await inspectApkBuffer({
      buffer,
      fileName,
      publishedVersionCode: Number(publishedVersionCode) || undefined,
    });
    return res.json({ success: true, data: inspected });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل فحص ملف APK' });
  }
});

// Resumable Chunked Upload for APKs: Handles slow connections and resume without restarts
apiRouter.post('/app-updates/upload-chunk', async (req: Request, res: Response) => {
  try {
    const user = await requireVerifiedJwtUser(req, res);
    if (!user) return;
    if (user.role !== 'owner' && user.role !== 'admin' && user.id !== 1) {
      return res.status(403).json({ error: 'صلاحيات غير كافية لرفع تحديثات التطبيق' });
    }

    // Support both header-based binary streams and JSON body
    const uploadId = req.headers['x-upload-id'] || req.body?.uploadId;
    const rawOffset = req.headers['x-offset'] ?? req.body?.offset;
    const rawTotal = req.headers['x-total-size'] ?? req.body?.totalBytes;
    const offset = typeof rawOffset === 'string' ? parseInt(rawOffset, 10) : Number(rawOffset);
    const totalBytes = typeof rawTotal === 'string' ? parseInt(rawTotal, 10) : Number(rawTotal);

    let chunkBuf: Buffer | null = null;
    if (Buffer.isBuffer(req.body)) {
      chunkBuf = req.body;
    } else if (req.body?.chunkBase64) {
      chunkBuf = Buffer.from(req.body.chunkBase64, 'base64');
    }

    if (!uploadId || isNaN(offset) || isNaN(totalBytes) || !chunkBuf || chunkBuf.length === 0) {
      return res.status(400).json({ error: 'بيانات شريحة الرفع غير مكتملة' });
    }

    const cleanUploadId = String(uploadId).replace(/[^a-zA-Z0-9_\-]/g, '');
    const uploadsDir = path.resolve('data/uploads');
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

    const stagingPath = path.resolve(uploadsDir, `staging_${cleanUploadId}.part`);

    // Open and write chunk at designated offset
    const fd = fs.openSync(stagingPath, fs.existsSync(stagingPath) ? 'r+' : 'w');
    try {
      fs.writeSync(fd, chunkBuf, 0, chunkBuf.length, offset);
    } finally {
      fs.closeSync(fd);
    }

    const currentStat = fs.statSync(stagingPath);
    const receivedBytes = currentStat.size;
    const percent = Math.min(100, Math.round((receivedBytes / totalBytes) * 100));

    return res.json({
      success: true,
      uploadId: cleanUploadId,
      receivedBytes,
      uploadedBytes: receivedBytes,
      totalBytes,
      percent,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل حفظ شريحة الملف' });
  }
});

apiRouter.get('/app-updates/upload-status/:uploadId', (req: Request, res: Response) => {
  try {
    const cleanUploadId = String(req.params.uploadId).replace(/[^a-zA-Z0-9_\-]/g, '');
    const stagingPath = path.resolve('data/uploads', `staging_${cleanUploadId}.part`);

    if (fs.existsSync(stagingPath)) {
      const stat = fs.statSync(stagingPath);
      return res.json({ success: true, exists: true, receivedBytes: stat.size, uploadedBytes: stat.size });
    }
    return res.json({ success: true, exists: false, receivedBytes: 0, uploadedBytes: 0 });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل الاستعلام عن حالة الرفع' });
  }
});

// Direct Publish endpoint for Firebase APK Updates
apiRouter.post('/app-updates/publish-firebase', async (req: Request, res: Response) => {
  try {
    const user = await requireVerifiedJwtUser(req, res);
    if (!user) return;
    if (user.role !== 'owner' && user.role !== 'admin' && user.id !== 1) {
      return res.status(403).json({ error: 'صلاحيات غير كافية لنشر تحديثات التطبيق' });
    }

    const {
      uploadId,
      fileName,
      description,
      isMandatory,
      versionCode: clientVerCode,
      versionName: clientVerName,
      sha256: clientSha,
      signingCertSha256: clientCertSha,
      storagePath: clientStoragePath,
      downloadUrl: clientDownloadUrl,
    } = req.body;

    const uploadsDir = path.resolve('data/uploads');
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

    let finalApkBuffer: Buffer | null = null;
    let actualFileSize = 0;
    let computedSha = '';

    if (uploadId) {
      const cleanUploadId = String(uploadId).replace(/[^a-zA-Z0-9_\-]/g, '');
      const stagingPath = path.resolve(uploadsDir, `staging_${cleanUploadId}.part`);

      if (!fs.existsSync(stagingPath)) {
        return res.status(400).json({ error: 'لم يتم العثور على ملف التحديث المرفوع. يرجى إعادة إرفاق الملف.' });
      }

      finalApkBuffer = fs.readFileSync(stagingPath);
      actualFileSize = finalApkBuffer.length;
      computedSha = crypto.createHash('sha256').update(finalApkBuffer).digest('hex');
    }

    const currentLatest = await getLatestAppUpdate();
    const currentCode = currentLatest?.versionCode || 15;

    // Inspect APK buffer if uploaded through staging
    let vCode = clientVerCode ? Math.floor(Number(clientVerCode)) : currentCode + 1;
    let vName = clientVerName ? String(clientVerName).trim() : `1.4.${vCode - 15}`;
    let sha = (clientSha || computedSha).toLowerCase();
    let certSha = clientCertSha || 'A5:72:42:C8:38:22:CE:E1:94:DF:80:BC:87:C5:F0:7C:F4:4B:91:CA:52:99:93:37:A6:BA:5D:87:CD:71:BC:B6';

    if (finalApkBuffer) {
      const inspectRes = await inspectApkBuffer({
        buffer: finalApkBuffer,
        fileName: fileName || `Salim-v${vName}.apk`,
        publishedVersionCode: currentCode,
      });

      if (!inspectRes.valid && inspectRes.errors.length > 0) {
        return res.status(400).json({ error: inspectRes.errors.join(' | ') });
      }

      vCode = inspectRes.versionCode;
      vName = inspectRes.versionName;
      sha = inspectRes.sha256;
      if (inspectRes.signingCertificate?.sha256Fingerprint) {
        certSha = inspectRes.signingCertificate.sha256Fingerprint;
      }

      // Promote staging file to final cached APK file
      const finalApkPath = path.resolve(uploadsDir, `salim_update_v${vCode}.apk`);
      fs.writeFileSync(finalApkPath, finalApkBuffer);

      // Clean staging file
      try {
        const cleanUploadId = String(uploadId).replace(/[^a-zA-Z0-9_\-]/g, '');
        fs.unlinkSync(path.resolve(uploadsDir, `staging_${cleanUploadId}.part`));
      } catch {}
    }

    if (vCode <= currentCode) {
      return res.status(400).json({
        error: `رقم الإصدار الجديد (${vCode}) يجب أن يكون أكبر من الإصدار الحالي المنشور (${currentCode}) لكي يقبله نظام Android.`,
      });
    }

    const now = Date.now();
    const storagePath = clientStoragePath || `apk_releases/salim_v${vCode}_${sha.slice(0, 10)}.apk`;

    // Construct authoritative Firebase Storage Download URL
    // Format: https://firebasestorage.googleapis.com/v0/b/<storageBucket>/o/<storagePath>?alt=media
    const storageBucket = `${projectId}.firebasestorage.app`;
    const firebaseDownloadUrl =
      clientDownloadUrl ||
      `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(storageBucket)}/o/${encodeURIComponent(storagePath)}?alt=media`;

    const secureDownloadPath = `/api/app-updates/download/v_${vCode}`;

    const updateRecord = {
      id: `v_${vCode}`,
      updateId: `fb_${now}_${vCode}`,
      versionCode: vCode,
      versionName: vName,
      title: `تحديث Salim v${vName}`,
      description: description ? String(description).trim() : 'تحديث جديد لتحسين الأداء وتجربة المستخدم.',
      downloadUrl: firebaseDownloadUrl,
      secureDownloadPath,
      storagePath,
      storageSource: 'firebase_storage' as const,
      deliveryMethod: 'firebase_storage' as const,
      fileSize: actualFileSize || (req.body.fileSize ? Math.floor(Number(req.body.fileSize)) : 28000000),
      fileName: fileName || `Salim-v${vName}.apk`,
      applicationId: 'com.salim.tradingchallengetracker',
      sha256: sha,
      signingCertSha256: certSha,
      isMandatory: Boolean(isMandatory),
      isActive: true,
      isHidden: false,
      distributionStatus: 'enabled' as const,
      isEligibleForDistribution: true,
      publishedBy: user.displayName || user.username || 'Salim',
      uploadedAt: now,
      publishedAt: now,
      updatedAt: now,
    };

    // Save and verify in Cloud Firestore (both 'latest' and versioned doc) and local store
    const verified = await saveAppUpdateRecord(updateRecord);

    // Send push notification to all users alerting them of the published update
    try {
      await sendNotificationToUsers([], {
        title: `🚀 تحديث جديد متوفر: Salim v${vName}`,
        body: updateRecord.description.slice(0, 150),
        chatType: 'channel',
        data: {
          type: 'app_update',
          versionCode: String(vCode),
          versionName: vName,
        },
      });
    } catch {}

    return res.json({
      success: true,
      message: `تم نشر الإصدار Salim v${vName} (كود ${vCode}) بنجاح إلى Firebase!`,
      update: verified,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل نشر التحديث إلى Firebase' });
  }
});

async function requireUpdateAdmin(req: Request, res: Response): Promise<AuthUser | null> {
  const user = await requireVerifiedJwtUser(req, res);
  if (!user) return null;
  if (user.role !== 'owner' && user.role !== 'admin' && user.id !== 1) {
    res.status(403).json({ error: 'صلاحيات المالك أو الإدارة مطلوبة لإدارة التحديثات' });
    return null;
  }
  return user;
}

apiRouter.post('/app-updates/toggle', async (req: Request, res: Response) => {
  try {
    if (!(await requireUpdateAdmin(req, res))) return;
    const { updateId, isHidden } = req.body;
    const updated = await toggleAppUpdateVisibility(updateId, isHidden);
    return res.json({ success: true, update: updated });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل تغيير حالة التحديث' });
  }
});

apiRouter.post('/app-updates/rollback', async (req: Request, res: Response) => {
  try {
    if (!(await requireUpdateAdmin(req, res))) return;
    const { targetVersionCode } = req.body;
    const rolledBack = await rollbackAppUpdateToVersion(Number(targetVersionCode));
    return res.json({ success: true, update: rolledBack });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل التراجع عن التحديث' });
  }
});

apiRouter.post('/app-updates/global-distribution', async (req: Request, res: Response) => {
  try {
    if (!(await requireUpdateAdmin(req, res))) return;
    const { enabled } = req.body;
    await setGlobalUpdateDistribution(Boolean(enabled));
    return res.json({ success: true, enabled: Boolean(enabled) });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل تغيير حالة التوزيع العام' });
  }
});

apiRouter.post('/app-updates/publish-external', async (req: Request, res: Response) => {
  try {
    if (!(await requireUpdateAdmin(req, res))) return;
    const published = await publishExternalAppUpdate(req.body);
    return res.json({ success: true, update: published });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل نشر التحديث الخارجي' });
  }
});

apiRouter.post('/app-updates/toggle-individual', async (req: Request, res: Response) => {
  try {
    if (!(await requireUpdateAdmin(req, res))) return;
    const { updateId, enabled } = req.body;
    const updated = await toggleIndividualUpdateDistribution(updateId, Boolean(enabled));
    return res.json({ success: true, update: updated });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل تغيير حالة التحديث الفردي' });
  }
});

apiRouter.post('/app-updates/edit-url', async (req: Request, res: Response) => {
  try {
    if (!(await requireUpdateAdmin(req, res))) return;
    const { updateId, downloadUrl } = req.body;
    const updated = await updateAppUpdateDownloadUrl(updateId, downloadUrl);
    return res.json({ success: true, update: updated });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل تعديل رابط التحميل' });
  }
});

// ============================================================================
// OWNER-EXCLUSIVE AI ASSISTANT ROUTES («المساعد الذكي» - Main Owner "salim" ONLY)
// ============================================================================

async function requireMainOwnerSalimJwt(req: Request, res: Response, next: NextFunction) {
  try {
    const check = await verifyMainOwnerLive(req.user, req.authVerifiedByJwt);
    if (!check.ok) {
      return res.status(check.status).json({ error: check.error, code: check.status === 401 ? 'JWT_REQUIRED' : 'OWNER_ONLY' });
    }
    return next();
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'خطأ في التحقق من صلاحية المالك' });
  }
}

apiRouter.get('/ai-assistant/state', requireMainOwnerSalimJwt, async (_req: Request, res: Response) => {
  try {
    const state = await getAiAssistantState();
    return res.json({ success: true, ...state });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل تحميل بيانات المساعد الذكي' });
  }
});

apiRouter.post('/ai-assistant/chat', requireMainOwnerSalimJwt, async (req: Request, res: Response) => {
  try {
    const message = String(req.body?.message || '').trim();
    if (!message) {
      return res.status(400).json({ error: 'يرجى كتابة أمر أو رسالة للمساعد الذكي.' });
    }
    const result = await processOwnerAiChat(message);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    if (err instanceof GeminiRateLimitError || err?.code === 'GEMINI_RATE_LIMIT') {
      return res.status(429).json({
        error: err.message,
        code: 'GEMINI_RATE_LIMIT',
        rateLimited: true,
      });
    }
    if (err instanceof GeminiConfigError || err?.code === 'GEMINI_CONFIG_ERROR') {
      return res.status(503).json({
        error: err.message,
        code: 'GEMINI_CONFIG_ERROR',
      });
    }
    const msg = String(err?.message || 'تعذر تنفيذ الطلب عبر المساعد الذكي');
    return res.status(500).json({ error: msg });
  }
});

apiRouter.put('/ai-assistant/drafts/:draftId', requireMainOwnerSalimJwt, async (req: Request, res: Response) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const intervalSeconds = req.body?.intervalSeconds !== undefined ? Number(req.body.intervalSeconds) : undefined;
    const draft = await updateDraftItems(req.params.draftId, items, intervalSeconds);
    return res.json({ success: true, draft });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'فشل تحديث المسودة' });
  }
});

apiRouter.post('/ai-assistant/drafts/:draftId/approve', requireMainOwnerSalimJwt, async (req: Request, res: Response) => {
  try {
    const intervalSeconds = req.body?.intervalSeconds !== undefined ? Number(req.body.intervalSeconds) : undefined;
    const result = await approveAndPublishDraft(req.params.draftId, 'اعتماد ونشر مسودة التفاعلات', intervalSeconds);
    const usedInterval = result.draft.intervalSeconds || 0;
    const message = result.scheduled
      ? `تم إرسال التفاعل الأول في «${result.draft.channelName}»، وسيُرسل الباقي تدريجياً كل ${usedInterval} ثانية.`
      : `تم نشر ${result.publishedMessages.length} تفاعلات في «${result.draft.channelName}».`;
    return res.json({
      success: true,
      draft: result.draft,
      scheduled: result.scheduled,
      publishedCount: result.publishedMessages.length,
      message,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'فشل نشر المسودة' });
  }
});

apiRouter.post('/ai-assistant/drafts/:draftId/cancel', requireMainOwnerSalimJwt, async (req: Request, res: Response) => {
  try {
    const draft = await cancelDraft(req.params.draftId);
    return res.json({ success: true, draft });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'فشل إلغاء المسودة' });
  }
});

apiRouter.post('/ai-assistant/actions/:actionId/confirm', requireMainOwnerSalimJwt, async (req: Request, res: Response) => {
  try {
    const result = await confirmPendingAction(req.params.actionId);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'فشل تنفيذ الإجراء' });
  }
});

apiRouter.post('/ai-assistant/actions/:actionId/resolve-accounts', requireMainOwnerSalimJwt, async (req: Request, res: Response) => {
  try {
    const mode = req.body?.mode === 'select_existing' ? 'select_existing' : 'create_new';
    const selectedUserIds = Array.isArray(req.body?.selectedUserIds)
      ? req.body.selectedUserIds.map((x: unknown) => Number(x)).filter((n: number) => Number.isFinite(n) && n > 0)
      : undefined;
    const result = await resolveInteractionAccountsChoice(req.params.actionId, {
      mode,
      selectedUserIds,
      fromChatFlow: false,
    });
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'فشل تجهيز حسابات المشاركين' });
  }
});

apiRouter.post('/ai-assistant/actions/:actionId/cancel', requireMainOwnerSalimJwt, async (req: Request, res: Response) => {
  try {
    const action = await cancelPendingAction(req.params.actionId);
    return res.json({ success: true, action });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'فشل إلغاء الإجراء' });
  }
});

apiRouter.post('/ai-assistant/reset', requireMainOwnerSalimJwt, async (_req: Request, res: Response) => {
  try {
    await resetOwnerAiConversation();
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل إعادة ضبط المحادثة' });
  }
});

apiRouter.get('/ai-assistant/audit-logs', requireMainOwnerSalimJwt, async (_req: Request, res: Response) => {
  try {
    const state = await getAiAssistantState();
    return res.json({ success: true, auditLogs: state.auditLogs });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل جلب سجل التدقيق' });
  }
});
