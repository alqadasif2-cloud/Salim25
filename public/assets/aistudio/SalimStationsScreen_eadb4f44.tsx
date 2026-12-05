import React from "react";

/**
 * Salim Stations UI — visual layer only.
 * Connect it to the EXISTING stations array, selected id and onSelect handler.
 * Do not replace current Firebase queries, permissions, station calculations or navigation.
 *
 * Example:
 * <StationsScreen total={all.length} completed={done} failed={failed}
 *   remaining={remaining} stations={all} selectedStationId={selectedId}
 *   onSelectStation={setSelectedId} />
 */
export type StationStatus = "completed" | "failed" | "pending";
export interface StationItem {
  id: string | number;
  balance?: string | number | null;
  profit?: string | number | null;
  status?: StationStatus;
}
export interface StationsScreenProps {
  total: number; completed: number; failed: number; remaining: number;
  stations: StationItem[];
  selectedStationId?: string | number | null;
  onSelectStation: (id: string | number) => void;
  currencySymbol?: string;
}
const fmt = (v: string | number | null | undefined, symbol: string) => {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return Number.isFinite(n) ? `${symbol}${n.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})}` : `${symbol}${v}`;
};
const Icon = ({kind}:{kind:"pin"|"check"|"cross"|"star"}) => {
  if (kind === "pin") return <svg viewBox="0 0 64 64"><path d="M32 57S10 36 10 24a22 22 0 1 1 44 0C54 36 32 57 32 57Z" fill="none" stroke="currentColor" strokeWidth="5"/><circle cx="32" cy="24" r="8" fill="none" stroke="currentColor" strokeWidth="5"/></svg>;
  if (kind === "check") return <svg viewBox="0 0 24 24"><path d="m5 12 4.3 4.3L19.5 6.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg>;
  if (kind === "cross") return <svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/></svg>;
  return <svg viewBox="0 0 24 24"><path d="m12 2.5 2.9 6 6.6 1-4.8 4.7 1.1 6.7-5.8-3.2-5.8 3.2 1.1-6.7-4.8-4.7 6.6-1Z" fill="currentColor"/></svg>;
};
function BuildingArt(){
  return <div className="ss-art" aria-hidden="true">
    <div className="ss-map">
      {Array.from({length:24},(_,i)=><i key={i} style={{left:`${(i*37)%96}%`,top:`${(i*23+9)%83}%`,animationDelay:`${(i%7)*-.37}s`}}/>)}
      <b className="ss-route r1"/><b className="ss-route r2"/>
    </div>
    <div className="ss-orbit o1"/><div className="ss-orbit o2"/>
    <div className="ss-pin"><i/></div>
    <div className="ss-house"><div className="ss-roof"/><div className="ss-front">{Array.from({length:6},(_,i)=><i key={i}/>)}</div><div className="ss-side"><i/><i/><i/></div><div className="ss-base"/></div>
    <b className="ss-spark sp1"/><b className="ss-spark sp2"/>
  </div>;
}
export default function StationsScreen({
  total,completed,failed,remaining,stations,selectedStationId,onSelectStation,currencySymbol="$"
}:StationsScreenProps){
  return <section className="salim-stations" dir="rtl">
    <style>{css}</style>
    <div className="ss-bg"/>
    <header className="ss-hero">
      <BuildingArt/>
      <div className="ss-heading"><div className="ss-title"><h1>خريطة المحطات</h1><span><Icon kind="pin"/></span></div><p>جدول المحطات التفاعلي</p></div>
    </header>
    <div className="ss-stats">
      <article className="ss-stat green"><Icon kind="check"/><span>المنجزة</span><strong>{completed}</strong></article>
      <article className="ss-stat red"><Icon kind="cross"/><span>الفاشلة</span><strong>{failed}</strong></article>
      <article className="ss-stat gold"><Icon kind="star"/><span>المتبقية</span><strong>{remaining}</strong></article>
      <article className="ss-stat amber"><b className="ss-total-icon">▦</b><span>الإجمالي</span><strong>{total}</strong></article>
    </div>
    <div className="ss-table">
      <div className="ss-head"><span>الحالة</span><span>الربح</span><span>رصيد الحساب</span><span>المحطة</span></div>
      <div className="ss-list">
        {stations.map((s,i)=>{
          const active=String(s.id)===String(selectedStationId);
          const done=s.status==="completed",bad=s.status==="failed";
          return <button type="button" key={s.id} aria-pressed={active}
            onClick={()=>onSelectStation(s.id)}
            className={`ss-row ${active?"active":""} ${done?"done":""} ${bad?"bad":""}`}>
            <span className={`ss-status ${done?"ok":bad?"no":""}`}>{done?<Icon kind="check"/>:bad?<Icon kind="cross"/>:<i/>}</span>
            <strong className="ss-profit">{fmt(s.profit,currencySymbol)}</strong>
            <strong className="ss-balance">{fmt(s.balance,currencySymbol)}</strong>
            <span className="ss-number"><b>{i+1}</b></span>
            {active&&<i className="ss-sweep"/>}
          </button>;
        })}
        {stations.length===0&&<div className="ss-empty">لا توجد محطات لعرضها</div>}
      </div>
    </div>
    <div className="ss-bottom" aria-hidden="true">
      <svg viewBox="0 0 900 190" preserveAspectRatio="none">
        <defs><linearGradient id="ssGold" x1="0" x2="1"><stop stopColor="#fff0a0"/><stop offset=".5" stopColor="#ffb51c"/><stop offset="1" stopColor="#8b4800"/></linearGradient></defs>
        <path className="ss-wave w1" d="M-30 90C120 5 190 5 320 88S520 170 650 80 810 15 940 90"/>
        <path className="ss-wave w2" d="M-30 115C100 175 205 170 330 95S530 20 665 105 830 165 940 105"/>
        <path className="ss-wave w3" d="M-30 140C110 55 215 55 345 130S555 195 690 115 830 55 940 135"/>
      </svg>
    </div>
  </section>;
}
const css=`
.salim-stations{--g:#ffc43d;position:relative;isolation:isolate;overflow:hidden;width:100%;min-height:100%;padding:clamp(12px,3vw,26px);padding-bottom:clamp(135px,25vw,205px);color:#fff;background:radial-gradient(ellipse at 50% 12%,#49300d55,transparent 44%),linear-gradient(155deg,#090806,#030407 58%,#090603);font-family:inherit;box-sizing:border-box}
.salim-stations *{box-sizing:border-box}.ss-bg{position:absolute;inset:0;z-index:-1;pointer-events:none;background:radial-gradient(circle at 8% 30%,#ffac1a1c,transparent 28%),radial-gradient(circle at 94% 48%,#ffbf3017,transparent 30%)}
.ss-hero{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:clamp(145px,29vw,220px);margin-bottom:16px}.ss-heading{flex:1;text-align:right;z-index:2}.ss-title{display:flex;align-items:center;gap:9px}.ss-title h1{margin:0;color:#ffe08a;font-size:clamp(24px,5.2vw,40px);font-weight:900;text-shadow:0 0 14px #ffb82e66}.ss-title span{width:clamp(34px,7vw,50px);color:#ffd05c;filter:drop-shadow(0 0 9px #ffb82e)}.ss-title svg{width:100%}.ss-heading p{margin:8px 0;color:#e4d7b8;font-size:clamp(13px,3vw,18px)}
.ss-art{position:relative;flex:0 0 43%;max-width:330px;height:clamp(140px,28vw,215px);perspective:500px}.ss-map{position:absolute;inset:0 0 15%;opacity:.75;background-image:radial-gradient(circle,#ffb835 1px,transparent 1.7px),radial-gradient(circle,#ffce64b0 1px,transparent 1.8px);background-size:13px 13px,19px 19px;background-position:0 0,7px 5px;mask-image:radial-gradient(ellipse,black 10%,transparent 72%);animation:ss-map 4.5s ease-in-out infinite alternate}.ss-map>i{position:absolute;width:3px;height:3px;border-radius:50%;background:#ffe5a0;box-shadow:0 0 7px 2px #ffae21;animation:ss-blink 2s ease-in-out infinite alternate}.ss-route{position:absolute;left:8%;top:34%;width:80%;height:40%;border-top:1px solid #ffbe43;border-radius:50%;filter:drop-shadow(0 0 4px #ffb82e);animation:ss-route 3s infinite}.r1{transform:rotate(-15deg)}.r2{top:48%;transform:rotate(18deg);animation-delay:1.5s;opacity:.6}
.ss-orbit{position:absolute;z-index:3;left:50%;top:73%;width:115%;height:34%;border:2px solid #ffbf31;border-radius:50%;transform:translate(-50%,-50%) rotate(-9deg);box-shadow:0 0 9px #ffb21f,inset 0 0 8px #ffb52677}.o1{animation:ss-orbit 3s ease-in-out infinite}.o2{width:103%;height:27%;transform:translate(-50%,-50%) rotate(9deg);opacity:.7;animation:ss-orbit 3s ease-in-out infinite reverse}.ss-pin{position:absolute;z-index:6;left:50%;top:8%;width:30px;height:44px;transform:translateX(-50%) rotate(-45deg);border-radius:55% 55% 55% 0;background:linear-gradient(135deg,#ffef9a,#ffb21c 55%,#a54b00);box-shadow:0 0 18px #ffaa18bb;animation:ss-float 2.8s ease-in-out infinite}.ss-pin i{position:absolute;width:12px;height:12px;left:9px;top:9px;border-radius:50%;background:#17100a;box-shadow:inset 0 0 0 3px #ffe58b}
.ss-house{position:absolute;z-index:4;left:50%;top:44%;width:65%;height:48%;transform:translate(-50%,-50%);filter:drop-shadow(0 8px 8px #000c)}.ss-roof{position:absolute;left:4%;top:10%;width:91%;height:25%;background:linear-gradient(150deg,#ffdf81,#75400a 38%,#170d05 65%,#e8a52f);border:2px solid #f4c35d;transform:skewY(-8deg);box-shadow:0 0 12px #ffb52a99}.ss-front{position:absolute;left:10%;top:24%;width:62%;height:62%;display:grid;grid-template-columns:repeat(3,1fr);gap:5px;padding:8px;background:linear-gradient(135deg,#51300d,#1b1208 60%,#8c5716);border:2px solid #e8ad42;box-shadow:inset 0 0 15px #f7a928}.ss-front i,.ss-side i{background:linear-gradient(#fff1a0,#ffae27 60%,#8b3e08);box-shadow:0 0 10px #ffb52a;animation:ss-window 2.4s infinite alternate}.ss-front i:nth-child(2n){animation-delay:.8s}.ss-side{position:absolute;left:72%;top:30%;width:19%;height:55%;display:flex;flex-direction:column;gap:5px;padding:6px;background:#281807;border:2px solid #b77a24;transform:skewY(-18deg)}.ss-side i{flex:1}.ss-base{position:absolute;left:5%;bottom:0;width:88%;height:13%;border-radius:50%;background:linear-gradient(#b77821,#241303);border:2px solid #d99a31}.ss-spark{position:absolute;z-index:5;top:61%;left:10%;width:7px;height:7px;border-radius:50%;background:#fff4bb;box-shadow:0 0 8px 4px #ffb52c;animation:ss-spark 5s linear infinite}.sp2{animation-delay:-2.5s}
.ss-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:clamp(6px,1.8vw,14px);margin:12px 0 21px}.ss-stat{position:relative;min-width:0;min-height:clamp(108px,21vw,155px);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;padding:9px 3px;border:1px solid currentColor;border-radius:clamp(16px,4vw,27px);background:linear-gradient(145deg,#23190deB,#040507 75%);box-shadow:inset 0 0 18px #ffffff08,0 0 13px color-mix(in srgb,currentColor 28%,transparent);overflow:hidden}.ss-stat:after{content:"";position:absolute;inset:0;background:linear-gradient(120deg,transparent 25%,#ffffff12 48%,transparent 68%);transform:translateX(-120%);animation:ss-sheen 7s infinite}.ss-stat>svg,.ss-total-icon{width:clamp(25px,6vw,39px);height:clamp(25px,6vw,39px)}.ss-stat span{font-size:clamp(11px,2.7vw,17px);color:#f5ead5;white-space:nowrap}.ss-stat strong{font-size:clamp(24px,5.5vw,38px);line-height:1;font-weight:900}.ss-stat.green{color:#00e99a;background:linear-gradient(145deg,#005a365c,#040c0a)}.ss-stat.red{color:#ff3157;background:linear-gradient(145deg,#690c1f52,#0a0407)}.ss-stat.gold{color:#ffce55}.ss-stat.amber{color:#ffb82e}.ss-total-icon{display:grid;place-items:center;font-size:35px;line-height:1}
.ss-table{position:relative;overflow:hidden;border:1px solid #ffc23fcc;border-radius:clamp(21px,5vw,36px);background:linear-gradient(145deg,#171007f5,#030405f7 55%,#190f04f5);box-shadow:0 0 18px #ffb02347,inset 0 0 22px #ffbe3d12}.ss-head,.ss-row{display:grid;grid-template-columns:.75fr 1.1fr 1.2fr .65fr;align-items:center;text-align:center}.ss-head{min-height:66px;padding:9px 12px;border-bottom:1px solid #ffc43d45;color:#f9e8c6;font-size:clamp(11px,2.8vw,17px);font-weight:800}.ss-list{display:flex;flex-direction:column;gap:8px;padding:9px 10px 13px}.ss-row{position:relative;isolation:isolate;width:100%;min-height:clamp(61px,12vw,82px);padding:5px 9px;border:1px solid #c59e5c59;border-radius:999px;color:#fff;background:linear-gradient(100deg,#271a0ae6,#050505fa 50%,#1c1208e6);cursor:pointer;overflow:hidden;transition:transform .22s ease,background .25s ease;-webkit-tap-highlight-color:transparent}.ss-row:active{transform:scale(.985)}.ss-profit,.ss-balance{font-size:clamp(13px,3.7vw,24px);font-weight:850;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ss-profit{color:#00e99a}.ss-number{display:flex;justify-content:center}.ss-number b{display:grid;place-items:center;width:clamp(39px,8.5vw,58px);height:clamp(39px,8.5vw,58px);border-radius:50%;font-size:clamp(19px,4.7vw,29px);background:radial-gradient(circle at 35% 25%,#8a6935,#20170c 65%,#070605);border:1px solid #ffdb916b;box-shadow:inset 0 0 12px #ffda8929,0 0 7px #ffb0241f}.ss-status{display:grid;place-items:center;justify-self:center;width:clamp(29px,6.7vw,43px);height:clamp(29px,6.7vw,43px);border:2px solid #89765a;border-radius:50%;color:#0a100b}.ss-status svg{width:75%;height:75%}.ss-status.ok{background:#00e99a;border-color:#00e99a;box-shadow:0 0 14px #00e99a80}.ss-status.no{background:#ff3157;border-color:#ff3157;color:white}.ss-row.done:not(.active){border-color:#00e99aa6;box-shadow:0 0 10px #00e99a26,inset 0 0 12px #00e99a0f}.ss-row.active{border-color:transparent;background:linear-gradient(100deg,#472d07f0,#0d0a05fa 48%,#442a06f0);box-shadow:0 0 16px #ffb82859,inset 0 0 18px #ffbc331a}.ss-row.active:before{content:"";position:absolute;z-index:-1;inset:-2px;border-radius:inherit;padding:2px;background:conic-gradient(from 0deg,transparent 0 48%,#fff2b0 55%,#ffb21d 63%,transparent 72%);animation:ss-border 3.2s linear infinite;mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);mask-composite:exclude}.ss-row.active .ss-number b{border-color:#ffe08a;box-shadow:0 0 17px #ffc1377a,inset 0 0 15px #ffde8c38}.ss-sweep{position:absolute;z-index:-1;inset:0;border-radius:inherit;background:linear-gradient(100deg,transparent 20%,#ffdd7e22 50%,transparent 80%);transform:translateX(-110%);animation:ss-sweep 3.6s ease-in-out infinite}.ss-empty{padding:30px;text-align:center;color:#cdbb98}
.ss-bottom{position:absolute;z-index:-1;left:0;right:0;bottom:0;height:clamp(135px,27vw,210px);pointer-events:none}.ss-bottom svg{width:100%;height:100%;overflow:visible}.ss-wave{fill:none;stroke:url(#ssGold);stroke-width:3;stroke-linecap:round;stroke-dasharray:110 24;filter:drop-shadow(0 0 6px #ffb323e6);animation:ss-wave 8s linear infinite}.w2{stroke-width:2;opacity:.75;animation-duration:11s;animation-direction:reverse}.w3{stroke-width:1.5;opacity:.48;animation-duration:14s}
@keyframes ss-map{to{opacity:.95;filter:brightness(1.5)}}@keyframes ss-blink{0%{opacity:.2;transform:scale(.7)}55%{opacity:1;transform:scale(1.25)}100%{opacity:.4;transform:scale(.85)}}@keyframes ss-route{0%,100%{opacity:.3}50%{opacity:1;filter:drop-shadow(0 0 8px #ffd36b)}}@keyframes ss-orbit{0%,100%{opacity:.62;box-shadow:0 0 7px #ffb21f,inset 0 0 5px #ffb52655}50%{opacity:1;box-shadow:0 0 18px #ffb21f,inset 0 0 12px #ffb52699}}@keyframes ss-float{0%,100%{translate:0 0}50%{translate:0 -7px}}@keyframes ss-window{to{filter:brightness(1.55);opacity:1}}@keyframes ss-spark{0%{transform:rotate(0) translateX(100px)}100%{transform:rotate(360deg) translateX(100px)}}@keyframes ss-sheen{0%,65%{transform:translateX(-120%)}85%,100%{transform:translateX(120%)}}@keyframes ss-border{to{transform:rotate(360deg)}}@keyframes ss-sweep{0%,20%{transform:translateX(-110%)}65%,100%{transform:translateX(110%)}}@keyframes ss-wave{to{stroke-dashoffset:-268}}
@media(max-width:380px){.salim-stations{padding-inline:9px}.ss-hero{gap:3px}.ss-art{flex-basis:39%}.ss-head,.ss-row{grid-template-columns:.65fr 1fr 1fr .58fr;padding-inline:5px}.ss-stats{gap:5px}.ss-stat{border-radius:15px}.ss-profit,.ss-balance{font-size:12px}}
@media(min-width:700px){.salim-stations{max-width:900px;margin-inline:auto}.ss-hero{min-height:220px}.ss-art{height:220px}.ss-stats{gap:16px}.ss-list{gap:10px;padding:14px}.ss-row{min-height:78px}}
@media(prefers-reduced-motion:reduce){.salim-stations *, .salim-stations *:before,.salim-stations *:after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}
`;
