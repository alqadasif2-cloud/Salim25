import React, { useEffect, useMemo, useState } from "./samiReactShim.ts";
import "./salim-history.css";

export interface HistoryTradeItem {
  id: string;
  tradeNumber: number;
  type: "WIN" | "LOSS" | string;
  resultCents: number;
  oldBalanceCents: number;
  newBalanceCents: number;
  timestamp: number;
  attachmentPath?: string | null;
  [key: string]: any;
}

export interface SalimHistoryScreenProps {
  trades: HistoryTradeItem[];
  currentUser?: any;
  isGuestLocked?: boolean;
  onOpenPdfReport: () => void;
  onSelectTrade: (trade: HistoryTradeItem) => void;
  onOpenAddTrade: () => void;
  resolveMediaSync?: (url?: string | null) => string | null;
  resolveMediaAsync?: (url?: string | null) => Promise<string | null>;
}

type HistoryFilter = "all" | "win" | "loss" | "with_image";

const LEDGER_3D_SRC = "/assets/history-ledger-3d.jpg";
const TROPHY_3D_SRC = "/assets/history-trophy-3d.jpg";

function formatCents(cents: number | null | undefined, showSign = false): string {
  if (cents == null || !Number.isFinite(cents)) return "-";
  const isNeg = cents < 0;
  const isPos = cents > 0;
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  const formatted = `${dollars.toLocaleString("en-US")}.${rem.toString().padStart(2, "0")}`;
  if (isNeg) return `-$${formatted}`;
  if (isPos && showSign) return `+$${formatted}`;
  return `$${formatted}`;
}

