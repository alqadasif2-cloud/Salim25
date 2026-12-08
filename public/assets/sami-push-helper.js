// Background Push Notification Activation, Closed-App Readiness & In-App Alert Helper for Salim
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var BANNER_ID = 'salim-push-helper-banner';
  var TOAST_ID = 'salim-foreground-notif-toast';
  var DISMISS_KEY = 'salim_push_banner_dismissed_v2';
  var seenToastIds = new Set();
  var toastTimer = null;

  function getNativeBridge() {
    return window.SalimBridge || window.SamiBridge || null;
  }

  function isNativeAndroidApp() {
    var b = getNativeBridge();
    return Boolean(b && (typeof b.getInstalledAppInfo === 'function' || typeof b.getFcmToken === 'function'));
  }

  function isLocalApk() {
    try {
      return window.location.hostname === 'appassets.androidplatform.net' || window.location.protocol === 'file:';
    } catch (_) {
      return false;
    }
  }

  function getApiBase() {
    if (!isLocalApk()) return '';
    try {
      if (typeof window.getSamiServerBaseUrl === 'function') {
        var b = String(window.getSamiServerBaseUrl() || '').trim();
        if (b && !b.includes('wrwn7qrad4ng4e3ejalosp') && !b.includes('ais-pre-ljvmb2ezkv67qiojp5xgpk')) {
          return b.replace(/\/+$/, '');
        }
      }
      var s = localStorage.getItem('sami_push_server_url');
      if (s && s.startsWith('https://') && !s.includes('wrwn7qrad4ng4e3ejalosp') && !s.includes('ais-pre-ljvmb2ezkv67qiojp5xgpk')) {
        return s.replace(/\/+$/, '');
      }
    } catch (_) {}
    return 'https://ais-pre-4nurwkfrbkga5rjfha5jc2-507395837464.europe-west2.run.app';
  }

  function getSession() {
    try {
      var raw = localStorage.getItem('sami_auth_user_session');
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (parsed && Number(parsed.id) > 0 && Number(parsed.id) < 9000000) {
        return parsed;
      }
    } catch (_) {}
    return null;
  }

  function getDeviceId() {
    try {
      var bridge = getNativeBridge();
      if (bridge && typeof bridge.getDeviceId === 'function') {
        var nativeDev = String(bridge.getDeviceId() || '').trim();
        if (nativeDev) return nativeDev;
      }
      var existing = localStorage.getItem('sami_device_id');
      if (existing) return existing;
      var created = 'web_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
      localStorage.setItem('sami_device_id', created);
      return created;
    } catch (_) {
      return 'web_default';
    }
  }

  function buildHeaders(sess) {
    var headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (sess) {
      if (sess.token) headers['Authorization'] = 'Bearer ' + sess.token;
      try {
        headers['x-sami-session'] = encodeURIComponent(
          JSON.stringify({
            id: Number(sess.id),
            username: String(sess.username || ''),
            displayName: String(sess.displayName || sess.username || ''),
            role: String(sess.role || 'user'),
            isGuest: false,
            isRestrictedAdmin: Boolean(sess.isRestrictedAdmin || Number(sess.id) === 76 || Number(sess.id) === 77),
          })
        );
      } catch (_) {}
    }
    return headers;
  }

  function syncNativeSessionIfNeeded(sess) {
    if (!sess || !sess.id) return;
    var bridge = getNativeBridge();
    if (!bridge) return;
    try {
      var base = getApiBase();
      if (base && typeof bridge.setRemoteServerUrl === 'function') {
        bridge.setRemoteServerUrl(base);
      }
      if (typeof bridge.syncUserSession === 'function') {
        bridge.syncUserSession(
          String(sess.id),
          String(sess.displayName || sess.username || ''),
          String(sess.token || '')
        );
      } else if (sess.token && typeof bridge.syncAuthToken === 'function') {
        bridge.syncAuthToken(String(sess.token));
      }
      if (typeof bridge.setBackgroundStandbyEnabled === 'function') {
        bridge.setBackgroundStandbyEnabled(true);
      }
    } catch (_) {}
  }

  function urlB64ToUint8Array(base64String) {
    var padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    var rawData = window.atob(base64);
    var outputArray = new Uint8Array(rawData.length);
    for (var i = 0; i < rawData.length; i += 1) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  function isIosNonStandalone() {
    try {
      var ua = navigator.userAgent || '';
      var isIos = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
      var isStandalone = Boolean(window.navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches));
      return isIos && !isStandalone;
    } catch (_) {
      return false;
    }
  }

  function playGentleNotificationChime() {
    try {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      var ctx = new AudioCtx();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(740, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1040, ctx.currentTime + 0.11);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.23);
    } catch (_) {}
  }

  function showInAppForegroundToast(detail) {
    if (!detail || typeof detail !== 'object') return;
    var msgId = detail.messageId ? String(detail.messageId) : '';
    if (msgId) {
      if (seenToastIds.has(msgId)) return;
      seenToastIds.add(msgId);
      if (seenToastIds.size > 100) {
        var first = seenToastIds.values().next().value;
        seenToastIds.delete(first);
      }
    }

    var sess = getSession();
    if (sess && detail.type !== 'test' && String(detail.senderId || '') === String(sess.id)) {
      return;
    }

    var existing = document.getElementById(TOAST_ID);
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }

    var toast = document.createElement('div');
    toast.id = TOAST_ID;
    toast.dir = 'rtl';
    toast.style.cssText =
      'position:fixed;top:12px;left:12px;right:12px;max-width:440px;margin:0 auto;z-index:10050;' +
      'background:linear-gradient(135deg,rgba(15,23,42,0.97) 0%,rgba(28,20,6,0.97) 100%);' +
      'border:1px solid rgba(251,191,36,0.65);border-radius:14px;padding:10px 14px;' +
      'box-shadow:0 12px 28px rgba(0,0,0,0.65);color:#f8fafc;font-family:Cairo,sans-serif;' +
      'display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;';

    var textCol = document.createElement('div');
    textCol.style.cssText = 'flex:1;min-width:0;';

    var tEl = document.createElement('div');
    tEl.style.cssText = 'font-size:12.5px;font-weight:800;color:#fbbf24;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    tEl.textContent = detail.title || detail.senderName || 'Salim';

    var bEl = document.createElement('div');
    bEl.style.cssText = 'font-size:12px;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;';
    bEl.textContent = detail.body || 'وصلتك رسالة جديدة';

    textCol.appendChild(tEl);
    textCol.appendChild(bEl);

    var openTag = document.createElement('span');
    openTag.style.cssText =
      'font-size:11px;font-weight:800;color:#090d16;background:#fbbf24;padding:4px 9px;border-radius:8px;flex-shrink:0;';
    openTag.textContent = 'فتح';

    toast.appendChild(textCol);
    toast.appendChild(openTag);

    toast.onclick = function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
      try {
        if (typeof window.dispatchNotificationDeepLink === 'function') {
          window.dispatchNotificationDeepLink(detail);
        } else {
          window.dispatchEvent(new CustomEvent('app_open_chat_message', { detail: detail }));
        }
      } catch (_) {}
    };

    document.body.appendChild(toast);
    playGentleNotificationChime();
    toastTimer = setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 5200);
  }

  function getNativeDiagnostics() {
    var bridge = getNativeBridge();
    if (!bridge) return null;
    try {
      if (typeof bridge.getNotificationDiagnostics === 'function') {
        return JSON.parse(bridge.getNotificationDiagnostics());
      }
      return {
        permissionGranted: typeof bridge.checkNotificationPermission === 'function' ? Boolean(bridge.checkNotificationPermission()) : true,
        standbyEnabled: true,
        standbyRunning: typeof bridge.isBackgroundStandbyRunning === 'function' ? Boolean(bridge.isBackgroundStandbyRunning()) : false,
        ignoringBatteryOptimizations: typeof bridge.isIgnoringBatteryOptimizations === 'function' ? Boolean(bridge.isIgnoringBatteryOptimizations()) : true,
      };
    } catch (_) {
      return null;
    }
  }

  async function ensureSubscribed(sess, interactive) {
    if (!sess || !sess.id) return { ok: false, reason: 'no_session' };

    if (isNativeAndroidApp()) {
      syncNativeSessionIfNeeded(sess);
      var bridge = getNativeBridge();
      var permOk = typeof bridge.checkNotificationPermission === 'function' ? Boolean(bridge.checkNotificationPermission()) : true;
      if (!permOk && interactive && typeof bridge.requestNotificationPermission === 'function') {
        bridge.requestNotificationPermission();
        await new Promise(function (r) { setTimeout(r, 1100); });
        permOk = typeof bridge.checkNotificationPermission === 'function' ? Boolean(bridge.checkNotificationPermission()) : false;
      }
      if (!permOk) return { ok: false, reason: 'denied' };
      try {
        if (typeof bridge.setBackgroundStandbyEnabled === 'function') {
          bridge.setBackgroundStandbyEnabled(true);
        }
      } catch (_) {}
      var devId = getDeviceId();
      var nativeTok = '';
      try { nativeTok = bridge.getFcmToken ? String(bridge.getFcmToken() || '') : ''; } catch (_) {}
      fetch(getApiBase() + '/api/fcm/register', {
        method: 'POST',
        headers: buildHeaders(sess),
        body: JSON.stringify({
          userId: Number(sess.id),
          username: sess.displayName || sess.username || '',
          token: nativeTok || ('standby:' + devId),
          deviceId: devId,
          platform: nativeTok ? 'android' : 'android_standby',
          deviceModel: (navigator.userAgent || '').slice(0, 100),
        }),
      }).catch(function () {});
      return { ok: true, nativeApk: true, diagnostics: getNativeDiagnostics() };
    }

    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      return { ok: false, reason: isIosNonStandalone() ? 'ios_homescreen' : 'unsupported' };
    }

    var perm = Notification.permission;
    if (perm === 'default' && interactive) {
      perm = await Notification.requestPermission();
      try {
        window.dispatchEvent(new CustomEvent('sami_permission_updated'));
      } catch (_) {}
    }
    if (perm !== 'granted') {
      return { ok: false, reason: perm };
    }

    var reg = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
    if (reg.update) reg.update().catch(function () {});
    await navigator.serviceWorker.ready;

    var base = getApiBase();
    var keyRes = await fetch(base + '/api/fcm/vapid-public-key', { cache: 'no-store' });
    if (!keyRes.ok) return { ok: false, reason: 'vapid_fetch_failed' };
    var keyData = await keyRes.json();
    if (!keyData || !keyData.publicKey) return { ok: false, reason: 'vapid_missing' };

    var appKey = urlB64ToUint8Array(keyData.publicKey);
    var sub = await reg.pushManager.getSubscription();
    if (sub && sub.options && sub.options.applicationServerKey) {
      try {
        var cur = new Uint8Array(sub.options.applicationServerKey);
        var mismatch = cur.length !== appKey.length || cur.some(function (v, idx) { return v !== appKey[idx]; });
        if (mismatch) {
          await sub.unsubscribe().catch(function () {});
          sub = null;
        }
      } catch (_) {}
    }
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appKey,
      });
    }
    if (!sub || !sub.endpoint) return { ok: false, reason: 'subscribe_failed' };

    var subJson = typeof sub.toJSON === 'function' ? sub.toJSON() : sub;
    var devId = getDeviceId();
    var regRes = await fetch(base + '/api/fcm/register', {
      method: 'POST',
      headers: buildHeaders(sess),
      body: JSON.stringify({
        userId: Number(sess.id),
        username: sess.displayName || sess.username || '',
        token: sub.endpoint,
        deviceId: devId,
        platform: 'web',
        deviceModel: (navigator.userAgent || '').slice(0, 120),
        subscription: subJson,
      }),
    });

    try {
      var sw = reg.active || navigator.serviceWorker.controller;
      if (sw) {
        sw.postMessage({
          type: 'SALIM_SYNC_PUSH_STANDBY',
          payload: {
            userId: Number(sess.id),
            username: String(sess.displayName || sess.username || ''),
            deviceId: devId,
            apiBase: base || window.location.origin,
            authHeaders: buildHeaders(sess),
            subscription: subJson,
            updatedAt: Date.now(),
          },
        });
      }
    } catch (_) {}

    return { ok: regRes.ok, sub: subJson };
  }

  function removeBanner() {
    var existing = document.getElementById(BANNER_ID);
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
  }

  function renderBanner(mode, sess) {
    if (document.getElementById(BANNER_ID)) return;
    if (sessionStorage.getItem(DISMISS_KEY) === '1' && mode !== 'test') return;

    var wrap = document.createElement('div');
    wrap.id = BANNER_ID;
    wrap.dir = 'rtl';
    wrap.style.cssText =
      'position:fixed;bottom:74px;left:12px;right:12px;max-width:460px;margin:0 auto;z-index:9999;' +
      'background:linear-gradient(135deg,#0f172a 0%,#171206 100%);border:1px solid rgba(245,158,11,0.55);' +
      'border-radius:16px;padding:12px 14px;box-shadow:0 12px 32px rgba(0,0,0,0.65);' +
      'color:#f8fafc;font-family:Cairo,sans-serif;display:flex;flex-direction:column;gap:8px;';

    var header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';

    var title = document.createElement('div');
    title.style.cssText = 'font-size:13px;font-weight:800;color:#fbbf24;';
    title.textContent =
      mode === 'ios'
        ? '📲 لتصلك إشعارات Salim والتطبيق مقفل'
        : mode === 'denied'
          ? '🔕 الإشعارات غير مفعّلة في النظام'
          : mode === 'battery'
            ? '🔋 تشغيل الإشعارات حتى عند إغلاق التطبيق'
            : '🔔 تفعيل إشعارات الهاتف الفورية';

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '✕';
    closeBtn.style.cssText =
      'background:transparent;border:none;color:#94a3b8;font-size:15px;font-weight:700;cursor:pointer;padding:2px 6px;';
    closeBtn.onclick = function () {
      sessionStorage.setItem(DISMISS_KEY, '1');
      removeBanner();
    };

    header.appendChild(title);
    header.appendChild(closeBtn);
    wrap.appendChild(header);

    var desc = document.createElement('div');
    desc.style.cssText = 'font-size:11.5px;line-height:1.55;color:#cbd5e1;';
    if (mode === 'ios') {
      desc.textContent = 'على الآيفون: اضغط زر المشاركة (⬆) ثم «إضافة إلى الشاشة الرئيسية» وافتح التطبيق من الأيقونة لتفعيل الإشعارات.';
      wrap.appendChild(desc);
      document.body.appendChild(wrap);
      return;
    }

    if (mode === 'battery') {
      desc.textContent = 'لضمان وصول الرسائل والإشعارات فوراً حتى عند إغلاق التطبيق تماماً أو قفل الشاشة، اسمح للتطبيق بالعمل دون قيود البطارية.';
    } else if (mode === 'denied') {
      desc.textContent = isNativeAndroidApp()
        ? 'يرجى السماح بإذن الإشعارات للتطبيق حتى تصلك الرسائل عند قفل الهاتف أو إغلاق التطبيق.'
        : 'افتح أيقونة القفل بجانب رابط الموقع في المتصفح واسمح بـ «الإشعارات» ثم أعد تحميل الصفحة.';
    } else {
      desc.textContent = 'فعّل الإشعارات الآن لتصلك جميع الرسائل والتنبيهات في شاشة الهاتف سواء كان التطبيق مفتوحاً أو مقفلاً.';
    }
    wrap.appendChild(desc);

    var statusLine = document.createElement('div');
    statusLine.style.cssText = 'font-size:11px;color:#34d399;display:none;font-weight:700;';
    wrap.appendChild(statusLine);

    if (mode !== 'denied' || isNativeAndroidApp()) {
      var btnRow = document.createElement('div');
      btnRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;margin-top:2px;';

      var activateBtn = document.createElement('button');
      activateBtn.type = 'button';
      activateBtn.textContent = mode === 'battery' ? 'إلغاء قيود البطارية للخلفية' : 'تفعيل الإشعارات الآن';
      activateBtn.style.cssText =
        'flex:1;min-width:140px;padding:8px 12px;border-radius:10px;border:none;' +
        'background:linear-gradient(90deg,#f59e0b,#fbbf24);color:#090d16;font-size:12px;font-weight:900;cursor:pointer;';

      var testBtn = document.createElement('button');
      testBtn.type = 'button';
      testBtn.textContent = 'اختبار بعد 4 ثوانٍ (اقفل التطبيق)';
      testBtn.style.cssText =
        (mode === 'battery' ? 'display:inline-block;' : 'display:none;') +
        'padding:8px 12px;border-radius:10px;border:1px solid rgba(56,189,248,0.45);' +
        'background:rgba(14,165,233,0.16);color:#bae6fd;font-size:11.5px;font-weight:800;cursor:pointer;';

      activateBtn.onclick = async function () {
        if (mode === 'battery' && isNativeAndroidApp()) {
          var b = getNativeBridge();
          try { b.requestBatteryOptimizationExemption && b.requestBatteryOptimizationExemption(); } catch (_) {}
          statusLine.style.display = 'block';
          statusLine.style.color = '#34d399';
          statusLine.textContent = 'اختر «السماح / عدم التحسين» لضمان عمل الإشعارات في الخلفية دائماً.';
          setTimeout(function () { removeBanner(); }, 4000);
          return;
        }
        activateBtn.disabled = true;
        activateBtn.textContent = 'جارٍ التفعيل...';
        try {
          var res = await ensureSubscribed(sess, true);
          if (res.ok) {
            statusLine.style.display = 'block';
            statusLine.style.color = '#34d399';
            statusLine.textContent = '✅ تم التفعيل بنجاح! تصلك الإشعارات الآن سواء كان التطبيق مفتوحاً أو مقفلاً.';
            activateBtn.textContent = 'مفعّل ✓';
            testBtn.style.display = 'inline-block';
          } else {
            statusLine.style.display = 'block';
            statusLine.style.color = '#fca5a5';
            statusLine.textContent = 'يرجى السماح بالإشعارات في إعدادات الجهاز أو المتصفح.';
            activateBtn.disabled = false;
            activateBtn.textContent = 'إعادة المحاولة';
          }
        } catch (_) {
          activateBtn.disabled = false;
          activateBtn.textContent = 'إعادة المحاولة';
        }
      };

      testBtn.onclick = async function () {
        testBtn.disabled = true;
        testBtn.textContent = 'سيصل خلال 4 ثوانٍ...';
        try {
          var r = await fetch(getApiBase() + '/api/fcm/test', {
            method: 'POST',
            headers: buildHeaders(sess),
            body: JSON.stringify({ userId: Number(sess.id), delayMs: 4000 }),
          });
          if (r.ok) {
            statusLine.style.display = 'block';
            statusLine.style.color = '#7dd3fc';
            statusLine.textContent = '⏳ أغلق التطبيق أو اقفل الشاشة الآن — سيصل الإشعار خلال 4 ثوانٍ.';
            setTimeout(function () { removeBanner(); }, 6000);
          } else {
            var nb = getNativeBridge();
            if (nb && typeof nb.triggerLocalTestNotification === 'function') {
              setTimeout(function () { nb.triggerLocalTestNotification(); }, 4000);
              statusLine.style.display = 'block';
              statusLine.style.color = '#7dd3fc';
              statusLine.textContent = '⏳ أغلق التطبيق الآن — سيصلك إشعار الاختبار المحلي خلال 4 ثوانٍ.';
            } else {
              testBtn.disabled = false;
              testBtn.textContent = 'إعادة الاختبار';
            }
          }
        } catch (_) {
          testBtn.disabled = false;
          testBtn.textContent = 'إعادة الاختبار';
        }
      };

      btnRow.appendChild(activateBtn);
      btnRow.appendChild(testBtn);
      wrap.appendChild(btnRow);
    }

    document.body.appendChild(wrap);
  }

  async function checkAndSetup() {
    var sess = getSession();
    if (!sess) return;

    if (isNativeAndroidApp()) {
      syncNativeSessionIfNeeded(sess);
      var diag = getNativeDiagnostics();
      if (diag && !diag.permissionGranted) {
        renderBanner('prompt', sess);
        return;
      }
      await ensureSubscribed(sess, false).catch(function () {});
      if (diag && diag.permissionGranted && diag.ignoringBatteryOptimizations === false) {
        renderBanner('battery', sess);
        return;
      }
      removeBanner();
      return;
    }

    if (isIosNonStandalone()) {
      renderBanner('ios', sess);
      return;
    }

    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      return;
    }

    if (Notification.permission === 'granted') {
      await ensureSubscribed(sess, false).catch(function () {});
      removeBanner();
      return;
    }

    if (Notification.permission === 'denied') {
      renderBanner('denied', sess);
      return;
    }

    renderBanner('prompt', sess);
  }

  // Listen to native Android & Service Worker real-time events when app is open
  window.addEventListener('salim_fcm_foreground_message', function (ev) {
    if (ev && ev.detail) showInAppForegroundToast(ev.detail);
  });

  if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
    try {
      navigator.serviceWorker.addEventListener('message', function (ev) {
        if (ev && ev.data && ev.data.type === 'SALIM_SW_PUSH_RECEIVED' && ev.data.detail) {
          showInAppForegroundToast(ev.data.detail);
        }
      });
    } catch (_) {}
  }

  window.SalimPushHelper = {
    getDiagnostics: getNativeDiagnostics,
    ensureActivated: function () {
      var s = getSession();
      return s ? ensureSubscribed(s, true) : Promise.resolve({ ok: false, reason: 'no_session' });
    },
    requestBatteryExemption: function () {
      var b = getNativeBridge();
      return b && typeof b.requestBatteryOptimizationExemption === 'function' ? b.requestBatteryOptimizationExemption() : false;
    },
    sendTestPush: function (delayMs) {
      var s = getSession();
      if (!s) return Promise.resolve({ ok: false });
      return fetch(getApiBase() + '/api/fcm/test', {
        method: 'POST',
        headers: buildHeaders(s),
        body: JSON.stringify({ userId: Number(s.id), delayMs: Number(delayMs || 0) }),
      }).then(function (r) { return r.json(); });
    },
  };

  window.addEventListener('DOMContentLoaded', function () {
    setTimeout(checkAndSetup, 1000);
  });
  window.addEventListener('sami_permission_updated', function () {
    setTimeout(checkAndSetup, 400);
  });
  window.addEventListener('salim_permission_updated', function () {
    setTimeout(checkAndSetup, 400);
  });
  window.addEventListener('storage', function (e) {
    if (e && e.key === 'sami_auth_user_session') {
      setTimeout(checkAndSetup, 500);
    }
  });
  var lastUid = 0;
  setInterval(function () {
    var s = getSession();
    var uid = s ? Number(s.id) : 0;
    if (uid > 0 && uid !== lastUid) {
      lastUid = uid;
      checkAndSetup();
    }
  }, 2500);
})();
