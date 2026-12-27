/**
 * 快递雷达 · DSH client plugin.
 * A standalone sidebar page in the same style as the app's own pages.
 */
window.__ModuleLoader__.load({
  id: 'dsh-parcel-radar',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef } = React

    const API = '/dsh-parcel-radar/api'
    const PANEL_ID = 'dsh-parcel-radar'

    const STATUS_META = {
      in_transit: { label: '运输中', tone: 'blue' },
      out_for_delivery: { label: '派送中', tone: 'orange' },
      pickup: { label: '待取件', tone: 'purple' },
      delivered: { label: '已签收', tone: 'green' },
      returning: { label: '退回中', tone: 'brown' },
      exception: { label: '异常', tone: 'red' },
      unknown: { label: '状态未知', tone: 'gray' },
      no_info: { label: '暂无物流信息', tone: 'gray' },
    }

    const STATUS_RANK = {
      pickup: 0,
      out_for_delivery: 1,
      exception: 2,
      returning: 3,
      in_transit: 4,
      unknown: 5,
      delivered: 6,
      no_info: 7,
    }

    // Brand colours are inspired by each carrier's public logo.  Codes come
    // from both providers (Cainiao returns upper-case codes such as ZTO/STO,
    // while Kuaidi100 uses lower-case codes such as yunda).
    const CARRIER_BRANDS = [
      { id: 'sf', badge: 'SF', mark: 'SF', codes: ['sf', 'shunfeng', 'sfexpress'], names: ['顺丰'] },
      { id: 'zto', badge: 'ZTO', mark: 'ZTO', codes: ['zto', 'zhongtong'], names: ['中通'] },
      { id: 'yto', badge: 'YTO', mark: 'YTO', codes: ['yto', 'yuantong'], names: ['圆通'] },
      { id: 'sto', badge: 'STO', mark: 'STO', codes: ['sto', 'shentong'], names: ['申通'] },
      { id: 'yunda', badge: '韵', mark: 'YUNDA', codes: ['yunda', 'yd'], names: ['韵达'] },
      { id: 'jt', badge: 'J&T', mark: 'J&T', codes: ['jt', 'jtsd', 'jtexpress', 'jtex'], names: ['极兔'] },
      { id: 'jd', badge: 'JD', mark: 'JD', codes: ['jd', 'jdwl', 'jingdong'], names: ['京东'] },
      { id: 'ems', badge: 'EMS', mark: 'EMS', codes: ['ems', 'emsguoji', 'eyoubao'], names: ['ems', '邮政特快', '邮政速递'] },
      { id: 'post', badge: '邮', mark: '邮', codes: ['youzhengguonei', 'yzgn', 'yzpy', 'china-post', 'chinapost'], names: ['邮政快递包裹', '邮政包裹', '中国邮政'] },
      { id: 'deppon', badge: '德', mark: 'DEPPON', codes: ['debangwuliu', 'debang', 'deppon', 'dbl'], names: ['德邦'] },
      { id: 'best', badge: '百', mark: 'BEST', codes: ['huitongkuaidi', 'huitong', 'htky', 'best', 'beste'], names: ['百世'] },
      { id: 'kye', badge: '跨', mark: 'KYE', codes: ['kye', 'kuayue', 'kuayueexpress'], names: ['跨越'] },
    ]

    function resolveCarrierBrand(parcel) {
      const code = String(parcel.carrierCode || '').trim().toLowerCase()
      const name = String(parcel.carrierName || '').trim().toLowerCase()
      return CARRIER_BRANDS.find((brand) => brand.codes.includes(code))
        || CARRIER_BRANDS.find((brand) => brand.names.some((part) => name.includes(part)))
        || null
    }

    const CSS = `
.pr-root {
  --pr-blue: #0a84ff;
  --pr-orange: #ff9500;
  --pr-purple: #af52de;
  --pr-green: #248a3d;
  --pr-red: #ff3b30;
  --pr-brown: #a86642;
  --pr-gray: #8e8e93;
  --pr-ink: var(--dsw-alias-label-primary, #1d1d1f);
  --pr-ink-2: var(--dsw-alias-label-secondary, #6e6e73);
  --pr-line: var(--dsw-alias-border-l2, #d2d2d7);
  --pr-accent: var(--dsw-alias-brand-primary, #0a84ff);
  --pr-accent-ink: #0066cc;
  --pr-card: color-mix(in srgb, var(--dsw-alias-bg-layer-2, #ffffff) 86%, transparent);
  --pr-card-strong: color-mix(in srgb, var(--dsw-alias-bg-layer-2, #ffffff) 94%, transparent);
  --pr-soft: color-mix(in srgb, var(--dsw-alias-bg-layer-3, #f2f2f7) 72%, transparent);
  position: relative;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  box-sizing: border-box;
  color: var(--pr-ink);
  background: transparent;
  font-family: "SF Pro Display", "SF Pro Text", -apple-system, BlinkMacSystemFont, "Segoe UI Variable", "PingFang SC", "Microsoft YaHei UI", sans-serif;
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--pr-ink-2) 35%, transparent) transparent;
}
.pr-root * { box-sizing: border-box; }
.pr-shell {
  width: min(1080px, 100%);
  margin: 0 auto;
  padding: 50px clamp(18px, 4vw, 52px) 72px;
}
body[data-ds-dark-theme] .pr-root {
  --pr-blue: #64b5ff;
  --pr-orange: #ffb340;
  --pr-purple: #da8fff;
  --pr-green: #32d74b;
  --pr-red: #ff6961;
  --pr-brown: #d8a282;
  --pr-gray: #a1a1aa;
  --pr-accent-ink: #7cb7ff;
}
.pr-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 8px 4px 22px;
}
.pr-hero-copy { min-width: 0; }
.pr-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 9px;
  color: var(--pr-accent-ink);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: .12em;
  text-transform: uppercase;
}
.pr-live-dot {
  width: 7px; height: 7px; border-radius: 50%;
  background: var(--pr-green);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--pr-green) 15%, transparent);
}
.pr-live-dot.off { background: var(--pr-gray); box-shadow: none; }
.pr-hero h1 {
  margin: 0;
  font-size: clamp(34px, 4vw, 48px);
  line-height: 1.06;
  letter-spacing: -.045em;
  font-weight: 780;
  color: var(--pr-ink);
}
.pr-hero p {
  margin: 12px 0 0;
  max-width: 560px;
  font-size: 14px;
  line-height: 1.65;
  color: var(--pr-ink-2);
}
.pr-orb {
  position: relative;
  width: 122px; height: 122px;
  flex: 0 0 122px;
  border-radius: 50%;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, #ffffff 62%, var(--pr-line));
  background:
    radial-gradient(circle at 34% 28%, rgba(255,255,255,.95) 0%, rgba(255,255,255,.32) 24%, transparent 48%),
    radial-gradient(circle at 62% 72%, rgba(175,82,222,.28), transparent 55%),
    linear-gradient(145deg, rgba(10,132,255,.18), rgba(90,200,250,.10) 48%, rgba(175,82,222,.15));
  box-shadow: inset 0 1px 0 rgba(255,255,255,.86), inset 0 -14px 24px rgba(10,132,255,.08), 0 18px 34px -16px rgba(10,132,255,.48);
}
.pr-orb::before {
  content: "";
  position: absolute; inset: 0; border-radius: 50%;
  background: conic-gradient(from 0deg, transparent 0deg 278deg, rgba(10,132,255,.08) 295deg, rgba(10,132,255,.56) 356deg, transparent 360deg);
  animation: pr-sweep 4.6s linear infinite;
}
.pr-orb::after {
  content: "";
  position: absolute; inset: 15%;
  border-radius: 50%;
  background: repeating-radial-gradient(circle at center, transparent 0 16px, rgba(255,255,255,.36) 17px 18px);
  opacity: .9;
}
.pr-orb-core {
  position: absolute; z-index: 1; left: 50%; top: 50%;
  width: 9px; height: 9px; margin: -4.5px 0 0 -4.5px; border-radius: 50%;
  background: var(--pr-blue);
  box-shadow: 0 0 0 5px rgba(10,132,255,.17), 0 0 18px rgba(10,132,255,.62);
}
@keyframes pr-sweep { to { transform: rotate(360deg); } }
@keyframes pr-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
@keyframes pr-spin { to { transform: rotate(360deg); } }
@keyframes pr-pulse { 0%,100% { opacity: .45; transform: scale(.9); } 50% { opacity: 1; transform: scale(1.15); } }

.pr-add-card {
  position: relative;
  padding: 20px;
  border-radius: 24px;
  border: 1px solid color-mix(in srgb, var(--pr-line) 68%, transparent);
  background: var(--pr-card-strong);
  -webkit-backdrop-filter: blur(24px) saturate(150%);
  backdrop-filter: blur(24px) saturate(150%);
  box-shadow: 0 1px 1px rgba(0,0,0,.03), 0 14px 34px -20px rgba(24,34,70,.28);
  animation: pr-rise .38s ease both;
}
.pr-add-head { display: flex; align-items: center; gap: 11px; margin-bottom: 13px; }
.pr-add-glyph {
  display: inline-flex; align-items: center; justify-content: center;
  width: 32px; height: 32px; border-radius: 11px;
  color: #fff; background: linear-gradient(145deg, #2997ff, #0a84ff 55%, #0060df);
  box-shadow: 0 5px 12px -5px rgba(10,132,255,.7), inset 0 1px 0 rgba(255,255,255,.35);
}
.pr-add-head strong { display: block; font-size: 15px; font-weight: 680; letter-spacing: -.01em; }
.pr-add-head small { display: block; margin-top: 2px; font-size: 12px; color: var(--pr-ink-2); }
.pr-add-row { display: flex; gap: 10px; align-items: stretch; }
.pr-input, .pr-select, .pr-edit-input {
  font: inherit; color: var(--pr-ink);
  border: 1px solid color-mix(in srgb, var(--pr-line) 92%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-2, #fff) 78%, transparent);
}
.pr-input {
  flex: 1 1 auto; min-width: 0; height: 44px; max-height: 112px;
  resize: none; padding: 11px 14px; border-radius: 14px; line-height: 1.45; font-size: 14px;
  outline: none; transition: border-color .16s, box-shadow .16s, background .16s;
}
.pr-input::placeholder { color: var(--pr-ink-2); opacity: .76; }
.pr-input:focus, .pr-select:focus, .pr-edit-input:focus {
  border-color: color-mix(in srgb, var(--pr-accent) 62%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--pr-accent) 18%, transparent);
  background: var(--pr-card-strong);
  outline: none;
}
.pr-select {
  height: 44px; border-radius: 14px; padding: 0 31px 0 13px; font-size: 13px;
  appearance: none; -webkit-appearance: none; cursor: pointer; outline: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238e8e93' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-repeat: no-repeat; background-position: right 11px center;
}
.pr-btn {
  appearance: none; -webkit-appearance: none; font: inherit; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  border-radius: 999px; border: 1px solid transparent; white-space: nowrap;
  transition: transform .12s ease, background .16s, border-color .16s, opacity .16s;
}
.pr-btn:active:not(:disabled) { transform: scale(.97); }
.pr-btn:disabled { opacity: .48; cursor: default; }
.pr-btn:focus-visible { outline: 2px solid var(--pr-accent); outline-offset: 2px; }
.pr-btn-primary {
  height: 44px; padding: 0 19px; color: #fff; font-size: 13px; font-weight: 650;
  background: linear-gradient(180deg, #2997ff, #0a7df0);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.3), 0 7px 16px -8px rgba(10,132,255,.9);
}
.pr-btn-primary:hover:not(:disabled) { filter: brightness(1.04); }
.pr-btn-ghost {
  height: 31px; padding: 0 11px; color: var(--pr-ink-2); font-size: 12px; font-weight: 560;
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-2,#fff) 70%, transparent);
  border-color: color-mix(in srgb, var(--pr-line) 72%, transparent);
}
.pr-btn-ghost:hover:not(:disabled) { color: var(--pr-ink); border-color: color-mix(in srgb, var(--pr-ink-2) 36%, transparent); }
.pr-btn-danger { color: var(--pr-red); }
.pr-btn-danger.pr-confirm { color: #fff; background: var(--pr-red); border-color: var(--pr-red); }
.pr-btn-link { border: 0; background: transparent; color: var(--pr-accent-ink); padding: 0; font-weight: 600; height: auto; }
.pr-notice {
  display: flex; align-items: flex-start; gap: 8px; margin-top: 12px; padding: 9px 12px; border-radius: 12px;
  font-size: 12px; line-height: 1.55;
  background: color-mix(in srgb, var(--pr-blue) 9%, transparent); color: var(--pr-accent-ink);
}
.pr-notice.error { color: var(--pr-red); background: color-mix(in srgb, var(--pr-red) 8%, transparent); }

.pr-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; margin: 24px 2px 14px; }
.pr-tabs {
  display: inline-flex; gap: 3px; padding: 3px; border-radius: 13px;
  border: 1px solid color-mix(in srgb, var(--pr-line) 56%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-3,#f2f2f7) 80%, transparent);
}
.pr-tab {
  appearance: none; border: 0; background: transparent; font: inherit; cursor: pointer;
  height: 31px; padding: 0 12px; border-radius: 10px; color: var(--pr-ink-2); font-size: 12px; font-weight: 590;
  display: inline-flex; align-items: center; gap: 6px; transition: background .16s, color .16s, box-shadow .16s;
}
.pr-tab:hover { color: var(--pr-ink); }
.pr-tab.active { color: var(--pr-ink); background: var(--pr-card-strong); box-shadow: 0 1px 4px rgba(0,0,0,.1), 0 0 0 .5px rgba(0,0,0,.04); }
.pr-tab-count {
  min-width: 18px; padding: 0 5px; height: 18px; border-radius: 999px;
  display: inline-flex; align-items: center; justify-content: center;
  font-variant-numeric: tabular-nums; font-size: 10px; font-weight: 670;
  background: color-mix(in srgb, var(--pr-ink-2) 13%, transparent);
}
.pr-tab.active .pr-tab-count { background: color-mix(in srgb, var(--pr-accent) 14%, transparent); color: var(--pr-accent-ink); }
.pr-tools { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pr-btn-sync {
  height: 34px; padding: 0 13px; border-radius: 11px; color: var(--pr-ink); font-size: 12px; font-weight: 590;
  background: var(--pr-card); border-color: color-mix(in srgb, var(--pr-line) 74%, transparent);
}
.pr-btn-sync:hover:not(:disabled) { background: var(--pr-card-strong); }
.pr-auto {
  display: inline-flex; align-items: center; gap: 7px; color: var(--pr-ink-2); font-size: 12px; cursor: pointer; user-select: none;
}
.pr-privacy {
  height: 34px; padding: 0 11px; gap: 6px; border-radius: 11px;
  border: 1px solid transparent; transition: background .16s, border-color .16s, color .16s;
}
.pr-privacy:hover { color: var(--pr-ink); }
.pr-privacy.on {
  color: var(--pr-accent-ink); font-weight: 650;
  background: color-mix(in srgb, var(--pr-accent) 10%, transparent);
  border-color: color-mix(in srgb, var(--pr-accent) 24%, transparent);
}
.pr-privacy .pr-switch { width: 30px; height: 18px; flex: 0 0 30px; }
.pr-privacy .pr-switch::after { width: 14px; height: 14px; top: 2px; left: 2px; }
.pr-privacy .pr-switch:checked { background: var(--pr-accent); }
.pr-privacy .pr-switch:checked::after { transform: translateX(12px); }
.pr-switch {
  appearance: none; -webkit-appearance: none; width: 34px; height: 20px; border-radius: 999px; margin: 0;
  background: color-mix(in srgb, var(--pr-ink-2) 28%, transparent); position: relative; cursor: pointer; transition: background .18s;
}
.pr-switch::after {
  content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%;
  background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.25); transition: transform .18s cubic-bezier(.3,1.25,.5,1);
}
.pr-switch:checked { background: var(--pr-green); }
.pr-switch:checked::after { transform: translateX(14px); }
.pr-switch:focus-visible { outline: 2px solid var(--pr-accent); outline-offset: 2px; }
.pr-interval { height: 34px; border-radius: 11px; padding: 0 27px 0 11px; font-size: 12px; }
.pr-interval:disabled { opacity: .55; }
.pr-crumb { display: flex; align-items: center; gap: 7px; margin: 1px 3px 11px; color: var(--pr-ink-2); font-size: 11px; }
.pr-crumb strong { color: var(--pr-ink); font-weight: 620; }

.pr-list { display: flex; flex-direction: column; gap: 12px; }
.pr-card {
  position: relative; overflow: hidden;
  border-radius: 22px;
  border: 1px solid color-mix(in srgb, var(--pr-line) 68%, transparent);
  background: var(--pr-card);
  -webkit-backdrop-filter: blur(20px) saturate(145%);
  backdrop-filter: blur(20px) saturate(145%);
  box-shadow: 0 1px 1px rgba(0,0,0,.025), 0 12px 28px -22px rgba(24,34,70,.25);
  animation: pr-rise .3s ease both;
  transition: border-color .18s, background .18s;
}
.pr-card:hover { background: var(--pr-card-strong); }
.pr-card::before {
  content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px;
  background: var(--pr-tone, var(--pr-gray));
}
.pr-card.pr-branded {
  isolation: isolate;
  color: var(--brand-ink);
  border-color: color-mix(in srgb, var(--brand-accent) 36%, transparent);
  background:
    radial-gradient(120% 180% at 102% -18%, color-mix(in srgb, var(--brand-accent) 28%, transparent) 0%, transparent 52%),
    repeating-linear-gradient(125deg, color-mix(in srgb, var(--brand-accent) 7%, transparent) 0 2px, transparent 2px 18px),
    linear-gradient(118deg, var(--brand) 0%, var(--brand-2) 100%);
  box-shadow:
    0 20px 38px -24px color-mix(in srgb, var(--brand) 76%, transparent),
    0 3px 10px -5px color-mix(in srgb, var(--brand) 34%, transparent),
    inset 0 1px 0 rgba(255,255,255,.2);
  transition: transform .18s ease, border-color .18s, box-shadow .18s;
}
.pr-card.pr-branded:hover {
  background:
    radial-gradient(120% 180% at 102% -18%, color-mix(in srgb, var(--brand-accent) 34%, transparent) 0%, transparent 54%),
    repeating-linear-gradient(125deg, color-mix(in srgb, var(--brand-accent) 9%, transparent) 0 2px, transparent 2px 18px),
    linear-gradient(118deg, var(--brand) 0%, var(--brand-2) 100%);
  transform: translateY(-1px);
  box-shadow:
    0 24px 42px -24px color-mix(in srgb, var(--brand) 82%, transparent),
    0 5px 14px -7px color-mix(in srgb, var(--brand) 42%, transparent),
    inset 0 1px 0 rgba(255,255,255,.24);
}
.pr-card.pr-branded::before {
  width: 5px;
  background: linear-gradient(180deg, var(--brand-accent), color-mix(in srgb, var(--brand-accent) 48%, var(--brand-2)));
}
.pr-card.pr-branded::after {
  content: attr(data-brand-mark);
  position: absolute;
  z-index: 0;
  top: -21px;
  right: 18px;
  padding: 0;
  font-family: "SF Pro Display", "Arial Black", "Segoe UI Black", "PingFang SC", sans-serif;
  font-size: clamp(78px, 10vw, 122px);
  font-weight: 900;
  letter-spacing: -.07em;
  line-height: 1;
  white-space: nowrap;
  color: var(--brand-accent);
  opacity: var(--brand-mark-opacity, .14);
  pointer-events: none;
  user-select: none;
}
.pr-card.pr-branded > * { position: relative; z-index: 1; }

/* 顺丰 · 经典黑 + 顺丰红（黑色上的一笔亮红） */
.pr-brand-sf {
  --brand: #111318; --brand-2: #2A0C12; --brand-accent: #FF3B47; --brand-highlight: #FFB3B8;
  --brand-ink: #fff; --brand-muted: rgba(255,255,255,.76); --brand-line: rgba(255,255,255,.2);
  --brand-panel: rgba(255,255,255,.11); --brand-panel-strong: rgba(255,255,255,.18);
  --brand-mark-opacity: .15;
}
/* 中通 · 专属蓝 */
.pr-brand-zto {
  --brand: #052F73; --brand-2: #0D5FC9; --brand-accent: #6FD6FF; --brand-highlight: #B9ECFF;
  --brand-ink: #fff; --brand-muted: rgba(255,255,255,.8); --brand-line: rgba(255,255,255,.24);
  --brand-panel: rgba(255,255,255,.12); --brand-panel-strong: rgba(255,255,255,.2);
  --brand-mark-opacity: .16;
}
/* 圆通 · 雅致紫 + 珊瑚橙红 */
.pr-brand-yto {
  --brand: #3B1768; --brand-2: #6B32B6; --brand-accent: #FF9E83; --brand-highlight: #FFD3C5;
  --brand-ink: #fff; --brand-muted: rgba(255,255,255,.8); --brand-line: rgba(255,255,255,.24);
  --brand-panel: rgba(255,255,255,.12); --brand-panel-strong: rgba(255,255,255,.2);
  --brand-mark-opacity: .18;
}
/* 申通 · 活力橙（暖杏色信笺 + 深棕文字） */
.pr-brand-sto {
  --brand: #FFD3A0; --brand-2: #FFA94D; --brand-accent: #B54708; --brand-highlight: #7A2E00;
  --brand-ink: #2E1704; --brand-muted: rgba(46,23,4,.76); --brand-line: rgba(100,44,0,.2);
  --brand-panel: rgba(255,255,255,.36); --brand-panel-strong: rgba(255,255,255,.52);
  --brand-mark-opacity: .16;
  --pr-blue: #0A5DAD; --pr-orange: #9A4A00; --pr-purple: #6B31A3; --pr-green: #176B3A; --pr-red: #B42318; --pr-brown: #8A4211; --pr-gray: #5D4B3A;
}
/* 韵达 · 明亮黄（黄油色卡片 + 深墨色文字） */
.pr-brand-yunda {
  --brand: #FFE566; --brand-2: #FFC928; --brand-accent: #7A4E00; --brand-highlight: #603C00;
  --brand-ink: #2B2100; --brand-muted: rgba(43,33,0,.76); --brand-line: rgba(86,61,0,.22);
  --brand-panel: rgba(255,255,255,.36); --brand-panel-strong: rgba(255,255,255,.5);
  --brand-mark-opacity: .13;
  --pr-blue: #0A5DAD; --pr-orange: #9A4A00; --pr-purple: #6B31A3; --pr-green: #176B3A; --pr-red: #B42318; --pr-brown: #8A4211; --pr-gray: #5B513B;
}
/* 极兔 · 品牌红 + 极速黑 */
.pr-brand-jt {
  --brand: #AB0F1A; --brand-2: #D9222C; --brand-accent: #17171B; --brand-highlight: #FFD6D6;
  --brand-ink: #fff; --brand-muted: rgba(255,255,255,.8); --brand-line: rgba(255,255,255,.24);
  --brand-panel: rgba(255,255,255,.12); --brand-panel-strong: rgba(255,255,255,.2);
  --brand-mark-opacity: .26;
}
/* 京东 · 京东红 + 暖金 */
.pr-brand-jd {
  --brand: #900D15; --brand-2: #C91C24; --brand-accent: #FFD27A; --brand-highlight: #FFE4B5;
  --brand-ink: #fff; --brand-muted: rgba(255,255,255,.8); --brand-line: rgba(255,255,255,.24);
  --brand-panel: rgba(255,255,255,.12); --brand-panel-strong: rgba(255,255,255,.2);
  --brand-mark-opacity: .18;
}
/* EMS · 经典蓝 + 橙色羽翼 */
.pr-brand-ems {
  --brand: #003F87; --brand-2: #006EC4; --brand-accent: #FF9A2E; --brand-highlight: #FFD6A5;
  --brand-ink: #fff; --brand-muted: rgba(255,255,255,.82); --brand-line: rgba(255,255,255,.24);
  --brand-panel: rgba(255,255,255,.12); --brand-panel-strong: rgba(255,255,255,.2);
  --brand-mark-opacity: .2;
}
/* 中国邮政 · 邮政绿 + 暖金 */
.pr-brand-post {
  --brand: #00552F; --brand-2: #007F49; --brand-accent: #FFE17C; --brand-highlight: #FFF0B8;
  --brand-ink: #fff; --brand-muted: rgba(255,255,255,.82); --brand-line: rgba(255,255,255,.24);
  --brand-panel: rgba(255,255,255,.12); --brand-panel-strong: rgba(255,255,255,.2);
  --brand-mark-opacity: .17;
}
/* 德邦 · 沉稳蓝 + 明亮黄 */
.pr-brand-deppon {
  --brand: #0B2350; --brand-2: #15448E; --brand-accent: #FFD23F; --brand-highlight: #FFE38A;
  --brand-ink: #fff; --brand-muted: rgba(255,255,255,.8); --brand-line: rgba(255,255,255,.24);
  --brand-panel: rgba(255,255,255,.12); --brand-panel-strong: rgba(255,255,255,.2);
  --brand-mark-opacity: .15;
}
/* 百世 · 品牌红橙 */
.pr-brand-best {
  --brand: #941219; --brand-2: #CD3B25; --brand-accent: #FFE0A6; --brand-highlight: #FFEBC2;
  --brand-ink: #fff; --brand-muted: rgba(255,255,255,.8); --brand-line: rgba(255,255,255,.24);
  --brand-panel: rgba(255,255,255,.12); --brand-panel-strong: rgba(255,255,255,.2);
  --brand-mark-opacity: .18;
}
/* 跨越 · 时效紫 + 流光金 */
.pr-brand-kye {
  --brand: #251052; --brand-2: #4B23A6; --brand-accent: #FFD166; --brand-highlight: #FFE9AA;
  --brand-ink: #fff; --brand-muted: rgba(255,255,255,.8); --brand-line: rgba(255,255,255,.24);
  --brand-panel: rgba(255,255,255,.12); --brand-panel-strong: rgba(255,255,255,.2);
  --brand-mark-opacity: .17;
}
.pr-brand-sf, .pr-brand-zto, .pr-brand-yto, .pr-brand-jt, .pr-brand-jd,
.pr-brand-ems, .pr-brand-post, .pr-brand-deppon, .pr-brand-best, .pr-brand-kye {
  --pr-blue: #8AD8FF; --pr-orange: #FFC07A; --pr-purple: #DDB8FF; --pr-green: #9EF0B4;
  --pr-red: #FFB4AE; --pr-brown: #F6C7A6; --pr-gray: #E5E7EB;
}
.pr-card.pr-branded .pr-avatar {
  width: 42px; height: 42px; flex-basis: 42px; border-radius: 14px;
  font-size: 16px; font-weight: 780; letter-spacing: -.02em;
  color: var(--brand-ink);
  background: var(--brand-panel-strong);
  border-color: var(--brand-line);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.24), 0 6px 14px -9px rgba(0,0,0,.36);
  -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px);
}
.pr-brand-zto .pr-avatar, .pr-brand-yto .pr-avatar, .pr-brand-sto .pr-avatar, .pr-brand-jt .pr-avatar { font-size: 12.5px; letter-spacing: -.035em; }
.pr-brand-ems .pr-avatar { font-size: 13px; letter-spacing: -.03em; }
.pr-card.pr-branded .pr-nickname, .pr-card.pr-branded .pr-carrier-name { color: var(--brand-ink); }
.pr-card.pr-branded .pr-carrier-extra { color: var(--brand-muted); }
.pr-card.pr-branded .pr-number { color: var(--brand-muted); }
.pr-card.pr-branded .pr-icon-btn { color: var(--brand-muted); }
.pr-card.pr-branded .pr-icon-btn:hover { color: var(--brand-ink); background: var(--brand-panel); }
.pr-card.pr-branded .pr-status-pill {
  color: var(--brand-ink);
  background: var(--brand-panel);
  border-color: var(--brand-line);
  -webkit-backdrop-filter: blur(12px) saturate(130%); backdrop-filter: blur(12px) saturate(130%);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.17);
}
.pr-card.pr-branded .pr-status-dot {
  width: 7px; height: 7px; background: var(--pr-tone, currentColor);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--pr-tone, currentColor) 20%, transparent);
}
.pr-card.pr-branded .pr-latest {
  color: var(--brand-ink);
  background: var(--brand-panel);
  border-left-color: var(--brand-accent);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.11);
  -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
}
.pr-card.pr-branded .pr-latest.muted { color: var(--brand-muted); }
.pr-card.pr-branded .pr-latest-time { color: var(--brand-highlight); opacity: .95; }
.pr-card.pr-branded .pr-inline-error { color: var(--brand-ink); opacity: .9; }
.pr-card.pr-branded .pr-card-foot { border-top-color: var(--brand-line); }
.pr-card.pr-branded .pr-source { color: var(--brand-muted); }
.pr-card.pr-branded .pr-btn-ghost:not(.pr-btn-danger) {
  color: var(--brand-ink);
  background: var(--brand-panel);
  border-color: var(--brand-line);
}
.pr-card.pr-branded .pr-btn-ghost:not(.pr-btn-danger):hover:not(:disabled) {
  color: var(--brand-ink); background: var(--brand-panel-strong);
  border-color: color-mix(in srgb, var(--brand-ink) 36%, transparent);
}
.pr-card.pr-branded .pr-btn-danger {
  color: var(--brand-ink); opacity: .9;
  background: var(--brand-panel); border-color: var(--brand-line);
}
.pr-card.pr-branded .pr-btn-danger:hover:not(:disabled) {
  color: var(--brand-ink); opacity: 1;
  background: var(--brand-panel-strong); border-color: color-mix(in srgb, var(--brand-ink) 36%, transparent);
}
.pr-card.pr-branded .pr-btn-danger.pr-confirm { color: #fff; background: #D92D20; border-color: #D92D20; opacity: 1; }
.pr-card.pr-branded .pr-edit-input { background: rgba(255,255,255,.94); color: #1d1d1f; border-color: var(--brand-line); }
.pr-card.pr-branded .pr-timeline { color: var(--brand-ink); }
.pr-card.pr-branded .pr-time-line-item::before { background: var(--brand-line); }
.pr-card.pr-branded .pr-time-dot { background: var(--brand-accent); opacity: .58; box-shadow: 0 0 0 3px var(--brand); }
.pr-card.pr-branded .pr-time-line-item.current .pr-time-dot { opacity: 1; box-shadow: 0 0 0 4px color-mix(in srgb, var(--brand-accent) 26%, transparent); }
.pr-card.pr-branded .pr-time-line-item time { color: var(--brand-muted); }
.pr-card.pr-branded .pr-time-line-item p { color: var(--brand-muted); }
.pr-card.pr-branded .pr-time-line-item.current p { color: var(--brand-ink); }
.pr-card.pr-branded .pr-time-location { opacity: .78; }
.pr-status-in_transit { --pr-tone: var(--pr-blue); }
.pr-status-out_for_delivery { --pr-tone: var(--pr-orange); }
.pr-status-pickup { --pr-tone: var(--pr-purple); }
.pr-status-delivered { --pr-tone: var(--pr-green); }
.pr-status-returning { --pr-tone: var(--pr-brown); }
.pr-status-exception { --pr-tone: var(--pr-red); }
.pr-status-unknown { --pr-tone: var(--pr-gray); }
.pr-card-inner { padding: 17px 19px 14px 22px; }
.pr-card-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.pr-box-id { display: flex; gap: 11px; min-width: 0; align-items: center; }
.pr-avatar {
  width: 40px; height: 40px; flex: 0 0 40px; border-radius: 13px;
  display: inline-flex; align-items: center; justify-content: center;
  font-size: 16px; font-weight: 720; color: var(--pr-tone, var(--pr-ink-2));
  background: color-mix(in srgb, var(--pr-tone, var(--pr-gray)) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--pr-tone, var(--pr-gray)) 21%, transparent);
}
.pr-title-wrap { min-width: 0; }
.pr-title { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px; font-size: 15px; font-weight: 680; letter-spacing: -.01em; line-height: 1.35; }
.pr-nickname { color: var(--pr-ink); }
.pr-carrier-name { color: var(--pr-ink); font-weight: 620; }
.pr-carrier-extra { font-size: 12px; font-weight: 500; color: var(--pr-ink-2); }
.pr-num-row { display: flex; align-items: center; gap: 7px; margin-top: 3px; min-width: 0; }
.pr-number { font-family: "SF Mono", "Cascadia Code", Consolas, monospace; font-size: 11.5px; letter-spacing: .025em; color: var(--pr-ink-2); user-select: text; }
.pr-icon-btn {
  appearance: none; background: transparent; border: 0; padding: 2px 4px; margin: 0; border-radius: 6px;
  color: var(--pr-ink-2); font: inherit; font-size: 11px; cursor: pointer; line-height: 1.3;
}
.pr-icon-btn:hover { color: var(--pr-accent-ink); background: color-mix(in srgb, var(--pr-accent) 8%, transparent); }
.pr-status-pill {
  display: inline-flex; align-items: center; gap: 6px; flex: 0 0 auto;
  padding: 5px 10px 5px 9px; border-radius: 999px;
  font-size: 12px; line-height: 1.2; font-weight: 650; color: var(--pr-tone, var(--pr-ink-2));
  background: color-mix(in srgb, var(--pr-tone, var(--pr-gray)) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--pr-tone, var(--pr-gray)) 21%, transparent);
}
.pr-status-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.pr-status-out_for_delivery .pr-status-dot, .pr-status-pickup .pr-status-dot, .pr-status-exception .pr-status-dot { animation: pr-pulse 1.6s ease-in-out infinite; }
.pr-spinner {
  width: 16px; height: 16px; display: inline-block; border-radius: 50%; flex: 0 0 auto;
  border: 2px solid color-mix(in srgb, currentColor 25%, transparent); border-top-color: currentColor;
  animation: pr-spin .8s linear infinite;
}
.pr-spinner-sm { width: 11px; height: 11px; border-width: 1.7px; }
.pr-latest {
  margin: 15px 0 0 51px; padding: 12px 14px 12px 15px;
  border-radius: 0 14px 14px 0;
  border-left: 2px solid color-mix(in srgb, var(--pr-tone, var(--pr-gray)) 52%, transparent);
  background: color-mix(in srgb, var(--pr-tone, var(--pr-gray)) 5%, transparent);
  font-size: 13.5px; line-height: 1.62;
  color: var(--pr-ink);
  word-break: break-word;
}
.pr-latest-time { display: block; margin-bottom: 3px; font-size: 11px; font-weight: 620; letter-spacing: .02em; color: var(--pr-tone, var(--pr-ink-2)); }
.pr-latest.muted { color: var(--pr-ink-2); }
.pr-inline-error { margin-top: 7px; font-size: 11.5px; color: var(--pr-red); line-height: 1.5; }
.pr-edit-row { display: flex; gap: 7px; margin: 12px 0 0 51px; align-items: center; }
.pr-edit-input { height: 34px; flex: 1; border-radius: 10px; padding: 0 11px; font-size: 13px; min-width: 0; outline: none; }

.pr-card-foot { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding: 12px 19px 12px 22px; border-top: 1px solid color-mix(in srgb, var(--pr-line) 46%, transparent); }
.pr-source { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; color: var(--pr-ink-2); font-size: 11px; min-width: 0; }
.pr-source .pr-sep { opacity: .42; }
.pr-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.pr-timeline { margin: 0 19px 4px 22px; padding: 2px 0 7px 0; }
.pr-time-line-item { position: relative; display: flex; gap: 12px; padding: 0 0 15px 0; font-size: 12.5px; line-height: 1.58; }
.pr-time-line-item:last-child { padding-bottom: 7px; }
.pr-time-line-item::before { content: ""; position: absolute; left: 4px; top: 12px; bottom: -2px; width: 1px; background: color-mix(in srgb, var(--pr-line) 88%, transparent); }
.pr-time-line-item:last-child::before { display: none; }
.pr-time-dot { position: relative; z-index: 1; flex: 0 0 9px; width: 9px; height: 9px; border-radius: 50%; margin-top: 5px; background: var(--pr-tone, var(--pr-gray)); opacity: .42; box-shadow: 0 0 0 3px var(--pr-card-strong); }
.pr-time-line-item.current .pr-time-dot { opacity: 1; box-shadow: 0 0 0 4px color-mix(in srgb, var(--pr-tone,var(--pr-blue)) 16%, transparent); }
.pr-time-body { min-width: 0; flex: 1; }
.pr-time-line-item time { display: block; font-size: 11px; color: var(--pr-ink-2); font-variant-numeric: tabular-nums; letter-spacing: .015em; }
.pr-time-line-item p { margin: 1px 0 0; color: var(--pr-ink-2); }
.pr-time-line-item.current p { color: var(--pr-ink); font-weight: 520; }
.pr-time-location { margin-left: 5px; opacity: .7; font-size: 11px; }

.pr-empty {
  padding: 46px 20px 42px; text-align: center;
  border-radius: 24px; border: 1px dashed color-mix(in srgb, var(--pr-line) 92%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-2,#fff) 53%, transparent);
  -webkit-backdrop-filter: blur(20px); backdrop-filter: blur(20px);
  animation: pr-rise .35s ease both;
}
.pr-empty-rings { width: 78px; height: 78px; margin: 0 auto 17px; border-radius: 50%; display: flex; align-items: center; justify-content: center; border: 1px solid color-mix(in srgb, var(--pr-accent) 24%, transparent); background: radial-gradient(circle, color-mix(in srgb, var(--pr-accent) 12%, transparent), transparent 65%); }
.pr-empty-rings > span { width: 48px; height: 48px; border-radius: 50%; display: flex; align-items: center; justify-content: center; border: 1px solid color-mix(in srgb, var(--pr-accent) 26%, transparent); color: var(--pr-accent); }
.pr-empty h3 { margin: 0 0 8px; font-size: 17px; font-weight: 690; letter-spacing: -.015em; }
.pr-empty p { margin: 0 auto; max-width: 390px; color: var(--pr-ink-2); font-size: 13px; line-height: 1.75; }
.pr-foot { display: flex; justify-content: space-between; gap: 10px 24px; flex-wrap: wrap; margin: 18px 3px 0; color: var(--pr-ink-2); font-size: 10.5px; line-height: 1.65; opacity: .9; }
.pr-loading { min-height: 56vh; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 14px; color: var(--pr-ink-2); font-size: 13px; text-align: center; }
.pr-loading .pr-spinner { width: 26px; height: 26px; border-width: 2px; color: var(--pr-accent); }
.pr-loading small { opacity: .7; }

.pr-rail-icon { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; }
.pr-rail-dot { position: absolute; right: -2px; top: -2px; width: 7px; height: 7px; border-radius: 50%; background: #ff9500; box-shadow: 0 0 0 1.5px var(--dsw-alias-bg-base, #fff); }
@media (max-width: 720px) {
  .pr-shell { padding: 22px 14px 60px; }
  .pr-orb { width: 88px; height: 88px; flex-basis: 88px; }
  .pr-add-row { flex-wrap: wrap; }
  .pr-input { flex-basis: 100%; }
  .pr-add-row .pr-select { flex: 1 1 140px; }
  .pr-add-row .pr-btn-primary { flex: 1 1 140px; }
  .pr-latest { margin-left: 0; }
  .pr-edit-row { margin-left: 0; }
  .pr-toolbar { align-items: flex-start; flex-direction: column; }
}
@media (prefers-reduced-motion: reduce) {
  .pr-orb::before, .pr-card, .pr-add-card, .pr-empty { animation: none; }
  .pr-status-dot { animation: none !important; }
}
`

    async function postJson(path, body) {
      let response
      try {
        response = await fetch(API + path, {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body || {}),
        })
      } catch {
        throw new Error('连接本地快递雷达接口失败，请确认插件仍然启用。')
      }
      let json = null
      try {
        json = await response.json()
      } catch {
        // handled below
      }
      if (!response.ok || !json || json.ok === false) {
        throw new Error((json && json.error) || `本地接口返回 HTTP ${response.status}`)
      }
      return json
    }

    function changed() {
      try {
        window.dispatchEvent(new Event('parcel-radar-changed'))
      } catch {
        // no-op
      }
    }

    function parseTime(value) {
      if (!value) return null
      const d = new Date(String(value).replace(' ', 'T'))
      return Number.isNaN(d.getTime()) ? null : d
    }

    function relativeTime(value) {
      const date = parseTime(value)
      if (!date) return value || ''
      const diff = Date.now() - date.getTime()
      if (diff < 0) return String(value).slice(0, 16)
      if (diff < 60_000) return '刚刚'
      if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
      if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
      if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`
      return `${date.getMonth() + 1}月${date.getDate()}日`
    }

    function clockTime(value) {
      const date = parseTime(value)
      if (!date) return ''
      return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`
    }

    // Privacy mode is display-only: stored tracking numbers and raw responses
    // stay untouched, so turning the mask off restores everything immediately.
    function maskTrackingNumber(value) {
      const chars = Array.from(String(value || '').trim())
      if (chars.length === 0) return ''
      if (chars.length <= 8) return '•'.repeat(chars.length)
      const head = 3
      const tail = 4
      return chars.slice(0, head).join('') + '•'.repeat(Math.max(2, chars.length - head - tail)) + chars.slice(-tail).join('')
    }

    function maskPhoneNumbers(value) {
      return String(value == null ? '' : value)
        // Mainland mobile numbers, optionally with +86 / 86 / 0086 and separators.
        .replace(/(?<!\d)(?:(\+?86|0086)[\s-]?)?(1[3-9]\d)[\s-]?(\d{4})[\s-]?(\d{4})(?!\d)/g,
          (match, country, prefix, middle, tail) => `${country ? `${country} ` : ''}${prefix}••••${tail}`)
        // Mainland landline numbers with an area code.
        .replace(/(?<!\d)(\(?0\d{2,3}\)?)[\s-]?(\d{7,8})(?!\d)/g,
          (match, area) => `${area}-••••••••`)
        // 400 / 800 service numbers.
        .replace(/(?<!\d)([48]00)[\s-]?(\d{3})[\s-]?(\d{4})(?!\d)/g,
          (match, prefix) => `${prefix}-•••-••••`)
        // Courier / business hotlines such as 95311, 95720, 950616, 11183.
        .replace(/(?<!\d)(?:95\d{3}|96\d{3}|950\d{2,4}|1118[35])(?!\d)/g,
          (match) => '•'.repeat(match.length))
    }

    function escapeRegExp(value) {
      return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    }

    function maskSensitiveText(value, trackingNumbers) {
      let out = String(value == null ? '' : value)
      const numbers = Array.from(new Set((trackingNumbers || []).map((n) => String(n || '').trim()).filter(Boolean)))
        .sort((a, b) => b.length - a.length)
      // Mask each tracked parcel number first, including appearances inside a
      // timeline message, before applying telephone number patterns.
      for (const number of numbers) {
        out = out.replace(new RegExp(escapeRegExp(number), 'gi'), (match) => maskTrackingNumber(match))
      }
      return maskPhoneNumbers(out)
    }

    function copyText(text) {
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          return navigator.clipboard.writeText(text)
        }
      } catch {
        // fall through
      }
      try {
        const ta = document.createElement('textarea')
        ta.value = text
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        ta.remove()
        return Promise.resolve()
      } catch {
        return Promise.reject(new Error('复制失败'))
      }
    }

    function Icon({ name, size = 16 }) {
      const common = {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.9,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      }
      if (name === 'plus') return h('svg', common, h('path', { d: 'M12 5v14M5 12h14' }))
      if (name === 'refresh') return h('svg', common, h('path', { d: 'M20 11a8.1 8.1 0 0 0-14.8-3.7L4 9M4 4v5h5M4 13a8.1 8.1 0 0 0 14.8 3.7L20 15m0 5v-5h-5' }))
      if (name === 'copy') return h('svg', common, h('rect', { x: 8, y: 8, width: 11, height: 11, rx: 2 }), h('path', { d: 'M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2' }))
      if (name === 'trash') return h('svg', common, h('path', { d: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5' }))
      if (name === 'pencil') return h('svg', common, h('path', { d: 'M4 20h4l10.5-10.5a1.5 1.5 0 0 0 0-2.1L17 5.9a1.5 1.5 0 0 0-2.1 0L4 16.5V20ZM13.5 7.5l3 3' }))
      if (name === 'chevron') return h('svg', common, h('path', { d: 'm6 9 6 6 6-6' }))
      if (name === 'box') return h('svg', common, h('path', { d: 'm21 8-9-5-9 5 9 5 9-5ZM3 8v8l9 5 9-5V8M12 13v8' }))
      if (name === 'eye') return h('svg', common, h('path', { d: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z' }), h('circle', { cx: 12, cy: 12, r: 2.7 }))
      if (name === 'eyeOff') return h('svg', common, h('path', { d: 'm3 3 18 18M10.6 5.6c.45-.07.92-.1 1.4-.1 6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.5 3.4M6.6 6.7C4 8.5 2.5 12 2.5 12S6 18.5 12 18.5c1.2 0 2.3-.27 3.3-.68M9.9 9.9a3 3 0 0 0 4.2 4.2' }))
      return null
    }

    /**
     * Sidebar icon with a small live badge. It asks the local host for state on
     * mount and whenever the panel reports a change.
     */
    function ParcelRailIcon() {
      const [badge, setBadge] = useState({ active: 0, attention: 0 })
      useEffect(() => {
        let alive = true
        async function check() {
          try {
            const r = await fetch(API + '/state', { credentials: 'same-origin', cache: 'no-store' })
            if (!r.ok) return
            const j = await r.json()
            if (!alive || !Array.isArray(j.parcels)) return
            const active = j.parcels.filter((p) => p.status !== 'delivered').length
            const attention = j.parcels.filter((p) => ['pickup', 'out_for_delivery', 'exception'].includes(p.status)).length
            setBadge({ active, attention })
          } catch {
            // silent; the page shows actionable errors
          }
        }
        check()
        const id = setInterval(check, 20_000)
        const onChanged = () => check()
        window.addEventListener('parcel-radar-changed', onChanged)
        return () => {
          alive = false
          clearInterval(id)
          window.removeEventListener('parcel-radar-changed', onChanged)
        }
      }, [])
      const label = badge.active > 0 ? `快递雷达 · ${badge.active} 个包裹进行中` : '快递雷达'
      return h(
        'span',
        { className: 'pr-rail-icon', title: label, role: 'img', 'aria-label': label },
        h('svg', { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
          h('circle', { cx: 12, cy: 12, r: 8.8 }),
          h('circle', { cx: 12, cy: 12, r: 4.8, opacity: .74 }),
          h('path', { d: 'M12 12l5.1-4.1', opacity: .95 }),
          h('circle', { cx: 12, cy: 12, r: 1.5, fill: 'currentColor', stroke: 'none' }),
        ),
        badge.active > 0 ? h('span', { className: 'pr-rail-dot', style: badge.attention > 0 ? null : { background: '#0a84ff' } }) : null,
      )
    }

    function ParcelPanel() {
      const [state, setState] = useState(null)
      const [fatal, setFatal] = useState('')
      const [input, setInput] = useState('')
      const [carrier, setCarrier] = useState('')
      const [adding, setAdding] = useState(false)
      const [notice, setNotice] = useState(null)
      const [filter, setFilter] = useState('all')
      const [expanded, setExpanded] = useState({})
      const [editingId, setEditingId] = useState('')
      const [editValue, setEditValue] = useState('')
      const [confirmId, setConfirmId] = useState('')
      const [copiedId, setCopiedId] = useState('')
      const [savingSettings, setSavingSettings] = useState(false)
      const [savingEdit, setSavingEdit] = useState(false)
      const confirmTimer = useRef(null)
      const noticeTimer = useRef(null)

      useEffect(() => {
        let alive = true
        async function pull() {
          try {
            const r = await fetch(API + '/state', { credentials: 'same-origin', cache: 'no-store' })
            let j = null
            try {
              j = await r.json()
            } catch {
              // handled below
            }
            if (!alive) return
            if (!r.ok || !j || !j.ok) throw new Error((j && j.error) || `本地接口返回 HTTP ${r.status}`)
            setState(j)
            setFatal('')
          } catch (error) {
            if (alive) setFatal(error instanceof Error ? error.message : String(error))
          }
        }
        pull()
        const id = setInterval(pull, 1500)
        const onChanged = () => pull()
        window.addEventListener('parcel-radar-changed', onChanged)
        return () => {
          alive = false
          clearInterval(id)
          window.removeEventListener('parcel-radar-changed', onChanged)
          if (confirmTimer.current) clearTimeout(confirmTimer.current)
          if (noticeTimer.current) clearTimeout(noticeTimer.current)
        }
      }, [])

      useEffect(() => {
        if (!notice) return
        if (noticeTimer.current) clearTimeout(noticeTimer.current)
        noticeTimer.current = setTimeout(() => setNotice(null), notice.kind === 'error' ? 8000 : 4500)
        return () => {
          if (noticeTimer.current) clearTimeout(noticeTimer.current)
        }
      }, [notice])

      function flash(text, kind = 'info') {
        setNotice({ text, kind })
      }

      if (!state) {
        return h(
          'div',
          { className: 'pr-root' },
          h(
            'div',
            { className: 'pr-loading' },
            fatal ? h(Icon, { name: 'refresh', size: 26 }) : h('span', { className: 'pr-spinner' }),
            h('div', null, fatal ? `快递雷达暂时连不上本地接口` : '正在唤醒快递雷达…'),
            fatal ? h('small', null, fatal) : null,
          ),
        )
      }

      const parcels = Array.isArray(state.parcels) ? state.parcels : []
      const meta = state.meta || { carriers: [], intervals: [5, 10, 15, 30, 60] }
      const settings = state.settings || { autoRefresh: true, intervalMinutes: 10 }
      const privacyMode = Boolean(settings.redactSensitive)
      const sensitiveNumbers = parcels.map((p) => p.trackingNumber).filter(Boolean)
      const displayText = (value) => privacyMode ? maskSensitiveText(value, sensitiveNumbers) : String(value == null ? '' : value)
      const counts = {
        all: parcels.length,
        moving: parcels.filter((p) => ['in_transit', 'out_for_delivery'].includes(p.status)).length,
        pickup: parcels.filter((p) => p.status === 'pickup').length,
        attention: parcels.filter((p) => ['exception', 'returning'].includes(p.status)).length,
        unknown: parcels.filter((p) => p.status === 'unknown').length,
        noInfo: parcels.filter((p) => p.status === 'no_info').length,
        delivered: parcels.filter((p) => p.status === 'delivered').length,
      }
      const tabs = [
        { key: 'all', label: '全部', count: counts.all },
        { key: 'moving', label: '在路上', count: counts.moving },
        { key: 'pickup', label: '待取件', count: counts.pickup },
        ...(counts.attention > 0 ? [{ key: 'attention', label: '需留意', count: counts.attention }] : []),
        ...(counts.unknown > 0 ? [{ key: 'unknown', label: '状态未知', count: counts.unknown }] : []),
        ...(counts.noInfo > 0 ? [{ key: 'no_info', label: '无物流信息', count: counts.noInfo }] : []),
        { key: 'delivered', label: '已签收', count: counts.delivered },
      ]
      const shown = parcels
        .filter((p) => {
          if (filter === 'all') return true
          if (filter === 'moving') return ['in_transit', 'out_for_delivery'].includes(p.status)
          if (filter === 'pickup') return p.status === 'pickup'
          if (filter === 'attention') return ['exception', 'returning'].includes(p.status)
          if (filter === 'unknown') return p.status === 'unknown'
          if (filter === 'no_info') return p.status === 'no_info'
          return p.status === 'delivered'
        })
        .slice()
        .sort((a, b) => {
          const ra = STATUS_RANK[a.status] ?? 7
          const rb = STATUS_RANK[b.status] ?? 7
          if (ra !== rb) return ra - rb
          return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
        })
      const activeCount = parcels.filter((p) => p.status !== 'delivered').length
      const checkingAny = parcels.some((p) => p.checking)

      async function handleAdd(event) {
        event.preventDefault()
        const text = input.trim()
        if (!text || adding) return
        setAdding(true)
        try {
          const j = await postJson('/add', { numbers: text, carrier: carrier || '' })
          const result = j.result || { added: [], skipped: [], invalid: [] }
          setState(j)
          const parts = []
          if (result.added.length) parts.push(`已加入 ${result.added.length} 个包裹，正在查询轨迹`)
          if (result.skipped.length) parts.push(`${result.skipped.length} 个已在列表里`)
          if (result.invalid.length) parts.push(`${result.invalid.length} 个格式不对：${result.invalid.slice(0, 3).join('、')}`)
          if (parts.length) flash(parts.join('；'), result.added.length ? 'info' : 'error')
          if (result.added.length) {
            setInput('')
            if (filter === 'delivered') setFilter('all')
            changed()
          }
        } catch (error) {
          flash(error instanceof Error ? error.message : String(error), 'error')
        } finally {
          setAdding(false)
        }
      }

      async function refreshAll() {
        try {
          const j = await postJson('/refresh', {})
          setState(j)
          changed()
          if (activeCount === 0 && parcels.some((p) => p.status === 'delivered')) {
            flash('已签收的包裹不会自动重复查询；可以点单张卡片上的「刷新」。')
          }
        } catch (error) {
          flash(error instanceof Error ? error.message : String(error), 'error')
        }
      }

      async function refreshOne(id) {
        try {
          const j = await postJson('/refresh', { id })
          setState(j)
          changed()
        } catch (error) {
          flash(error instanceof Error ? error.message : String(error), 'error')
        }
      }

      async function saveSettings(patch) {
        setSavingSettings(true)
        try {
          const j = await postJson('/settings', patch)
          setState(j)
          changed()
          if (typeof patch.redactSensitive === 'boolean') {
            flash(patch.redactSensitive ? '隐私打码已开启：只遮盖单号和电话号码，其他物流信息照常显示。' : '隐私打码已关闭，恢复显示完整单号和电话号码。')
          } else {
            flash(patch.autoRefresh === false ? '自动巡航已暂停，仍可手动刷新。' : patch.autoRefresh === true ? `自动巡航已开启，每 ${j.settings.intervalMinutes} 分钟同步一次。` : `自动同步间隔已设为 ${j.settings.intervalMinutes} 分钟。`)
          }
        } catch (error) {
          flash(error instanceof Error ? error.message : String(error), 'error')
        } finally {
          setSavingSettings(false)
        }
      }

      function startEdit(parcel) {
        setEditingId(parcel.id)
        setEditValue(parcel.nickname || '')
        setConfirmId('')
      }

      async function submitEdit(event) {
        if (event) event.preventDefault()
        if (!editingId || savingEdit) return
        setSavingEdit(true)
        try {
          const j = await postJson('/update', { id: editingId, nickname: editValue })
          setState(j)
          changed()
          setEditingId('')
          setEditValue('')
          flash('备注已保存，只显示在本机。')
        } catch (error) {
          flash(error instanceof Error ? error.message : String(error), 'error')
        } finally {
          setSavingEdit(false)
        }
      }

      async function removeParcel(id) {
        if (confirmId !== id) {
          setConfirmId(id)
          if (confirmTimer.current) clearTimeout(confirmTimer.current)
          confirmTimer.current = setTimeout(() => setConfirmId(''), 5000)
          return
        }
        if (confirmTimer.current) clearTimeout(confirmTimer.current)
        setConfirmId('')
        try {
          const j = await postJson('/remove', { id })
          setState(j)
          changed()
          if (editingId === id) setEditingId('')
          flash('已从雷达中删除这个包裹，本地记录也一起删掉了。')
        } catch (error) {
          flash(error instanceof Error ? error.message : String(error), 'error')
        }
      }

      async function copyNumber(parcel) {
        try {
          await copyText(parcel.trackingNumber)
          setCopiedId(parcel.id)
          setTimeout(() => setCopiedId((current) => (current === parcel.id ? '' : current)), 1600)
        } catch {
          flash(privacyMode ? '复制失败；请先关闭隐私打码，再手动选中单号复制。' : '复制失败，可以手动选中单号复制。', 'error')
        }
      }

      function renderParcel(parcel) {
        const metaStatus = STATUS_META[parcel.status] || STATUS_META.unknown
        const tone = metaStatus.tone
        const checking = Boolean(parcel.checking)
        const nodes = Array.isArray(parcel.nodes) ? parcel.nodes : []
        const isOpen = Boolean(expanded[parcel.id])
        const hasName = Boolean(parcel.nickname)
        const carrierName = parcel.carrierName || (checking ? '等待识别快递公司' : '未识别快递公司')
        const brand = resolveCarrierBrand(parcel)
        const avatarText = brand ? brand.badge : (carrierName || parcel.trackingNumber || '包').trim().slice(0, 1)
        const hasTrace = nodes.length > 0
        const statusLabel = checking && parcel.statusLabel === '正在查询' ? '查询中…' : hasTrace ? (parcel.statusLabel || metaStatus.label) : '暂无物流信息'
        const timeLabel = parcel.latestTime ? relativeTime(parcel.latestTime) : ''
        const rawLatestBody = checking && nodes.length === 0
          ? '正在查询物流信息…'
          : hasTrace ? parcel.latestText : '暂无物流信息'
        const latestBody = displayText(rawLatestBody)
        const displayNumber = privacyMode ? maskTrackingNumber(parcel.trackingNumber) : parcel.trackingNumber
        const displayNickname = displayText(parcel.nickname)
        const displayCarrierName = displayText(carrierName)
        const displayError = displayText(parcel.error || '')
        return h(
          'article',
          {
            key: parcel.id,
            className: `pr-card pr-status-${parcel.status || 'unknown'}${brand ? ` pr-branded pr-brand-${brand.id}` : ''}`,
            'data-brand-mark': brand ? brand.mark : undefined,
            'aria-label': `${displayNickname || displayCarrierName} ${displayNumber} ${statusLabel}`,
          },
          h(
            'div',
            { className: 'pr-card-inner' },
            h(
              'div',
              { className: 'pr-card-top' },
              h(
                'div',
                { className: 'pr-box-id' },
                h('span', { className: 'pr-avatar', 'aria-hidden': true }, avatarText),
                h(
                  'div',
                  { className: 'pr-title-wrap' },
                  h(
                    'div',
                    { className: 'pr-title' },
                    hasName ? h('span', { className: 'pr-nickname' }, displayNickname) : null,
                    h('span', { className: 'pr-carrier-name' }, displayCarrierName),
                    parcel.providerLabel && parcel.providerLabel !== '暂无' ? h('span', { className: 'pr-carrier-extra' }, `via ${parcel.providerLabel}`) : null,
                  ),
                  h(
                    'div',
                    { className: 'pr-num-row' },
                    h('span', { className: 'pr-number', title: privacyMode ? '隐私打码已开启，仅遮盖界面显示' : '完整快递单号' }, displayNumber),
                    h(
                      'button',
                      { type: 'button', className: 'pr-icon-btn', title: privacyMode ? '复制完整单号；界面打码不会改变剪贴板内容' : '复制单号', onClick: () => copyNumber(parcel) },
                      copiedId === parcel.id ? '已复制' : privacyMode ? '复制原号' : '复制',
                    ),
                  ),
                ),
              ),
              h(
                'span',
                { className: 'pr-status-pill', title: checking ? '正在同步最新物流' : metaStatus.label },
                checking ? h('span', { className: 'pr-spinner pr-spinner-sm' }) : h('span', { className: 'pr-status-dot' }),
                statusLabel,
              ),
            ),
            h(
              'div',
              { className: `pr-latest${!hasTrace ? ' muted' : ''}` },
              timeLabel ? h('span', { className: 'pr-latest-time' }, `最新动态 · ${timeLabel}`) : null,
              latestBody,
              parcel.error && !hasTrace ? h('div', { className: 'pr-inline-error' }, `本次查询未成功：${displayError}`) : null,
            ),
            editingId === parcel.id
              ? h(
                  'form',
                  { className: 'pr-edit-row', onSubmit: submitEdit },
                  h('input', {
                    className: 'pr-edit-input',
                    value: editValue,
                    maxLength: 80,
                    autoFocus: true,
                    placeholder: '给包裹起个好认的名字，例如：猫粮、给妈妈的衣服',
                    'aria-label': '包裹备注',
                    onChange: (event) => setEditValue(event.target.value),
                    onKeyDown: (event) => {
                      if (event.key === 'Escape') setEditingId('')
                    },
                  }),
                  h('button', { type: 'submit', className: 'pr-btn pr-btn-ghost', disabled: savingEdit }, savingEdit ? '保存中' : '保存'),
                  h('button', { type: 'button', className: 'pr-btn pr-btn-ghost', onClick: () => setEditingId('') }, '取消'),
                )
              : null,
          ),
          nodes.length > 1 && isOpen
            ? h(
                'div',
                { className: 'pr-timeline', role: 'list', 'aria-label': '物流轨迹，从新到旧' },
                nodes.map((node, index) =>
                  h(
                    'div',
                    { key: `${node.time}-${index}`, className: `pr-time-line-item${index === 0 ? ' current' : ''}`, role: 'listitem' },
                    h('span', { className: 'pr-time-dot' }),
                    h(
                      'div',
                      { className: 'pr-time-body' },
                      h('time', null, relativeTime(node.time || ''), node.time ? ` · ${node.time}` : ''),
                      h('p', null, displayText(node.text), node.location ? h('span', { className: 'pr-time-location' }, `· ${displayText(node.location)}`) : null),
                    ),
                  ),
                ),
              )
            : null,
          h(
            'div',
            { className: 'pr-card-foot' },
            h(
              'div',
              { className: 'pr-source' },
              h('span', null, hasTrace ? (parcel.providerLabel && parcel.providerLabel !== '暂无' ? `数据源：${parcel.providerLabel}` : '数据源：免费公共查询') : '尚无可展示的物流数据'),
              parcel.lastCheckedAt ? h('span', { className: 'pr-sep' }, '·') : null,
              parcel.lastCheckedAt ? h('span', null, `最近核对 ${relativeTime(parcel.lastCheckedAt)} ${clockTime(parcel.lastCheckedAt)}`) : null,
            ),
            h(
              'div',
              { className: 'pr-actions' },
              nodes.length > 0
                ? h(
                    'button',
                    { type: 'button', className: 'pr-btn pr-btn-ghost', onClick: () => setExpanded((old) => ({ ...old, [parcel.id]: !old[parcel.id] })) },
                    nodes.length > 1 ? (isOpen ? '收起轨迹' : `全部轨迹 · ${nodes.length}`) : '1 条轨迹',
                    nodes.length > 1 ? h('span', { style: { display: 'inline-flex', transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform .16s' } }, h(Icon, { name: 'chevron', size: 12 })) : null,
                  )
                : null,
              h(
                'button',
                { type: 'button', className: 'pr-btn pr-btn-ghost', title: '给这个包裹起个备注名', onClick: () => startEdit(parcel) },
                h(Icon, { name: 'pencil', size: 12 }),
                hasName ? '改备注' : '备注',
              ),
              h(
                'button',
                { type: 'button', className: 'pr-btn pr-btn-ghost', disabled: checking, title: '立即重新查询这个包裹', onClick: () => refreshOne(parcel.id) },
                checking ? h('span', { className: 'pr-spinner pr-spinner-sm' }) : h(Icon, { name: 'refresh', size: 12 }),
                checking ? '同步中' : '刷新',
              ),
              h(
                'button',
                { type: 'button', className: `pr-btn pr-btn-ghost pr-btn-danger${confirmId === parcel.id ? ' pr-confirm' : ''}`, title: '删除这个包裹及本地记录', onClick: () => removeParcel(parcel.id) },
                h(Icon, { name: 'trash', size: 12 }),
                confirmId === parcel.id ? '确认删除' : '删除',
              ),
            ),
          ),
        )
      }

      return h(
        'div',
        { className: 'pr-root' },
        h(
          'div',
          { className: 'pr-shell' },
          h(
            'header',
            { className: 'pr-hero' },
            h(
              'div',
              { className: 'pr-hero-copy' },
              h('div', { className: 'pr-eyebrow' }, h('span', { className: `pr-live-dot${settings.autoRefresh ? '' : ' off'}` }), settings.autoRefresh ? `PARCEL RADAR · 自动巡航中 · 每 ${settings.intervalMinutes} 分钟` : 'PARCEL RADAR · 手动巡航'),
              h('h1', null, '快递雷达'),
              h('p', null, '把散落在各个 App 的包裹，收进同一个窗口。', h('br'), '粘贴单号，轨迹、派送和取件状态都会在这里慢慢亮起来。'),
            ),
            h('div', { className: 'pr-orb', 'aria-hidden': true }, h('span', { className: 'pr-orb-core' })),
          ),
          h(
            'form',
            { className: 'pr-add-card', onSubmit: handleAdd },
            h(
              'div',
              { className: 'pr-add-head' },
              h('span', { className: 'pr-add-glyph' }, h(Icon, { name: 'plus', size: 18 })),
              h('div', null, h('strong', null, '添加包裹'), h('small', null, '直接粘贴单号；一次贴多个也可以，用空格或换行隔开')),
            ),
            h(
              'div',
              { className: 'pr-add-row' },
              h('textarea', {
                className: 'pr-input',
                rows: 1,
                value: input,
                placeholder: '输入或粘贴快递单号，例如 SF1234567890123',
                'aria-label': '快递单号',
                spellCheck: false,
                autoCapitalize: 'characters',
                onChange: (event) => {
                  setInput(event.target.value)
                  const el = event.target
                  el.style.height = '44px'
                  const next = Math.min(112, Math.max(44, el.scrollHeight))
                  el.style.height = `${next}px`
                },
                onKeyDown: (event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    handleAdd(event)
                  }
                },
              }),
              h(
                'select',
                { className: 'pr-select', value: carrier, 'aria-label': '快递公司（可选）', disabled: adding, onChange: (event) => setCarrier(event.target.value) },
                h('option', { value: '' }, '自动识别快递公司'),
                (meta.carriers || []).map((c) => h('option', { key: c.code, value: c.code }, c.name)),
              ),
              h(
                'button',
                { type: 'submit', className: 'pr-btn pr-btn-primary', disabled: adding || !input.trim() },
                adding ? h('span', { className: 'pr-spinner pr-spinner-sm' }) : h(Icon, { name: 'plus', size: 15 }),
                adding ? '正在加入…' : '添加到雷达',
              ),
            ),
            notice ? h('div', { className: `pr-notice${notice.kind === 'error' ? ' error' : ''}`, role: 'status' }, h('span', null, notice.kind === 'error' ? '!' : '✓'), h('span', null, notice.text)) : null,
            fatal ? h('div', { className: 'pr-notice error', role: 'alert' }, h('span', null, '!'), h('span', null, `后台连接暂时中断：${fatal}（页面会自动重试）`)) : null,
          ),
          h(
            'div',
            { className: 'pr-toolbar' },
            h(
              'div',
              { className: 'pr-tabs', role: 'tablist', 'aria-label': '按物流状态筛选' },
              tabs.map((tab) =>
                h(
                  'button',
                  {
                    key: tab.key,
                    type: 'button',
                    role: 'tab',
                    'aria-selected': filter === tab.key,
                    className: `pr-tab${filter === tab.key ? ' active' : ''}`,
                    onClick: () => setFilter(tab.key),
                  },
                  tab.label,
                  h('span', { className: 'pr-tab-count' }, tab.count),
                ),
              ),
            ),
            h(
              'div',
              { className: 'pr-tools' },
              h(
                'button',
                { type: 'button', className: 'pr-btn pr-btn-sync', disabled: checkingAny || activeCount === 0, title: activeCount === 0 ? '没有进行中的包裹' : '立即同步所有未签收包裹', onClick: refreshAll },
                checkingAny ? h('span', { className: 'pr-spinner pr-spinner-sm' }) : h(Icon, { name: 'refresh', size: 13 }),
                checkingAny ? '正在同步…' : '立即同步',
              ),
              h(
                'label',
                {
                  className: `pr-auto pr-privacy${privacyMode ? ' on' : ''}`,
                  title: '开启后仅在界面上遮盖快递单号和电话号码，其他物流信息照常显示；不会修改本地原始数据。复制按钮仍会复制完整单号。',
                },
                h('input', {
                  type: 'checkbox',
                  className: 'pr-switch',
                  role: 'switch',
                  checked: privacyMode,
                  disabled: savingSettings,
                  onChange: (event) => saveSettings({ redactSensitive: event.target.checked }),
                  'aria-label': '隐私打码：遮盖快递单号和电话号码',
                }),
                h(Icon, { name: privacyMode ? 'eyeOff' : 'eye', size: 14 }),
                h('span', null, privacyMode ? '隐私打码 · 开' : '隐私打码'),
              ),
              h(
                'label',
                { className: 'pr-auto', title: '由 DSH 后台定时查询未签收的包裹；关掉后仍可手动刷新' },
                h('input', {
                  type: 'checkbox',
                  className: 'pr-switch',
                  role: 'switch',
                  checked: Boolean(settings.autoRefresh),
                  disabled: savingSettings,
                  onChange: (event) => saveSettings({ autoRefresh: event.target.checked }),
                  'aria-label': '自动查询未签收包裹',
                }),
                h('span', null, '自动巡航'),
              ),
              h(
                'select',
                {
                  className: 'pr-select pr-interval',
                  value: settings.intervalMinutes,
                  disabled: savingSettings || !settings.autoRefresh,
                  'aria-label': '自动刷新间隔',
                  onChange: (event) => saveSettings({ intervalMinutes: Number(event.target.value) }),
                },
                (meta.intervals || [5, 10, 15, 30, 60]).map((m) => h('option', { key: m, value: m }, `每 ${m} 分钟`)),
              ),
            ),
          ),
          h(
            'div',
            { className: 'pr-crumb' },
            h('strong', null, '全部包裹'),
            h('span', null, '·'),
            h('span', null, `${parcels.length} 个正在追踪`),
            state.lastSweepFinishedAt ? h('span', null, ` · 上次巡检 ${relativeTime(state.lastSweepFinishedAt)}`) : null,
          ),
          parcels.length === 0
            ? h(
                'div',
                { className: 'pr-empty' },
                h('div', { className: 'pr-empty-rings' }, h('span', null, h(Icon, { name: 'box', size: 24 }))),
                h('h3', null, '雷达还没扫到包裹'),
                h('p', null, '把下单后的快递单号粘贴到上面的输入框。淘宝、顺丰、中通、圆通、韵达、申通、极兔、京东等都可以先试自动识别；查不到时再手动选一下快递公司。'),
              )
            : shown.length === 0
              ? h('div', { className: 'pr-empty' }, h('h3', null, '这个分类下暂时没有包裹'), h('p', null, '切回「全部」看看其他包裹，或者把新的快递单号加进来。'))
              : h('div', { className: 'pr-list' }, shown.map(renderParcel)),
          h(
            'div',
            { className: 'pr-foot' },
            h('span', null, '数据来自菜鸟公开查询与快递100免费接口，为公共非官方通道，遇到限流会保留上次结果并稍后重试。'),
            h('span', null, '包裹资料只保存在这台电脑上；查询时仅向接口发送单号。'),
          ),
        ),
      )
    }

    function apply(ctx) {
      const style = document.createElement('style')
      style.dataset.dshParcelRadar = '1'
      style.textContent = CSS
      document.head.appendChild(style)
      const slots = ctx.slots
      if (!slots || typeof slots.register !== 'function') {
        console.error('[dsh-parcel-radar] slots service is unavailable')
        style.remove()
        return
      }
      let disposeOpen = null
      let disposeStops = null
      let started = false
      const open = () =>
        slots.inject('main', () =>
          slots.inject('sidebar.panellist', () => {
            if (!started) return () => {}
            const stops = []
            stops.push(
              slots.register(
                { name: 'main', key: PANEL_ID, inject: () => ({}) },
                ParcelPanel,
              ),
            )
            stops.push(
              slots.register(
                { name: 'sidebar.panellist', id: PANEL_ID, order: 42, label: () => '快递雷达' },
                ParcelRailIcon,
              ),
            )
            disposeStops = () => {
              for (const stop of stops) {
                try {
                  stop && stop()
                } catch {
                  // already disposed
                }
              }
            }
            return disposeStops
          }),
        )
      ctx.effect(() => {
        started = true
        try {
          const armed = open()
          disposeOpen = typeof armed === 'function' ? armed : null
        } catch (error) {
          console.error('[dsh-parcel-radar] could not claim page slots', error)
        }
        return () => {
          started = false
          try {
            if (disposeOpen) disposeOpen()
          } catch {
            // already disposed
          }
          try {
            if (disposeStops) disposeStops()
          } catch {
            // already disposed
          }
          style.remove()
        }
      }, 'dsh-parcel-radar: panel + sidebar icon')
    }

    // Cordis only exposes ctx.slots when the plugin declares it as an injected
    // service; without this array apply runs with `ctx.slots === undefined`.
    return { apply, inject: ['slots'] }
  },
})