function formatTradeTimestamp(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "-";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function Icon3dFallbackLedger() {
  return (
    <svg viewBox="0 0 48 48" width="38" height="38" aria-hidden="true">
      <defs>
        <linearGradient id="shLedgGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fffbeb" />
          <stop offset="50%" stopColor="#fbbf24" />
          <stop offset="100%" stopColor="#92400e" />
        </linearGradient>
      </defs>
      <rect x="8" y="8" width="32" height="32" rx="8" fill="#141008" stroke="url(#shLedgGold)" strokeWidth="2" />
      <rect x="14" y="26" width="5" height="9" rx="1.5" fill="url(#shLedgGold)" />
      <rect x="21.5" y="20" width="5" height="15" rx="1.5" fill="url(#shLedgGold)" />
      <rect x="29" y="14" width="5" height="21" rx="1.5" fill="#10eb90" />
    </svg>
  );
}

function Icon3dStatProfit() {
  return (
    <svg viewBox="0 0 40 40" width="28" height="28" aria-hidden="true">
      <defs>
        <linearGradient id="shEm3d" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#a7f3d0" />
          <stop offset="55%" stopColor="#10eb90" />
          <stop offset="100%" stopColor="#047857" />
        </linearGradient>
      </defs>
      <rect x="6" y="23" width="6" height="10" rx="2" fill="url(#shEm3d)" opacity="0.65" />
      <rect x="15" y="17" width="6" height="16" rx="2" fill="url(#shEm3d)" opacity="0.82" />
      <rect x="24" y="10" width="7" height="23" rx="2" fill="url(#shEm3d)" />
      <path d="M8 15 L19 9 L30 6" fill="none" stroke="#d1fae5" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function Icon3dStatLoss() {
  return (
    <svg viewBox="0 0 40 40" width="28" height="28" aria-hidden="true">
      <defs>
        <linearGradient id="shRs3d" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fecdd3" />
          <stop offset="55%" stopColor="#fb7185" />
          <stop offset="100%" stopColor="#9f1239" />
        </linearGradient>
      </defs>
      <rect x="7" y="9" width="7" height="22" rx="2" fill="url(#shRs3d)" />
      <rect x="17" y="16" width="6" height="15" rx="2" fill="url(#shRs3d)" opacity="0.8" />
      <rect x="26" y="23" width="6" height="8" rx="2" fill="url(#shRs3d)" opacity="0.6" />
      <path d="M9 10 L21 19 L31 27" fill="none" stroke="#ffe4e6" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}

function Icon3dStatCount() {
  return (
    <svg viewBox="0 0 40 40" width="28" height="28" aria-hidden="true">
      <defs>
        <linearGradient id="shCntGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fffbeb" />
          <stop offset="50%" stopColor="#fbbf24" />
          <stop offset="100%" stopColor="#b45309" />
        </linearGradient>
      </defs>
      <ellipse cx="20" cy="27" rx="12" ry="4.5" fill="#92400e" />
      <ellipse cx="20" cy="24" rx="12" ry="4.5" fill="url(#shCntGold)" />
      <ellipse cx="20" cy="18.5" rx="12" ry="4.5" fill="#92400e" />
      <ellipse cx="20" cy="15.5" rx="12" ry="4.5" fill="url(#shCntGold)" />
      <ellipse cx="20" cy="10" rx="12" ry="4.5" fill="#fffbeb" opacity="0.92" />
    </svg>
  );
}

function TradeAttachmentThumb({
  path,
  resolveMediaSync,
  resolveMediaAsync,
}: {
  path: string;
  resolveMediaSync?: (url?: string | null) => string | null;
  resolveMediaAsync?: (url?: string | null) => Promise<string | null>;
}) {
  const [url, setUrl] = useState<string | null>(() =>
    resolveMediaSync ? resolveMediaSync(path) : path,
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    const sync = resolveMediaSync ? resolveMediaSync(path) : path;
    if (sync) {
      setUrl(sync);
      return;
    }
    if (resolveMediaAsync) {
      resolveMediaAsync(path)
        .then((res) => {
          if (alive) setUrl(res || null);
        })
        .catch(() => {
          if (alive) setFailed(true);
        });
    }
    return () => {
      alive = false;
    };
  }, [path, resolveMediaSync, resolveMediaAsync]);

  if (!url || failed) {
    return (
      <div className="sh-trade-thumb" aria-hidden="true">
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#fbbf24",
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <path d="m21 15-5-5L5 21" />
          </svg>
        </div>
      </div>
    );
  }

  return (
    <div className="sh-trade-thumb">
      <img
        src={url}
        alt="مرفق الصفقة"
        width={44}
        height={44}
        loading="eager"
        decoding="sync"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    </div>
  );
}

export function SalimHistoryScreen({
  trades,
  isGuestLocked = false,
  onOpenPdfReport,
  onSelectTrade,
  onOpenAddTrade,
  resolveMediaSync,
  resolveMediaAsync,
}: SalimHistoryScreenProps) {
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [ledgerImgErr, setLedgerImgErr] = useState(false);
  const [trophyImgErr, setTrophyImgErr] = useState(false);

  const summary = useMemo(() => {
    let totalWinsCents = 0;
    let totalLossCents = 0;
    let netCents = 0;
    let winCount = 0;
    let lossCount = 0;
    let imageCount = 0;

    for (const t of trades) {
      if (t.resultCents > 0) totalWinsCents += t.resultCents;
      else if (t.resultCents < 0) totalLossCents += Math.abs(t.resultCents);
      netCents += t.resultCents || 0;
      if (t.type === "WIN") winCount += 1;
      else if (t.type === "LOSS") lossCount += 1;
      if (t.attachmentPath) imageCount += 1;
    }

    const total = trades.length;
    const winRate = total > 0 ? (winCount / total) * 100 : 0;

    return {
      totalWinsCents,
      totalLossCents,
      netCents,
      winCount,
      lossCount,
      imageCount,
      total,
      winRate,
    };
  }, [trades]);

  const filteredTrades = useMemo(() => {
    return [...trades]
      .sort((a, b) => (b.tradeNumber || 0) - (a.tradeNumber || 0))
      .filter((t) => {
        if (filter === "win") return t.type === "WIN";
        if (filter === "loss") return t.type === "LOSS";
        if (filter === "with_image") return Boolean(t.attachmentPath);
        return true;
      });
  }, [trades, filter]);

  const handleSharePdf = () => {
    if (!isGuestLocked) onOpenPdfReport();
  };

  const handleSelect = (t: HistoryTradeItem) => {
    if (!isGuestLocked) onSelectTrade(t);
  };

  const handleAdd = () => {
    if (!isGuestLocked) onOpenAddTrade();
  };

  return (
    <section className="sh-screen" dir="rtl" aria-label="سجل الصفقات">
      <div className="sh-bg" aria-hidden="true" />
      <header className="sh-hero">
        <div className="sh-hero-right">
          <div className="sh-3d-badge" aria-hidden="true">
            {!ledgerImgErr ? (
              <img
                src={LEDGER_3D_SRC}
                alt=""
                width={1024}
                height={1024}
                loading="eager"
                decoding="sync"
                fetchPriority="high"
                className="sh-3d-img"
                referrerPolicy="no-referrer"
                onError={() => setLedgerImgErr(true)}
              />
            ) : (
              <Icon3dFallbackLedger />
            )}
          </div>
          <div className="sh-hero-copy">
            <h2 className="sh-title">سجل الصفقات</h2>
            <p className="sh-subtitle">
              <span>{summary.total} عملية</span>
              <span className="sh-subtitle-sep" aria-hidden="true">·</span>
              <span style={{ color: "#10eb90" }}>{summary.winCount} ربح</span>
              <span className="sh-subtitle-sep" aria-hidden="true">·</span>
              <span style={{ color: "#fb7185" }}>{summary.lossCount} خسارة</span>
            </p>
          </div>
        </div>

        <button type="button" onClick={handleSharePdf} className="sh-pdf-btn">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="16" y1="13" x2="8" y2="13" />
            <line x1="16" y1="17" x2="8" y2="17" />
          </svg>
          <span>مشاركة التقرير (PDF)</span>
        </button>
      </header>

      <div className="sh-stats-grid">
        <div className="sh-stat-card">
          <div className="sh-stat-copy">
            <span className="sh-stat-label">صافي النتائج</span>
            <strong
              className="sh-stat-value"
              dir="ltr"
              style={{ color: summary.netCents >= 0 ? "#10eb90" : "#fb7185" }}
            >
              {formatCents(summary.netCents, true)}
            </strong>
            <span className="sh-stat-sub">المحصلة الكلية</span>
          </div>
          <div className="sh-stat-icon-box" aria-hidden="true">
            {!trophyImgErr ? (
              <img
                src={TROPHY_3D_SRC}
                alt=""
                width={1024}
                height={1024}
                loading="eager"
                decoding="sync"
                fetchPriority="high"
                className="sh-stat-icon-img"
                referrerPolicy="no-referrer"
                onError={() => setTrophyImgErr(true)}
              />
            ) : (
              <Icon3dStatCount />
            )}
          </div>
        </div>

        <div className="sh-stat-card sh-stat-card--emerald">
          <div className="sh-stat-copy">
            <span className="sh-stat-label">إجمالي الأرباح</span>
            <strong className="sh-stat-value" dir="ltr" style={{ color: "#10eb90" }}>
              {formatCents(summary.totalWinsCents, true)}
            </strong>
            <span className="sh-stat-sub">{summary.winCount} صفقة رابحة</span>
          </div>
          <div className="sh-stat-icon-box" aria-hidden="true">
            <Icon3dStatProfit />
          </div>
        </div>

        <div className="sh-stat-card sh-stat-card--rose">
          <div className="sh-stat-copy">
            <span className="sh-stat-label">إجمالي الخسائر</span>
            <strong className="sh-stat-value" dir="ltr" style={{ color: "#fb7185" }}>
              {summary.totalLossCents > 0 ? `-${formatCents(summary.totalLossCents)}` : "$0.00"}
            </strong>
            <span className="sh-stat-sub">{summary.lossCount} صفقة خاسرة</span>
          </div>
          <div className="sh-stat-icon-box" aria-hidden="true">
            <Icon3dStatLoss />
          </div>
        </div>

        <div className="sh-stat-card">
          <div className="sh-stat-copy">
            <span className="sh-stat-label">عدد الصفقات</span>
            <strong className="sh-stat-value" dir="ltr" style={{ color: "#fde68a" }}>
              {summary.total}
            </strong>
            <span className="sh-stat-sub">{summary.imageCount} بمرفق صورة</span>
          </div>
          <div className="sh-stat-icon-box" aria-hidden="true">
            <Icon3dStatCount />
          </div>
        </div>
      </div>

      <div className="sh-winrate-bar">
        <div className="sh-winrate-head">
          <span>معدل نجاح الصفقات</span>
          <strong dir="ltr" style={{ color: "#10eb90", fontVariantNumeric: "tabular-nums" }}>
            {summary.winRate.toFixed(1)}%
          </strong>
        </div>
        <div className="sh-winrate-track" role="progressbar" aria-valuenow={summary.winRate} aria-valuemin={0} aria-valuemax={100}>
          <span className="sh-winrate-fill" style={{ width: `${summary.winRate}%` }} />
        </div>
      </div>

      <div className="sh-filters" role="tablist" aria-label="تصفية سجل الصفقات">
        <button
          type="button"
          role="tab"
          aria-selected={filter === "all"}
          onClick={() => setFilter("all")}
          className={`sh-filter-btn${filter === "all" ? " is-active-gold" : ""}`}
        >
          <span>الكل</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === "win"}
          onClick={() => setFilter("win")}
          className={`sh-filter-btn${filter === "win" ? " is-active-win" : ""}`}
        >
          <span>الربح</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === "loss"}
          onClick={() => setFilter("loss")}
          className={`sh-filter-btn${filter === "loss" ? " is-active-loss" : ""}`}
        >
          <span>الخسارة</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === "with_image"}
          onClick={() => setFilter("with_image")}
          className={`sh-filter-btn${filter === "with_image" ? " is-active-gold" : ""}`}
        >
          <span>مع صورة</span>
        </button>
      </div>

      {filteredTrades.length === 0 ? (
        <div className="sh-empty">
          <div className="sh-3d-badge" aria-hidden="true">
            {!ledgerImgErr ? (
              <img
                src={LEDGER_3D_SRC}
                alt=""
                width={1024}
                height={1024}
                loading="eager"
                decoding="sync"
                fetchPriority="high"
                className="sh-3d-img"
                referrerPolicy="no-referrer"
                onError={() => setLedgerImgErr(true)}
              />
            ) : (
              <Icon3dFallbackLedger />
            )}
          </div>
          <h3 className="sh-empty-title">
            {trades.length === 0 ? "لا توجد صفقات حتى الآن" : "لا توجد صفقات مطابقة للفلتر"}
          </h3>
          <p className="sh-empty-desc">
            {trades.length === 0
              ? "ابدأ بإضافة أول صفقة لمتابعة تقدمك في رحلة الـ 150 صفقة."
              : "جرّب تغيير الفلتر أعلاه لاستعراض بقية الصفقات المسجلة."}
          </p>
          {trades.length === 0 ? (
            <button type="button" onClick={handleAdd} className="sh-empty-cta">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>إضافة أول صفقة</span>
            </button>
          ) : (
            <button type="button" onClick={() => setFilter("all")} className="sh-empty-cta">
              <span>عرض جميع الصفقات</span>
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="sh-list">
            {filteredTrades.map((trade) => {
              const isWin = trade.type === "WIN";
              return (
                <button
                  key={trade.id}
                  type="button"
                  onClick={() => handleSelect(trade)}
                  className={`sh-trade-card ${isWin ? "sh-trade-card--win" : "sh-trade-card--loss"}`}
                >
                  <div className="sh-trade-head">
                    <div className="sh-trade-id-group">
                      <span className="sh-trade-num">#{trade.tradeNumber}</span>
                      <span
                        className={`sh-trade-status ${isWin ? "sh-trade-status--win" : "sh-trade-status--loss"}`}
                      >
                        {isWin ? "✔ ربح" : "✕ خسارة"}
                      </span>
                    </div>
                    <span className="sh-trade-time">{formatTradeTimestamp(trade.timestamp)}</span>
                  </div>

                  <div className="sh-trade-body">
                    {trade.attachmentPath && (
                      <TradeAttachmentThumb
                        path={trade.attachmentPath}
                        resolveMediaSync={resolveMediaSync}
                        resolveMediaAsync={resolveMediaAsync}
                      />
                    )}
                    <div className="sh-trade-metrics">
                      <div>
                        <span className="sh-trade-cell-lbl">نتيجة الصفقة</span>
                        <strong
                          className="sh-trade-cell-val"
                          dir="ltr"
                          style={{ color: isWin ? "#10eb90" : "#fb7185" }}
                        >
                          {formatCents(trade.resultCents, true)}
                        </strong>
                      </div>
                      <div>
                        <span className="sh-trade-cell-lbl">الرصيد السابق</span>
                        <strong className="sh-trade-cell-val" dir="ltr" style={{ color: "#c9c2b4" }}>
                          {formatCents(trade.oldBalanceCents)}
                        </strong>
                      </div>
                      <div>
                        <span className="sh-trade-cell-lbl">الرصيد الجديد</span>
                        <strong className="sh-trade-cell-val" dir="ltr">
                          {formatCents(trade.newBalanceCents)}
                        </strong>
                      </div>
                    </div>
                    <span className="sh-trade-chevron" aria-hidden="true">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                        <path d="m9 5 7 7-7 7" />
                      </svg>
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
          <div className="sh-list-end">— لا توجد المزيد من الصفقات —</div>
        </>
      )}
    </section>
  );
}

if (typeof window !== "undefined") {
  (window as any).SalimHistoryScreen = SalimHistoryScreen;
  try {
    window.dispatchEvent(new CustomEvent("salim_history_ready"));
  } catch {}
}

export default SalimHistoryScreen;
