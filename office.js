/* Office page (index.html). Sections, in order:
   1 settings & state · 2 helpers · 3 collection days · 4 area & tallies · 5 teams & hours · 6 saving · 7 pop-ups
   8 emails · 9 Teams Status · 10 Map · 11 Needs attention · 12 Addresses · 13 Teams · 14 Settings · 15 Help
   16 actions (clicks) · 17 start-up */
"use strict";
const D = window.OFFICE_DATA;

/* ===== 1 settings & state ===== */
const HQ = { lat: 52.32057, lon: -2.0442 };   // Primrose HQ: centre of the collection area and the fallback drop-off
const HQ_DROP = { id: "hq", name: "Primrose HQ", address: "Primrose Hospice, St Godwalds Road, Bromsgrove", postcode: "B60 3BW", lat: HQ.lat, lon: HQ.lon, active: true };
const AUTH_KM = 35;   // the office can authorise an out-of-area address up to this far
const TABS = [["runs", "Teams Status"], ["map", "Map"], ["misses", "Needs attention"], ["addresses", "Addresses"], ["teams", "Teams"], ["settings", "Settings"], ["help", "Help"]];
const VEHICLES = ["4x4 & trailer", "Pickup truck", "Small van", "Transit van", "Large van / Luton", "Primrose provided vehicle", "Other"];
const MAIL_TOAST = "Email marked as sent";
const BASE_URL = location.href.split("#")[0].replace(/[^/]*$/, "");
const DRIVER_URL = BASE_URL + "driver.html", TEAM_URL = BASE_URL + "team.html", SIGNUP_URL = BASE_URL + "signup.html";

let stops = new Map(), runs = new Map(), teams = new Map(), settings = {}, signups = new Map();
let me = null, canWrite = true, got = { stops: false }, connected = false;   // connected: null = couldn't load
let view = { tab: "runs", run: null }, preview = null, busy = false;
let AREA = { core: 8, link: 3, max: 20 };
try { const s = JSON.parse(localStorage.getItem("treerun-v2") || "null"); if (s && s.tab) view = s; if (view.tab === "dispatch" || (view.tab === "settings" && view.ssub === "run")) view = { ...view, tab: "addresses", asub: "build", ssub: "set" }; } catch (e) { }
const isLive = () => settings && settings.mode === "live";
const LG = () => !!(settings && settings.largeOn === true);   // large-tree matching switched on
const planPct = () => { const v = parseInt(settings && settings.planPct, 10); return v >= 50 && v <= 120 ? v : 80; };
const MAX_TEAMS = () => Math.max(1, parseInt(settings.maxTeams, 10) || 15);
const officeNo = () => String(settings.officePhone || "").trim();
const SPREAD = () => { const n = (v, d) => v === "" || v == null || !Number.isFinite(+v) ? d : +v; return { min: n(settings.spreadMinMi, 0.5), max: n(settings.spreadMaxMi, 2) }; };
const GUARD = () => ({ on: settings.guardOn !== false, job: Number.isFinite(+settings.guardJobMins) && settings.guardJobMins !== "" && settings.guardJobMins != null ? +settings.guardJobMins : 1,
  run: Number.isFinite(+settings.guardRunMins) && settings.guardRunMins !== "" && settings.guardRunMins != null ? +settings.guardRunMins : 15 });

/* ===== 2 helpers ===== */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = a => String(a || "").replace(/, Worcestershire$/, "");
const sid = ref => "r" + String(ref).padStart(3, "0");
const km = (a, b) => Math.hypot((a.lat - b.lat) * 111.0, (a.lon - b.lon) * 111.32 * Math.cos(52.35 * Math.PI / 180));
const tm = iso => iso ? new Date(iso).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "";
const ago = iso => { const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`; };
const money = v => v == null || v === "" || isNaN(+v) ? "" : "£" + (+v).toFixed(2).replace(/\.00$/, "");
const paidTxt = s => money(s.paid) ? "Paid <b>" + money(s.paid) + "</b>" + (+s.giftAid ? " + " + money(s.giftAid) + " Gift Aid" : "") : "Amount paid not recorded";
const trees = n => `${n} ${n > 1 ? "trees" : "tree"}`;
const nowISO = () => new Date().toISOString();
const randHex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => x.toString(16).padStart(2, "0")).join("");
const newTeamToken = () => (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
function save() { try { localStorage.setItem("treerun-v2", JSON.stringify(view)); } catch (e) { } }
function toast(t) { const el = $("#toast"); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, 2600); }
const tidyStop = x => { x.ref = +x.ref; x.trees = Math.max(1, +x.trees || 1); if (x.status == null) x.status = ""; return x; };

/* ===== 3 collection days (settings.eventDays: up to 7 ISO dates in January) ===== */
let EVENT_DAYS = {}, DAY_LABEL = {}, EV_LIST = [], EV_START = "2027-01-08", EV_YEAR = "2027";
const LEGACY = { fri: 0, sat: 1, sun: 2 };   // old team times used fri/sat/sun from settings.eventStart
const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const evFmt = (iso, o) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
const isoD = k => /^\d{4}-\d{2}-\d{2}$/.test(k || "");
const normDay = k => isoD(k) ? k : (k in LEGACY ? addDays(EV_START, LEGACY[k]) : k);
const dayLbl = k => DAY_LABEL[normDay(k)] || (isoD(normDay(k)) ? evFmt(normDay(k), { weekday: "short", day: "numeric", month: "short" }) : k);
const lastDay = () => EV_LIST[EV_LIST.length - 1];
function evRange(long) { const L = EV_LIST, W = long ? "long" : "short", grp = []; let i = 0;
  while (i < L.length) { let j = i; while (j + 1 < L.length && addDays(L[j], 1) === L[j + 1]) j++; grp.push([L[i], L[j]]); i = j + 1; }
  const one = (d, m) => evFmt(d, { weekday: W, day: "numeric", ...(m ? { month: "long" } : {}) });
  const parts = grp.map(([a, b], n) => { const mEnd = n === grp.length - 1 || b.slice(5, 7) !== grp[n + 1][0].slice(5, 7);
    return a === b ? one(a, mEnd) : `${one(a, a.slice(5, 7) !== b.slice(5, 7))}${long ? " to " : " – "}${one(b, mEnd)}`; });
  return parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : (parts[0] || ""); }
function setEvent(days, start) { EV_START = isoD(start) ? start : "2027-01-08";
  let L = (Array.isArray(days) ? days : []).filter(isoD); if (!L.length) L = [0, 1, 2].map(n => addDays(EV_START, n));
  EV_LIST = [...new Set(L)].sort(); EV_YEAR = lastDay().slice(0, 4);
  EVENT_DAYS = Object.fromEntries(EV_LIST.map(d => [d, d]));
  DAY_LABEL = Object.fromEntries(EV_LIST.map(d => [d, evFmt(d, { weekday: "short", day: "numeric" })]));
  $("#evsub").textContent = `${evRange()} · Registered Charity No. 700272`; $("#evh1").textContent = `Primrose Hospice TreeCycle ${EV_YEAR}`; document.title = `Primrose Hospice TreeCycle ${EV_YEAR}`; }
setEvent();
const evDayList = () => EV_LIST.map(d => evFmt(d, { day: "numeric", month: "short" })).join(", ");

/* ===== 4 collection area & tallies ===== */
// Distances are to the nearest drop-off point (every one listed in Settings, switched on or off; Primrose HQ if there are none).
// Always collect within core km of one; out to max km only if another booking is within link km; never beyond max.
const areaCentres = () => { const dp = (settings.dropPoints || []).filter(p => p.id !== "hq" && p.lat != null && p.lon != null && p.lat !== "" && p.lon !== ""); return dp.length ? dp : [HQ_DROP]; };
function nearDrop(p) { let b = null, bd = Infinity; for (const c of areaCentres()) { const d = km(p, { lat: +c.lat, lon: +c.lon }); if (d < bd) { bd = d; b = c; } } return { d: bd, name: b ? b.name : "a drop-off" }; }
const dropKm = p => nearDrop(p).d;
let ISO = null;   // refs of addresses outside the rule (rebuilt when stops or settings change)
function areaOK(p, self) { const d = dropKm(p); if (d <= AREA.core) return true; if (d > AREA.max) return false;
  const dl = AREA.link / 111, dn = AREA.link / (111.32 * Math.cos(52.35 * Math.PI / 180));
  for (const t of stops.values()) { if (t.lat == null || t.ref === self || Math.abs(t.lat - p.lat) > dl || Math.abs(t.lon - p.lon) > dn) continue; if (km(t, p) <= AREA.link) return true; }
  return false; }
function isoSet() { if (ISO) return ISO; ISO = new Set(); for (const t of stops.values()) if (t.lat != null && !areaOK(t, t.ref)) ISO.add(t.ref); return ISO; }
const areaWhy = s => { const d = dropKm(s); return d > AREA.max ? `${Math.round(d)} km from a drop-off` : `${Math.round(d)} km from a drop-off · nothing within ${AREA.link} km`; };
const outArea = s => s.status === "" && (s.lat == null || (s.oaAuth ? dropKm(s) > AUTH_KM : isoSet().has(s.ref)));
const authFar = s => s.oaAuth && s.lat != null && isoSet().has(s.ref);
const tooBig = s => s.status === "" && s.skipReason === "Tree too big" && !!s.skippedRun && !outArea(s);
const refundDue = s => s.customerReply === "refund" && !s.refundDoneAt;
const addrNew = s => !!s.addrChangedAt && !s.addrAckAt;
const startReqs = () => [...teams.values()].filter(t => t.startRequest && t.startRequest.status === "pending");
const fastRuns = () => [...runs.values()].filter(r => r.tooFast && !r.tooFastReviewedAt).sort((a, b) => a.n - b.n);
const newSignups = () => [...signups.values()].filter(s => s.status === "new").sort((a, b) => String(a.submittedAt).localeCompare(String(b.submittedAt)));
// why a tree was closed: 2nd miss (no reason stored), the customer's choice, or the office (removed, too big, out of area)
const closedKind = s => !s.closedReason ? "closed2" : /^Refund|not needed|donation|refund requested/i.test(s.closedReason) ? "closedCust" : "closedOffice";
function treeTally() { const t = { collected: 0, outstanding: 0, onRoad: 0, missed: 0, closed: 0, closed2: 0, closedCust: 0, closedOffice: 0, total: 0 };
  for (const s of stops.values()) { t.total += s.trees;
    if (s.status === "Collected") t.collected += s.trees; else if (s.status === "Missed") t.missed += s.trees; else if (s.status === "Closed") { t.closed += s.trees; t[closedKind(s)] += s.trees; }
    else if (outArea(s)) { t.outArea = (t.outArea || 0) + s.trees; t.outAreaN = (t.outAreaN || 0) + 1; }
    else { t.outstanding += s.trees; if (s.status === "out") t.onRoad += s.trees; } }
  return t; }
function renderTally() {
  if (!got.stops) { $("#tally").innerHTML = ""; return; }
  const t = treeTally(), w = n => t.total ? n / t.total * 100 : 0;
  const out = [...runs.values()].filter(r => r.state === "out"), ids = new Set(out.map(r => r.id)), ob = [...stops.values()].reduce((a, s) => a + (s.status === "Collected" && ids.has(s.run) ? s.trees : 0), 0);
  $("#tally").innerHTML = `<div class="tally">
    <div class="tile c"><span>Collected</span><b>${t.collected}</b><small>of ${t.total} trees</small></div>
    <div class="tile r"><span>On the road</span><b>${out.length}</b><small>team${out.length === 1 ? "" : "s"} out · ${ob} on board · ${t.onRoad} to collect</small></div>
    <div class="tile o"><span>Outstanding</span><b>${t.outstanding - t.onRoad}</b><small>${t.outAreaN ? `<span class="oa">+${t.outAreaN} out of area</span>` : "waiting for a run"}</small></div>
    <div class="tile m"><span>Missed</span><b>${t.missed}</b><small>${t.closed ? [[t.closed2, "closed after 2nd try"], [t.closedCust, "not needed, refunded or donated"], [t.closedOffice, "closed by the office"]].filter(x => x[0]).map(x => x.join(" ")).join("<br>") : "waiting on customer"}</small></div></div>
    <div class="pbar" aria-hidden="true"><i style="width:${w(t.collected)}%;background:var(--ok)"></i><i style="width:${w(t.onRoad)}%;background:var(--yellow)"></i><i style="width:${w(t.missed + t.closed)}%;background:var(--bad)"></i></div>`; }
function missCount() { let n = 0; for (const s of stops.values()) if (s.status === "Missed" || outArea(s) || tooBig(s) || refundDue(s) || addrNew(s)) n++; return n + startReqs().length + fastRuns().length; }
function renderTabs() { const m = missCount(), ns = newSignups().length;
  $("#tabs").innerHTML = TABS.map(([k, l]) => `<button id="tab-${k}" data-tab="${k}" aria-pressed="${view.tab === k}">${l}${k === "misses" && m ? `<span class="n">${m}</span>` : ""}${k === "teams" && ns ? `<span class="n">${ns}</span>` : ""}</button>`).join(""); }

/* ===== 5 teams & agreed times ===== */
// Same rule as the server: a run can start from 15 minutes before an agreed slot until it ends, on a collection day.
function nowSlot(team, now = new Date()) {
  const date = now.toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const hm = now.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hour12: false });
  const early = f => { const [h, m] = String(f).split(":").map(Number), t = h * 60 + m - 15; return t < 0 ? "00:00" : String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0"); };
  return (team.slots || []).some(s => normDay(s.day) === date && EVENT_DAYS[date] && early(s.from) <= hm && hm < s.to); }
const who = t => { t = t || {}; return [t.contact, t.phone].filter(Boolean).join(" · "); };
const whoRun = r => who(teams.get(r && r.teamId));
function runOf(n) { for (const r of runs.values()) if (r.n === n) return r; return null; }
function teamBusy(id) { for (const r of runs.values()) if (r.state === "out" && r.teamId === id) return r; return null; }
const runStops = r => (r.refs || []).map(ref => stops.get(ref)).filter(Boolean);
function areaOf(list) { const c = {}; for (const s of list) c[s.area] = (c[s.area] || 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1]).map(e => e[0]).slice(0, 2).join(" / "); }
function slotText(t) { return [...(t.slots || [])].sort((a, b) => normDay(a.day).localeCompare(normDay(b.day))).map(s => `${dayLbl(s.day)} ${s.from}–${s.to}`).join(", ") || "No times agreed"; }
function slotRows(pre, t) { const by = {}; (t && t.slots || []).forEach(s => by[normDay(s.day)] = s);
  return `<div class="slots">${Object.keys(EVENT_DAYS).map(k => { const s = by[k]; return `<div class="slotrow"><label><input type="checkbox" id="${pre}-d-${k}" ${s ? "checked" : ""}> ${DAY_LABEL[k]}</label><input type="time" id="${pre}-f-${k}" aria-label="${DAY_LABEL[k]} from" value="${esc(s?.from || "09:00")}"><span class="hint">to</span><input type="time" id="${pre}-t-${k}" aria-label="${DAY_LABEL[k]} to" value="${esc(s?.to || "15:30")}"></div>`; }).join("")}</div>`; }
function readSlots(pre, root) { const q = id => root.querySelector("#" + id), out = [];
  for (const k of Object.keys(EVENT_DAYS)) { if (!q(`${pre}-d-${k}`)?.checked) continue; const from = q(`${pre}-f-${k}`).value || "09:00", to = q(`${pre}-t-${k}`).value || "15:30";
    if (to <= from) { toast(`${DAY_LABEL[k]}: the finish time must be after the start`); return null; } out.push({ day: k, from, to }); }
  return out; }
const readMembers = (pre, root) => [2, 3].map(n => ({ name: (root.querySelector(`#${pre}-m${n}n`)?.value || "").trim().slice(0, 80), phone: (root.querySelector(`#${pre}-m${n}p`)?.value || "").trim().slice(0, 30), email: (root.querySelector(`#${pre}-m${n}e`)?.value || "").trim().slice(0, 120) }))
  .filter(m => m.name).map(m => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m.email) ? m : { name: m.name, phone: m.phone });
function teamOptions(sel) {
  const all = [...teams.values()].sort((a, b) => a.name.localeCompare(b.name)), groups = { now: [], outside: [] };
  for (const t of all) (nowSlot(t) ? groups.now : groups.outside).push(t);
  const opt = (t, out) => { const b = teamBusy(t.id); return `<option value="${esc(t.id)}" ${sel === t.id ? "selected" : ""} ${b ? "disabled" : ""} ${out ? 'class="outside"' : ""}>${out && sel === t.id ? "OUTSIDE HOURS · " : ""}${esc(t.name)} · ${t.capacity} trees</option>`; };
  return `<option value="">Choose a team…</option>
   <optgroup label="Available now (${groups.now.length})">${groups.now.map(t => opt(t, false)).join("")}</optgroup>
   <optgroup class="outside" label="Outside agreed times (${groups.outside.length})">${groups.outside.map(t => opt(t, true)).join("")}</optgroup>`; }
const teamLink = t => t.teamToken ? `${TEAM_URL}#${t.teamToken}` : "";
const driverLink = r => r.token ? `${DRIVER_URL}#${r.token}` : "";
// a team that came from the sign-up page keeps the link they were given at sign-up
const signupToken = t => { const s = t && t.signupId && signups.get(t.signupId); return s && s.teamToken && ![...teams.values()].some(x => x.teamToken === s.teamToken) ? s.teamToken : newTeamToken(); };

/* ===== drop-off points ===== */
function dropList() { const dp = (settings.dropPoints || []).filter(p => p.id !== "hq"); if (!dp.length) return [HQ_DROP]; const m = mainDropId(); return [...dp.filter(p => p.id === m), ...dp.filter(p => p.id !== m)]; }
function mainDropId() { const dp = (settings.dropPoints || []).filter(p => p.id !== "hq"); return dp.some(p => p.id === settings.mainDrop) ? settings.mainDrop : (dp[0] || {}).id; }
const dpTag = r => r.dropPoint && dropList().length > 1 ? ` → ${esc(r.dropPoint.name)}` : "";
function dropStats() { const st = {}, today = new Date().toDateString();
  for (const r of runs.values()) { const back = r.returningAt || r.backAt; if (r.state !== "back" || !back) continue; const id = r.dropPoint?.id || "hq"; const tr = [...stops.values()].reduce((a, s) => a + (s.run === r.id && s.status === "Collected" ? s.trees : 0), 0);
    const o = st[id] || (st[id] = { today: 0, all: 0, runs: 0 }); o.all += tr; o.runs++; if (new Date(back).toDateString() === today) o.today += tr; }
  return st; }

/* ===== postcodes ===== */
let PC = null, pcLoading = null;
function loadPC() { if (PC) return Promise.resolve(PC); if (!pcLoading) pcLoading = fetch("postcodes.json").then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(j => PC = j).catch(e => { pcLoading = null; throw e; }); return pcLoading; }
function normPC(p) { const k = String(p || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); return k.length >= 5 ? k.slice(0, -3) + " " + k.slice(-3) : k; }
function geocode(p) { const k = normPC(p).replace(" ", ""); if (PC.pc[k]) return { lat: PC.pc[k][0], lon: PC.pc[k][1], how: "postcode" }; const sec = k.slice(0, -2); if (PC.sector[sec]) return { lat: PC.sector[sec][0], lon: PC.sector[sec][1], how: "sector" }; return null; }

/* ===== 6 saving ===== */
// Every save shows straight away (localApply) and the live feed confirms it a moment later.
async function put(path, data) { try { await D.put(path, data); localApply(path, data, true); return true; } catch (e) { return fail(e); } }
// patch(path, data[, expect]): expect = fields that must still hold, e.g. {status:"Missed"}; refused if the item moved on.
async function patch(path, data, expect) {
  try { const r = await D.patch(path, data, expect);
    if (r !== true) { toast(r === "changed" ? "That item has just changed. Have another look and try again." : "That item has gone. Reload the page."); render(); return false; }
    localApply(path, data, false); return true; }
  catch (e) { return fail(e); } }
// server function; then reload what it changed so the screen updates at once
const CHANGES = { office_stop_miss: ["stops"], office_run_complete: ["stops", "runs"], office_run_stage: ["stops", "runs", "teams"], office_run_send: ["stops", "runs"], office_clear_test_data: ["stops", "runs", "teams", "settings"] };
async function call(fn, args) { try { const r = await D.rpc(fn, args); if (CHANGES[fn]) D.refresh(...CHANGES[fn]); return r; } catch (e) { fail(e); return null; } }
let laT = null;
function localApply(path, data, whole) {
  try { const [c, id] = path.split("/");
    if (c === "settings" && id === "main") { settings = whole ? { ...data } : { ...settings, ...data }; applySettings(); }
    else { const m = c === "stops" ? stops : c === "runs" ? runs : c === "teams" ? teams : c === "signups" ? signups : null; if (!m) return;
      const k = c === "stops" ? parseInt(id.slice(1), 10) : id; const cur = m.get(k); if (!cur && !whole) return; const v = whole ? { ...data } : { ...cur, ...data }; m.set(k, c === "stops" ? tidyStop(v) : v); }
    if (c === "stops" || c === "settings") ISO = null; clearTimeout(laT); laT = setTimeout(render, 50); } catch (e) { } }
function fail(e) { const m = String(e && e.message || "");
  const rule = m.match(/(Only Jon[^".]*|Clear the test data first[^".]*|This can only be changed by the system|Collections have started[^".]*)/); if (rule) { toast(rule[1]); return false; }
  if (/row-level security|permission denied|42501/i.test(m)) { canWrite = false; $("#ro").hidden = false; render(); }
  else toast(/jwt|expired|session/i.test(m) ? "Your sign-in has expired. Reload the page and sign in again." : "Couldn't save. Check the connection and tap again.");
  return false; }
function applySettings() { setEvent(settings.eventDays, settings.eventStart); $("#demob").hidden = isLive();
  AREA = { core: +settings.areaCore || 8, link: +settings.areaLink || 3, max: +settings.areaMax || 20 }; ISO = null; }

/* ===== 7 pop-ups ===== */
function modal(html, cls) { const d = document.createElement("div"); d.className = "modal"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.innerHTML = `<div class="mbox ${cls || ""}">${html}</div>`; return d; }
// shows d, closes on Escape; returns close(v)
function show(d, res, onEsc) { const done = v => { d.remove(); document.removeEventListener("keydown", kd, true); res(v); };
  const kd = e => { if (e.key === "Escape") { e.stopPropagation(); done(onEsc); } }; document.addEventListener("keydown", kd, true); document.body.appendChild(d); return done; }
function confirmBox(title, text, okLabel) { return new Promise(res => {
  const d = modal(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row" style="justify-content:flex-end"><button class="btn ghost" data-m="0">Cancel</button><button class="btn blue" data-m="1">${esc(okLabel)}</button></div>`);
  const done = show(d, res, false);
  d.addEventListener("click", e => { e.stopPropagation(); const t = e.target.closest("[data-m]"); if (t) done(t.dataset.m === "1"); else if (e.target === d) done(false); });
  d.querySelector('[data-m="1"]').focus(); }); }
function noteBox(title, text, okLabel, ph) { return new Promise(res => {
  const d = modal(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="field"><label for="nb-note">Note (optional)</label><textarea id="nb-note" rows="3" maxlength="300" placeholder="${esc(ph || "")}" style="width:100%;font:inherit;padding:8px;border:1px solid var(--line);border-radius:10px"></textarea></div><div class="row" style="justify-content:flex-end"><button class="btn ghost" data-m="0">Cancel</button><button class="btn blue" data-m="1">${esc(okLabel)}</button></div>`);
  const done = show(d, res, null);
  d.addEventListener("click", e => { e.stopPropagation(); const t = e.target.closest("[data-m]"); if (t) done(t.dataset.m === "1" ? d.querySelector("#nb-note").value.replace(/\s+/g, " ").trim().slice(0, 300) : null); });
  d.querySelector("#nb-note").focus(); }); }
// type a word (LIVE / DEMO / CLEAR) to confirm
function typeBox(title, text, word, okLabel) { return new Promise(res => {
  const d = modal(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="field"><label for="tb-w">Type ${esc(word)}</label><input id="tb-w" type="text" autocomplete="off"></div><div class="row" style="justify-content:flex-end"><button class="btn ghost" data-m="0">Cancel</button><button class="btn blue" data-m="1">${esc(okLabel)}</button></div>`);
  const done = show(d, res, false);
  d.addEventListener("click", e => { e.stopPropagation(); const t = e.target.closest("[data-m]"); if (!t) return; if (t.dataset.m === "0") return done(false);
    if (d.querySelector("#tb-w").value.trim().toUpperCase() !== word) { d.querySelector("#tb-w").focus(); return; } done(true); });
  d.querySelector("#tb-w").focus(); }); }
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) { }
  try { const ta = document.createElement("textarea"); ta.value = t; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;top:0;left:0;width:2px;height:2px;opacity:0"; document.body.appendChild(ta); ta.focus(); ta.select(); ta.setSelectionRange(0, t.length); const ok = document.execCommand("copy"); ta.remove(); if (ok) return true; } catch (e) { }
  copyBox(t); return null; }
function copyBox(t) { const d = modal(`<h2>Copy this</h2><p class="hint">Your browser blocked automatic copying. The text is selected: press Ctrl+C (Cmd+C on a Mac), or long-press and choose Copy on a phone.</p><textarea class="msg" readonly style="min-height:90px">${esc(t)}</textarea><div class="row" style="justify-content:flex-end"><button class="btn" data-m="0">Done</button></div>`);
  d.addEventListener("click", e => { e.stopPropagation(); if (e.target === d || e.target.closest("[data-m]")) d.remove(); }); document.body.appendChild(d); const ta = d.querySelector("textarea"); ta.focus(); ta.select(); }

/* ===== 8 emails ===== */
function htmlText(h) { return String(h).replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (m, u, t) => t === u ? u : t + ": " + u).replace(/<li>/g, "- ").replace(/<\/(p|h3|ul|ol)>/g, "\n\n").replace(/<\/(li|tr)>/g, "\n").replace(/<br\s*\/?>/g, "\n").replace(/<\/td>/g, "  ").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, "\n\n").trim(); }
// Shows the email with ways to send it. Resolves true only when the user confirms they sent it.
function openMail({ to = [], bcc = [], subject = "", body = "", text = "" }) {
  const txt = text || htmlText(body), bc = [...new Set(bcc)], link = (txt.match(/https?:\/\/[^\s<>"]+/) || [])[0] || "";
  const mailto = `mailto:${to.map(encodeURIComponent).join(",")}?${[bc.length ? `bcc=${bc.map(encodeURIComponent).join(",")}` : "", `subject=${encodeURIComponent(subject)}`, `body=${encodeURIComponent(txt)}`].filter(Boolean).join("&")}`;
  const owa = `https://outlook.office.com/mail/deeplink/compose?${[to.length ? `to=${encodeURIComponent(to.join(";"))}` : "", bc.length ? `bcc=${encodeURIComponent(bc.join(";"))}` : "", `subject=${encodeURIComponent(subject)}`, `body=${encodeURIComponent(txt)}`].filter(Boolean).join("&")}`;
  const copy = async t => { try { await navigator.clipboard.writeText(t); return true; } catch (e) { const ta = document.createElement("textarea"); ta.value = t; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand("copy"); } catch (_) { } ta.remove(); return ok; } };
  return new Promise(res => {
    const d = modal(`<h2>Send this email</h2>
      <div class="hint"><b>${bc.length ? `Bcc (${bc.length}):` : "To:"}</b> ${esc((bc.length ? bc : to).join(", "))}</div>
      <div class="hint"><b>Subject:</b> ${esc(subject)}</div>
      <textarea class="msg" readonly style="min-height:160px" aria-label="Email text">${esc(txt)}</textarea>
      <div class="row" style="flex-wrap:wrap;gap:6px"><a class="btn" data-mo="owa" href="${esc(owa)}" target="_blank" rel="noopener">Open in Outlook (web)</a><a class="btn ghost" data-mo="app" href="${esc(mailto)}">Open in email app</a></div>
      <div class="row" style="flex-wrap:wrap;gap:6px"><button class="btn ghost" data-mo="ca">Copy ${bc.length ? "addresses" : "address"}</button><button class="btn ghost" data-mo="cs">Copy subject</button><button class="btn ghost" data-mo="ct">Copy email text</button>${link ? `<button class="btn ghost" data-mo="cl">Copy link</button>` : ""}</div>
      <div class="hint">Open it in Outlook or your email app, check it and press Send there. Nothing opening? Use the Copy buttons and paste into a new email. Then tap <b>I've sent it</b>.</div>
      <div class="row" style="justify-content:flex-end"><button class="btn ghost" data-mo="x">Cancel</button><button class="btn blue" data-mo="ok">I've sent it</button></div>`);
    d.firstElementChild.style.maxWidth = "560px";
    const done = show(d, res, false);
    d.addEventListener("click", async e => { e.stopPropagation(); const b = e.target.closest("[data-mo]"); if (!b) { if (e.target === d) done(false); return; }
      const k = b.dataset.mo; if (k === "owa" || k === "app") return;   // links open normally
      if (k === "x") return done(false); if (k === "ok") return done(true);
      const ok = await copy(k === "ca" ? (bc.length ? bc : to).join("; ") : k === "cs" ? subject : k === "cl" ? link : txt); toast(ok ? "Copied" : "Couldn't copy. Select the text and copy it yourself."); }); }); }
const footerSig = () => `<p>Thank you for supporting Primrose Hospice.</p><p>Primrose Hospice TreeCycle ${EV_YEAR}<br>Registered Charity No. 700272</p>`;
const photoLink = k => BASE_URL + "photo.html#" + k;
const hasPhoto = s => !!(s && s.photoAt && s.photoKind === "missed");
async function ensurePhotoKey(s, kind) { if (s.photoKey || (kind === "final" && !hasPhoto(s))) return true;
  const k = randHex(24); if (!await patch("stops/" + sid(s.ref), { photoKey: k })) return false; s.photoKey = k; return true; }
function emailBodies(s, kind) {
  const first = String(s.name || "").split(" ")[0] || "there";
  const url = s.photoKey ? esc(photoLink(s.photoKey)) : "", lnk = url ? `<br><a href="${url}">${url}</a>` : "", sunL = evFmt(lastDay(), { weekday: "long", day: "numeric", month: "long" }), by = `by 12pm on ${sunL}`;
  const pic = url && hasPhoto(s) ? `<p>Our volunteers took a photo when they called, which you can see on the page below.</p>` : "";
  const ref = `PHTC-${s.ref}`, at = `${esc(short(s.address))}, ${esc(s.postcode)}`;
  if (kind === "outarea") return { subject: `Your Christmas tree collection: outside our collection area [${ref}]`,
    body: `<p>Hello ${esc(first)},</p><p>Thank you for booking a Christmas tree collection with Primrose Hospice. Our volunteers collect in and around Bromsgrove and Redditch, and the address we have for you, ${at}, is outside that area, so we can't collect your tree.</p>${url ? `<p><b>Please tell us what you'd like to do</b> using this link ${by}: correct the address if it's wrong, keep your payment as a donation to Primrose Hospice, or ask for a refund.${lnk}</p><p>You can also reply to this email if you'd rather.</p>` : `<p>Please contact the office${officeNo() ? ` on <b>${esc(officeNo())}</b>` : ""} to arrange a refund.</p><p>If the address above is wrong, please reply to this email with the correct one and we'll check it again.</p>`}${footerSig()}` };
  if (kind === "missed") return { subject: `Your Christmas tree collection: we couldn't find your tree [${ref}]`,
    body: `<p>Hello ${esc(first)},</p><p>Thank you for booking a Christmas tree collection with Primrose Hospice. Our volunteers called at ${at} but couldn't find your tree.</p>${pic}${url ? `<p><b>Is your tree out now, or do you no longer need it collecting?</b> Please let us know using this link ${by}, and we'll do the rest:${lnk}</p><p>If your tree is out, we'll call again before the end of ${sunL}. Please leave it somewhere our volunteers can see it from the road, for example at the front of the house or by the drive.</p><p>You can also reply to this email if you'd rather.</p>` : `<p>If your tree is now out and ready, please reply to this email to let us know. We'll arrange one more visit before the end of ${sunL}.</p><p>Please leave the tree somewhere our volunteers can see it from the road, for example at the front of the house or by the drive.</p>`}${footerSig()}` };
  return { subject: `Your Christmas tree collection [${ref}]`,
    body: `<p>Hello ${esc(first)},</p><p>Our volunteers called again at ${at} but still couldn't find your tree, so we're not able to collect it this year. We're sorry we missed you.</p>${url && hasPhoto(s) ? `<p>Our volunteers took a photo when they called. You can see it here:${lnk}</p>` : ""}${footerSig()}` }; }
// Demo mode: every email (customers, teams, drivers) goes only to the signed-in office user, marked [DEMO]. null = can't send.
function demoMail({ to, subject, body, text }) {
  if (isLive()) return { to, subject, body, text };
  if (!me || !/@/.test(me)) { toast("Demo mode: sign in with your email so the test email can go to you"); return null; }
  const who = to.join(", ");
  return { to: [me], subject: `[DEMO - would go to ${who}] ${subject}`,
    body: body ? `<p style="background:#fff3c4;padding:8px"><b>Demo mode:</b> this would have gone to ${esc(who)}.</p>${body}` : body,
    text: text ? `[Demo mode: this would have gone to ${who}]\n\n${text}` : text }; }
// customer email: in Demo mode it goes to the signed-in office user, marked [DEMO]
async function sendCustomerEmail(s, kind) {
  if (!s.email) { toast(`No email address for ${s.name}`); return false; }
  if (!await ensurePhotoKey(s, kind)) { toast("Couldn't set up the customer link. Try again."); return false; }
  const m = demoMail({ to: [s.email], ...emailBodies(s, kind) }); if (!m) return false;
  return await openMail(m); }
function runEmail(r) {
  const t = teams.get(r.teamId) || {}, list = runStops(r), link = driverLink(r), off = officeNo();
  const lines = [`Hello ${t.contact || r.team},`, "", `Here is your run for the Primrose Hospice Christmas tree collection: Run ${r.n}, ${list.length} stops, ${r.trees} trees.`, "", "Open your run on your phone (keep this link handy):", link, "", `The app gives you each stop in order and, when you've finished, tells you where to unload.`, ...(off ? ["", `Any problems, call the office on ${off}.`] : []), "", "Thank you for helping Primrose Hospice."];
  return { subject: `Primrose Hospice tree collection - Run ${r.n} - your driver link`, text: lines.join("\n") }; }
async function emailRun(r) {
  const t = teams.get(r.teamId) || {};
  if (!t.email) { toast(`No email address for ${r.team}`); return false; }
  if (!driverLink(r)) { toast("This run has no driver link"); return false; }
  const em = runEmail(r), m = demoMail({ to: [t.email], subject: em.subject, text: em.text }); if (!m) return false;
  if (!await openMail(m)) return false;
  await patch("runs/" + r.id, { emailedAt: nowISO(), emailedTo: t.email }); toast(MAIL_TOAST); return true; }
function teamLinkEmail(t) { const link = teamLink(t), off = officeNo();
  const lines = [`Hello ${t.contact || t.name},`, "", `Thank you for helping with Primrose Hospice TreeCycle ${EV_YEAR}. Here is your team's link for the collection days (${evRange(true)}):`, "", link, "",
    "Open it on your phone and keep it handy: it works on every collection day. Tap Let's go get some trees! and you'll get one collection at a time until your vehicle is full. Mark each one Collected or Not collected and the next appears.",
    "When the vehicle's full, tap Van full and the app shows you where to unload.", "If two of you have phones, both can open the link and use it the same way: whatever one phone marks shows on the other.",
    ...(off ? ["", `Any problems, call the office on ${off}.`] : []), "", "Thank you for supporting Primrose Hospice.", "", `Primrose Hospice TreeCycle ${EV_YEAR}`];
  return { subject: `Primrose Hospice TreeCycle ${EV_YEAR} - ${t.name} - your team link`, text: lines.join("\n") }; }
async function emailTeamLink(t) {
  if (!t.email) { toast(`No email address for ${t.name}. Add one with Edit.`); return false; }
  if (!teamLink(t)) { const tok = signupToken(t); if (!await patch("teams/" + t.id, { teamToken: tok, teamTokenAt: nowISO() })) return false; t = { ...t, teamToken: tok }; }
  const em = teamLinkEmail(t), to = [t.email, ...(t.members || []).map(m => m.email).filter(Boolean)];
  const m = demoMail({ to, subject: em.subject, text: em.text }); if (!m) return false;
  if (!await openMail(m)) return false;
  await patch("teams/" + t.id, { linkEmailedAt: nowISO(), linkEmailedTo: t.email }); toast(MAIL_TOAST); return true; }

/* ===== 8b Backup run sheets (paper fallback) ===== */
const backupTodo = () => [...stops.values()].filter(s => !s.status && s.lat != null && s.lon != null && !outArea(s));
// pages of 10: each drop-off's addresses, nearest first, in tight clusters, each page in driving order from the drop-off
function backupPages() {
  const drops = dropList().filter(p => p.active !== false && p.lat != null && p.lon != null), dl = drops.length ? drops : [HQ_DROP];
  const pts = backupTodo().map(s => ({ s, lat: +s.lat, lon: +s.lon })), by = new Map(dl.map(d => [d.id, []]));
  for (const p of pts) { let best = dl[0], bd = Infinity; for (const d of dl) { const k = km(p, { lat: +d.lat, lon: +d.lon }); if (k < bd) { bd = k; best = d; } } by.get(best.id).push(p); }
  const pages = [];
  for (const d of dl) { const D0 = { lat: +d.lat, lon: +d.lon }; let rem = by.get(d.id);
    while (rem.length) {
      let seed = rem.reduce((a, b) => km(b, D0) < km(a, D0) ? b : a), pick = [seed], cen = { lat: seed.lat, lon: seed.lon }; rem = rem.filter(x => x !== seed);
      while (pick.length < 10 && rem.length) { const nx = rem.reduce((a, b) => km(b, cen) < km(a, cen) ? b : a); pick.push(nx); rem = rem.filter(x => x !== nx);
        cen = { lat: pick.reduce((a, x) => a + x.lat, 0) / pick.length, lon: pick.reduce((a, x) => a + x.lon, 0) / pick.length }; }
      const ord = []; let cur = D0; while (pick.length) { const nx = pick.reduce((a, b) => km(b, cur) < km(a, cur) ? b : a); ord.push(nx.s); pick = pick.filter(x => x !== nx); cur = nx; }
      pages.push({ drop: d, stops: ord }); } }
  return pages; }
function loadQR() { return window.qrcode ? Promise.resolve(true) : new Promise(res => { const sc = document.createElement("script"); sc.src = "https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js"; sc.onload = () => res(true); sc.onerror = () => res(false); document.head.appendChild(sc); }); }
function qrSvg(text) { try { const q = window.qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 2, margin: 0, scalable: true }); } catch (e) { return ""; } }
async function backupSheets(w) { const pages = backupPages(); if (!pages.length) { w.close(); toast("No addresses waiting"); return; } return printSheets(w, pages); }
// a manual run on paper: its stops in run order, unload at the team's drop-off
const runDrop = r => { const ok = d => d && d.lat != null && d.lon != null, t = teams.get(r.teamId) || {}, act = dropList().filter(d => d.active !== false);
  return (ok(r.homeDrop) && r.homeDrop) || act.find(d => d.id === t.homeDrop) || (ok(r.dropPoint) && r.dropPoint) || act[0] || HQ_DROP; };
async function runSheet(w, r) { const list = runStops(r).filter(s => s.status !== "Collected" && s.status !== "Closed");
  if (!list.length) { w.close(); toast("Nothing left to collect on this run"); return; }
  return printSheets(w, [{ drop: runDrop(r), stops: list }], { run: r }); }
async function printSheets(w, pages, o = {}) {
  const qrOK = await loadQR(), logo = await fetch(BASE_URL + "primrose.png").then(r => r.ok ? r.blob() : null).then(b => b && new Promise(res => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = () => res(""); f.readAsDataURL(b); })).catch(() => ""), off = officeNo(), made = new Date().toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const no = i => o.run ? `Run ${o.run.n}` : "B-" + String(i + 1).padStart(3, "0"), dAddr = d => [d.address, d.postcode].filter(Boolean).join(", ");
  const sheet = (pg, i) => { const tr = pg.stops.reduce((a, s) => a + (+s.trees || 1), 0);
    return `<section class="pg"><header><div>${logo ? `<img src="${logo}" alt="Primrose Hospice"> ` : ""}<b>Primrose Hospice TreeCycle ${EV_YEAR}</b> · ${o.run ? `Run sheet · <b>${no(i)}</b> · ${esc(o.run.team)}` : `Backup sheet <b>${no(i)}</b>`} · ${esc(areaOf(pg.stops))}</div><div>${pg.stops.length} collections · ${tr} trees · Unload at <b>${esc(pg.drop.name)}</b>, ${esc(dAddr(pg.drop))}</div></header>
    <table class="sh"><thead><tr><th>#</th><th>Ref</th><th>Name / address</th><th>Phone</th><th>Trees</th><th>Where the tree is</th><th>Map</th><th>Collected</th><th>Not collected (why)</th></tr></thead><tbody>
    ${pg.stops.map((s, k) => `<tr><td>${k + 1}</td><td>${esc(s.ref)}</td><td><b>${esc(s.name || "")}</b><br>${esc(s.address || "")}${s.postcode ? ", " + esc(s.postcode) : ""}</td><td>${esc(s.phone || "")}</td><td class="c"><b>${+s.trees || 1}</b></td><td>${esc(s.where || "")}</td><td class="qr">${qrOK ? qrSvg(`https://www.google.com/maps/search/?api=1&query=${(+s.lat).toFixed(6)},${(+s.lon).toFixed(6)}`) : ""}</td><td class="c"><span class="bx"></span> ____</td><td><span class="bx"></span></td></tr>`).join("")}
    </tbody></table><footer>${o.run ? "" : "Team: ______________________ "}Date: __________ · Collected: tick and write the number of trees. Not collected: tick and write why (no tree out / can't find / too big / other).${off ? ` · Office: <b>${esc(off)}</b>` : ""} · Hand this sheet back to the office.</footer></section>`; };
  const idx = `<section class="pg">${logo ? `<img src="${logo}" alt="Primrose Hospice" style="height:16mm">` : ""}<h1>Primrose Hospice TreeCycle ${EV_YEAR} · Backup run sheets</h1><p>Made ${esc(made)} · ${pages.length} sheets · ${pages.reduce((a, p) => a + p.stops.length, 0)} addresses still waiting. Only use these if the app isn't working. Give each team one sheet at a time and note which team has which sheet. When the app is back, the office marks each address from the returned sheets.</p>
    <table><thead><tr><th>Sheet</th><th>Area</th><th>Collections</th><th>Trees</th><th>Unload at</th><th>Team</th></tr></thead><tbody>${pages.map((p, i) => `<tr><td><b>${no(i)}</b></td><td>${esc(areaOf(p.stops))}</td><td>${p.stops.length}</td><td>${p.stops.reduce((a, s) => a + (+s.trees || 1), 0)}</td><td>${esc(p.drop.name)}</td><td></td></tr>`).join("")}</tbody></table></section>`;
  w.document.open(); w.document.write(`<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>${o.run ? `TreeCycle run ${o.run.n} - ${esc(o.run.team)}` : `TreeCycle backup run sheets ${esc(made)}`}</title><style>
    @page { size: A4 landscape; margin: 9mm; } * { box-sizing: border-box; } body { font: 9.5pt/1.25 Arial, Helvetica, sans-serif; color: #111; margin: 0; }
    .pg { page-break-after: always; break-after: page; } .pg:last-child { page-break-after: auto; } h1 { font-size: 15pt; color: #00905e; margin: 0 0 6px; }
    header { border-bottom: 3px solid #f5c400; padding-bottom: 4px; margin-bottom: 4px; display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    header b { color: #00573a; } header img { height: 7mm; vertical-align: middle; margin-right: 4px; } table { width: 100%; border-collapse: collapse; } th, td { border: 1px solid #999; padding: 3px 4px; vertical-align: top; text-align: left; }
    th { background: #e8f4ee; font-size: 8.5pt; } td.c { text-align: center; } td.qr { width: 15mm; } td.qr svg { width: 13mm; height: 13mm; display: block; }
    .bx { display: inline-block; width: 4mm; height: 4mm; border: 1.5px solid #111; vertical-align: middle; } footer { margin-top: 4px; font-size: 8.5pt; }
    table.sh tbody tr { height: 15.5mm; page-break-inside: avoid; }</style></head><body>${o.run ? "" : idx}${pages.map(sheet).join("")}</body></html>`);
  w.document.close(); const go = () => { try { w.focus(); w.print(); } catch (e) { } }; const im = [...w.document.images]; Promise.all(im.map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))).then(() => setTimeout(go, 300)); }

/* ===== 9 Teams Status (runs) and office runs ===== */
function render() {
  renderTally(); renderTabs();
  const main = $("#main");
  if (!got.stops) { main.innerHTML = `<div class="empty">${connected === null ? "Collections appear here once the page connects. If this message stays, check the internet connection and reload the page." : "Loading collections…"}</div>`; return; }
  if (!stops.size && !["teams", "settings", "help"].includes(view.tab)) { main.innerHTML = `<div class="empty">No addresses loaded yet. Jon's collection list will appear here once it's loaded.</div>`; return; }
  ({ runs: renderRuns, map: renderMap, misses: renderMisses, addresses: renderAddresses, teams: renderTeams, settings: renderSettings, help: renderHelp }[view.tab] || renderRuns)(main); }
function phaseChip(r) {
  const tags = (r.mode === "live" ? ' <span class="chip">Team link</span>' : ' <span class="chip">Manual run</span>') + (r.vanFull ? ' <span class="chip">Van full</span>' : "") + (r.auto ? ' <span class="chip">Driver asked</span>' : "") + ((r.extras || []).length ? ` <span class="chip">+${r.extras.reduce((a, x) => a + (x.refs || []).length, 0)} extra</span>` : "");
  if (r.state === "out") return tags;
  const nx = r.nextRun && runs.get(r.nextRun);
  return (r.doneAt ? '<span class="chip done">Done for the day</span>' : nx ? `<span class="chip done">Took run ${nx.n}</span>` : r.unloadedAt ? '<span class="chip warn">Unloaded · driver choosing</span>' : r.arrivedAt ? `<span class="chip warn">Unloading${dpTag(r)}</span>` : r.returningAt ? `<span class="chip out">Returning to unload${dpTag(r)}</span>` : "") + tags; }
// live | ret (returning) | unl (unloading) | done | off (logged off)
function runPhase(r) {
  if (r.state === "out") return "live";
  if (r.doneAt && ![...runs.values()].some(o => o !== r && o.teamId === r.teamId && (o.n || 0) > (r.n || 0))) return "off";
  if (r.doneAt || r.nextRun || r.unloadedAt) return "done";
  if (r.arrivedAt) return "unl";
  if (r.returningAt) return "ret";
  return "done"; }
// trees on a run: team-link runs count as they go; office runs show collected (of planned while out)
function treesTxt(r, list) { if (r.mode === "live") return `${r.trees} trees`;
  const got = list.filter(s => s.status === "Collected" && s.run === r.id).reduce((a, s) => a + (+s.trees || 1), 0);
  return r.state === "out" ? `${got} of ${r.trees} trees collected` : `${got} trees collected`; }
function runRow(r) {
  const list = runStops(r), done = list.filter(s => s.status === "Collected" || s.status === "Missed" || s.status === "Closed").length;
  const st = `<span style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">${r.state === "out" ? `<span class="chip out">Out · ${done}/${list.length}</span>` : `<span class="chip done">Complete</span>`}${phaseChip(r)}</span>`;
  return `<button class="runrow" data-run="${esc(r.id)}"><span class="no"><small>Run No</small>${r.n}</span><span class="meta"><b>${esc(r.team)}</b><br><span class="det">${esc(whoRun(r))}</span><br><span class="det">${esc(areaOf(list))} · ${list.length} stops · ${treesTxt(r, list)} · sent ${tm(r.sentAt)}</span></span>${st}</button>`; }
function renderRuns(main) {
  if (view.run && runs.has(view.run)) return renderRun(main, runs.get(view.run));
  const sub = ["live", "ret", "unl"].includes(view.sub) ? view.sub : view.sub ? "idle" : "live";
  const all = [...runs.values()], by = k => all.filter(r => runPhase(r) === k).sort((a, b) => a.n - b.n);
  const g = { live: by("live"), ret: by("ret"), unl: by("unl") };
  const doneRuns = all.filter(r => ["done", "off"].includes(runPhase(r))).sort((a, b) => b.n - a.n);
  // every team shows somewhere: teams with nothing on the road, returning or unloading are listed under "Not on a run", logged off or not
  const T = ms => ms ? +new Date(ms) : 0, idle = [];
  const when = iso => new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  for (const t of [...teams.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)))) {
    const mine = all.filter(r => r.teamId === t.id).sort((a, b) => (b.n || 0) - (a.n || 0)), last = mine[0];
    if (mine.some(r => ["live", "ret", "unl"].includes(runPhase(r)))) continue;
    const lastAt = last ? Math.max(T(last.sentAt), T(last.unloadedAt)) : 0;
    const offIso = [t.loggedOffAt, last && runPhase(last) === "off" ? last.doneAt : null].filter(x => x && T(x) >= lastAt).sort((a, b) => T(b) - T(a))[0];
    idle.push({ t, last, offIso }); }
  idle.sort((a, b) => (a.offIso ? 1 : 0) - (b.offIso ? 1 : 0));   // still available first, logged off after
  const teamRow = ({ t, last, offIso }) => {
    const st = offIso ? `<span class="chip">Logged off ${esc(when(offIso))}</span>` : last ? '<span class="chip warn">Not on a run</span>' : '<span class="chip warn">Not started</span>';
    const note = last ? `Last run ${last.n} · ${esc(areaOf(runStops(last)))}` : "No runs yet";
    const inner = `<span class="no"><small>Team</small>${teamNo(t)}</span><span class="meta"><b>${esc(t.name)}</b><br><span class="det">${esc([t.contact, t.phone].filter(Boolean).join(" · "))}</span><br><span class="det">${note}</span></span><span style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">${st}${t.paused ? '<span class="chip bad">Paused</span>' : ""}</span>`;
    return last ? `<button class="runrow" data-run="${esc(last.id)}">${inner}</button>` : `<div class="runrow" style="cursor:default">${inner}</div>`; };
  const empty = { live: "No teams on the road.", ret: "No teams heading back to unload.", unl: "No teams unloading." };
  const body = sub === "idle"
    ? `${idle.length ? `<div class="hint" style="margin-bottom:6px">Teams with nothing on the road, including teams that have logged off. Send one a run from <b>Addresses › Build a manual run</b>, or they start one from their team link.</div><div class="list">${idle.map(teamRow).join("")}</div>` : `<div class="empty">Every team is on a run, returning or unloading.</div>`}
       <h3 style="margin-top:14px">Completed runs (${doneRuns.length})</h3>${doneRuns.length ? `<div class="list">${doneRuns.map(runRow).join("")}</div>` : `<div class="empty">No completed runs yet.</div>`}`
    : g[sub].length ? `<div class="list">${g[sub].map(runRow).join("")}</div>` : `<div class="empty">${empty[sub]}</div>`;
  main.innerHTML = `<div class="subtabs" role="tablist"><button data-sub="live" aria-pressed="${sub === "live"}">On road (${g.live.length})</button><button data-sub="ret" aria-pressed="${sub === "ret"}">Returning to unload (${g.ret.length})</button><button data-sub="unl" aria-pressed="${sub === "unl"}">Unloading (${g.unl.length})</button><button data-sub="idle" aria-pressed="${sub === "idle"}">Not on a run / logged off (${idle.length})</button></div>
  ${leagueCard()}
  ${body}`; }
function leagueCard() {
  const rows = planActuals().teamRows.filter(t => t.trees > 0).slice(0, 5);
  if (!rows.length) return `<details class="card" style="margin:8px 0"><summary style="font-weight:700;cursor:pointer">Team league · top 5</summary><div class="hint" style="margin-top:6px">Fills in once teams start collecting on the collection days (${esc(evRange())}). Office only: teams don't see it.</div></details>`;
  return `<details class="card" style="margin:8px 0" ${window.leagueShut ? "" : "open"} ontoggle="window.leagueShut=!this.open"><summary style="font-weight:700;cursor:pointer">Team league · top 5 by trees per hour</summary><div class="tw" style="margin-top:6px"><table><thead><tr><th>#</th><th>Team</th><th>Trees</th><th>Trees / hour</th><th>Loads</th></tr></thead><tbody>${rows.map((t, i) => `<tr><td>${i + 1}</td><td>${esc(t.name)}</td><td>${t.trees}</td><td><b>${t.rate == null ? "–" : t.rate.toFixed(1)}</b></td><td>${t.loads}</td></tr>`).join("")}</tbody></table></div><div class="hint" style="margin-top:4px">Office only: teams don't see it. Every team's full figures are in Settings › Planning figures.</div></details>`; }
function renderRun(main, r) {
  const list = runStops(r), open = list.filter(s => s.status === "out").length, dis = canWrite ? "" : "disabled", missedHere = list.filter(s => s.status === "Missed" && s.run === r.id).length;
  main.innerHTML = `<div class="row" style="justify-content:space-between"><button class="btn ghost" data-backlist>‹ Teams Status</button><span>${r.state === "out" ? '<span class="chip out">On the road</span>' : `<span class="chip done">Complete ${tm(r.backAt)}</span>`} ${phaseChip(r)}</span></div>
  <h2 style="margin-top:10px">Run ${r.n} · ${esc(r.team)}</h2>
  <div style="font-weight:700">${esc(whoRun(r))}</div>
  <div class="sub">${esc(areaOf(list))} · ${list.length} stops · ${treesTxt(r, list)} · sent ${tm(r.sentAt)}</div>
  <div class="row" style="margin-block:10px">${driverLink(r) ? `<button class="btn" data-copydl="${esc(r.id)}">Copy driver link</button><button class="btn ghost" data-emailrun="${esc(r.id)}">${r.emailedAt ? "Email link again" : "Email link to driver"}</button>` : ""}${r.state === "out" && r.mode !== "live" ? `<button class="btn ghost" data-runsheet="${esc(r.id)}">Print run sheet</button>` : ""}
   ${r.state === "out" && r.mode !== "live" ? `<button class="btn blue" data-return="${esc(r.id)}" ${dis}>Complete run: mark ${open} collected${missedHere ? `, ${missedHere} stay missed` : ""}</button>` : ""}</div>
  ${driverLink(r) ? `<div class="hint" style="margin-bottom:6px">Driver link: <a href="${esc(driverLink(r))}" target="_blank" rel="noopener">open the driver's view</a>. Tap <b>Copy driver link</b> and paste it into a text to the team. It's also in the email.</div>` : ""}
  <div class="hint" style="margin-bottom:8px">${r.emailedAt ? `Emailed to ${esc(r.emailedTo)} ${tm(r.emailedAt)}.` : "Not emailed yet."}</div>
  ${r.auto ? `<div class="hint" style="margin-bottom:6px">The driver asked for this run from their phone after unloading${r.prevRun && runs.get(r.prevRun) ? ` run ${runs.get(r.prevRun).n}` : ""}. It's already on their screen.</div>` : ""}
  ${(r.extras || []).map(x => `<div class="hint" style="margin-bottom:6px">Driver added ${(x.refs || []).length} extra stop${(x.refs || []).length === 1 ? "" : "s"} (${x.trees} tree${x.trees === 1 ? "" : "s"}) ${tm(x.at)}.</div>`).join("")}
  ${r.state !== "out" && (r.returningAt || r.unloadedAt || r.doneAt) ? `<div class="hint" style="margin-bottom:6px">${[r.target && `Planned load ${r.target} trees`, r.notFull && `came back not full (${esc(r.notFull)})`, r.vanFull === true && r.mode === "live" && `van full`, r.returningAt && `Returning to unload${r.dropPoint ? " at " + esc(r.dropPoint.name) : ""} ${tm(r.returningAt)}`, r.arrivedAt && `arrived to unload ${tm(r.arrivedAt)}`, r.unloadedAt && `unloaded ${tm(r.unloadedAt)}`, r.doneAt && `done for the day ${tm(r.doneAt)}`, r.abandonedAt && `abandoned ${tm(r.abandonedAt)}${r.abandonNote ? " (" + esc(r.abandonNote) + ")" : ""}`, r.officeMovedAt && `moved on by the office ${tm(r.officeMovedAt)}`].filter(Boolean).join(" · ")}.</div>` : ""}
  ${moveOnCard(r)}
  ${open && r.state === "out" ? `<div class="hint" style="margin-bottom:8px">Tap <b>Missed</b> on any stop the team couldn't collect. When they're back, tap <b>Complete run</b>: every stop not marked Missed is counted as collected.</div>` : ""}
  <div class="list">${list.map((s, i) => stopCard(s, i + 1, r)).join("")}</div>`; }
// "Move this run on": for when the team stopped using the app or missed a step
function moveOnCard(r) { const ph = runPhase(r), w = canWrite ? "" : "disabled", B = (k, l, g) => `<button class="btn ${g ? "ghost" : ""}" data-stage="${k}" data-rid="${esc(r.id)}" ${w}>${l}</button>`;
  const now = ph === "live" ? "On the road" : ph === "ret" ? "Returning to unload" : ph === "unl" ? (r.unloadedAt ? "Unloaded, driver choosing" : "Unloading") : ph === "off" ? "Logged off" : "Completed";
  const btns = ph === "live" ? B("abandon", "Abandoned: put unmarked stops back", 1) : ph === "ret" ? B("arrived", "Move to Unloading") + B("unloaded", "Move to Completed Runs (unloaded)", 1) : ph === "unl" && !r.unloadedAt ? B("unloaded", "Move to Completed Runs (unloaded)") + B("off", "Move to Logged off", 1) : ph !== "off" && !r.nextRun ? B("off", "Move to Logged off", 1) : "";
  return btns ? `<div class="card" style="margin-bottom:8px"><h3 style="margin:0 0 4px">Move this run on</h3><div class="hint" style="margin-bottom:6px">Now: <b>${now}</b>. Use these if the team stopped using the app or missed a step.</div><div class="steps">${btns}</div></div>` : ""; }
function stopCard(s, i, r) {
  const dis = canWrite && s.run === r.id && (s.status === "out" || s.status === "Collected" || s.status === "Missed") ? "" : "disabled";
  const one = encodeURIComponent(short(s.address) + ", " + s.postcode);
  return `<div class="stop" data-s="${esc(s.status)}">
   <div class="st-top"><div class="st-n">${i}</div>
    <div class="st-body"><div class="st-name">${esc(s.name)} ${s.rebooked ? '<span class="chip warn">2nd visit</span>' : ""}${s.large && LG() ? ' <span class="chip out">Large tree</span>' : ""}${s.bookedTrees && s.bookedTrees != s.trees ? ` <span class="chip done">${s.trees} trees · booked ${s.bookedTrees}</span>` : ""}</div>
     <div class="st-addr"><a href="https://www.google.com/maps/search/?api=1&query=${one}" target="_blank" rel="noopener">${esc(short(s.address))}, ${esc(s.postcode)}</a></div>
     <div class="st-info"><span>Tree: <b>${esc(s.where)}</b></span><span>Phone: <b>${s.phone ? esc(s.phone) : "none given"}</b></span></div></div>
    <div class="trees">${s.trees}<small>${s.trees > 1 ? "trees" : "tree"}</small></div></div>
   ${s.run === r.id ? `<div class="acts">${s.status === "Collected" ? `<button data-ref="${s.ref}" data-rid="${esc(r.id)}" data-from="Collected" data-v="Missed" class="ghostok" ${dis}>Collected · tap if it was missed</button>` : `<button data-ref="${s.ref}" data-rid="${esc(r.id)}" data-from="${esc(s.status)}" class="${s.status === "Missed" ? "on" : ""}" data-v="Missed" aria-pressed="${s.status === "Missed"}" ${dis}>${s.status === "Missed" ? "Missed · tap to undo" : "Missed"}</button>`}</div>` : `<div class="hint">Moved on: ${esc(statusText(s))}</div>`}
  </div>`; }
function statusText(s) {
  if (s.status === "Collected") return "Collected";
  if (s.status === "Closed") return (s.closedReason ? "Closed: " + s.closedReason : "Closed after second miss") + (s.closedNote ? " (" + s.closedNote + ")" : "");
  if (s.status === "Missed") return s.replyAt ? "Customer replied, ready to rebook" : s.missedEmailAt ? "Missed, customer emailed" : "Missed, email not sent yet";
  if (s.status === "out") return "On a later run";
  return s.rebooked ? "Rebooked, waiting for a run" : "Waiting for a run"; }
// Addresses › Build a manual run: the server suggests a load (same planner the phones use), the office sends it
function renderDispatch(main) {
  const sel = $("#team-sel")?.value || preview?.teamId || "", team = teams.get(sel), cap = preview?.capacity ?? team?.capacity ?? "";
  const out = [...runs.values()].filter(r => r.state === "out").sort((a, b) => a.n - b.n);
  const reserved = s => !!(s.planRun && runs.get(s.planRun) && runs.get(s.planRun).state === "out");
  const picked = new Set(preview ? preview.refs : []);
  const queue = [...stops.values()].filter(s => s.status === "" && !outArea(s) && !reserved(s) && !picked.has(s.ref));
  const qTrees = queue.reduce((a, s) => a + s.trees, 0), rb = queue.filter(s => s.rebooked).length;
  let pv = "";
  if (preview) { const list = preview.refs.map(r => stops.get(r)).filter(Boolean), tr = list.reduce((a, s) => a + s.trees, 0), nextN = Math.max(0, ...[...runs.values()].map(r => r.n || 0)) + 1;
    const capNow = Math.max(1, Math.min(60, parseInt($("#cap")?.value, 10) || preview.capacity)), over = tr > capNow;
    // addresses to add: search matches, else the nearest to the run so far
    const q = String(view.pvq || "").trim().toLowerCase(), cen = list.length ? { lat: list.reduce((a, s) => a + +s.lat, 0) / list.length, lon: list.reduce((a, s) => a + +s.lon, 0) / list.length } : null;
    const cands = q ? queue.filter(s => [s.name, s.address, s.postcode, s.area, String(s.ref)].some(v => String(v || "").toLowerCase().includes(q))).slice(0, 12)
      : cen ? queue.filter(s => s.lat != null).map(s => ({ s, d: km(s, cen) })).sort((a, b) => a.d - b.d).slice(0, 8).map(x => x.s) : [];
    const addRow = s => `<li style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0;border-bottom:1px solid var(--line)"><span>${esc(s.name)}, ${esc(short(s.address))}${s.postcode ? ", " + esc(s.postcode) : ""} · ${trees(s.trees)}${cen ? ` · ${km(s, cen).toFixed(1)} km` : ""}${s.rebooked ? ' <span class="chip warn">2nd visit</span>' : ""}${s.large && LG() ? ' <span class="chip out">Large tree</span>' : ""}</span><button class="btn ghost tsm" style="width:auto;flex:none" data-pvadd="${s.ref}">Add</button></li>`;
    pv = `<div class="card"><div class="row" style="justify-content:space-between"><h2>Run ${nextN}${list.length ? " · " + esc(areaOf(list)) : ""}</h2><span class="chip ${over ? "bad" : ""}">${list.length} stops · ${tr}/${capNow} trees</span></div>
      ${list.length ? `<ol class="list" style="padding-left:18px;margin:0">${list.map(s => `<li><span style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:2px 0"><span>${esc(s.name)}, ${esc(short(s.address))} · ${trees(s.trees)}${s.rebooked ? ' <span class="chip warn">2nd visit</span>' : ""}${s.large && LG() ? ' <span class="chip out">Large tree</span>' : ""}</span><button class="btn ghost tsm" style="width:auto;flex:none" data-pvdel="${s.ref}" title="Take this address off the run">Remove</button></span></li>`).join("")}</ol>`
        : `<div class="empty">No addresses on this run yet. Search below and tap Add, or tap Fill the run automatically.</div>`}
      ${over ? `<div class="hint" style="color:var(--bad)">More trees than this run's ${capNow}: remove some, or raise Trees this run.</div>` : ""}
      <div class="row" style="flex-wrap:wrap;gap:6px"><button class="btn bad" data-send ${canWrite && list.length && list.length <= 30 ? "" : "disabled"}>Send run &amp; copy driver link</button><button class="btn ghost" data-sendprint ${canWrite && list.length && list.length <= 30 ? "" : "disabled"}>Send run &amp; print run sheet</button>${tr < capNow ? `<button class="btn" data-pvfill>${list.length ? "Fill the rest automatically" : "Fill the run automatically"}</button>` : ""}${list.length > 1 ? `<button class="btn ghost" data-pvorder>Put in driving order</button>` : ""}<button class="btn ghost" data-cancelpv>Cancel</button></div>
      <div class="hint">Sending marks these stops as on the road, emails the driver link to the team and copies the link so you can paste it into a text. The driver can add more stops near them at the end of the run. For a team with no smartphone, <b>Send run &amp; print run sheet</b> gives them the run on paper; when it comes back, open the run in Teams Status, mark any missed stops, then <b>Complete run</b>.</div>
      <h3 style="margin-top:12px">Add addresses</h3>
      <div class="field"><label for="pv-q">Search by name, street, postcode or ref</label><input id="pv-q" type="text" autocomplete="off" value="${esc(view.pvq || "")}" placeholder="e.g. Birmingham Road, B60 2, 245"></div>
      ${cands.length ? `<div class="hint">${q ? `Matches (${cands.length}${cands.length === 12 ? "+" : ""})` : "Nearest to this run"}</div><ul class="list" style="list-style:none;padding:0;margin:4px 0 0">${cands.map(addRow).join("")}</ul>` : `<div class="hint">${q ? "No waiting addresses match." : "Search for an address to start the run."}</div>`}</div>`; }
  const bigWait = !LG() ? 0 : [...stops.values()].filter(s => s.status === "" && s.large && !outArea(s)).reduce((a, s) => a + s.trees, 0);
  main.innerHTML = `<div class="card">
    <h2>Send the next run</h2>${bigWait ? `<div class="hint" style="margin-bottom:8px"><span class="chip out">Large trees</span> ${bigWait} waiting. Only teams that can take large trees will be given them.</div>` : ""}
    <div class="row">
      <div class="field" style="flex:2 1 220px"><label for="team-sel">Volunteer team</label><select id="team-sel" class="${team && !nowSlot(team) ? "outside" : ""}">${teamOptions(sel)}</select></div>
      <div class="field" style="flex:0 1 110px"><label for="cap">Trees this run</label><input id="cap" type="number" min="1" max="60" value="${esc(cap)}"></div>
    </div>
    ${team ? `<div class="hint">${esc(team.contact || "")}${team.phone ? " · " + esc(team.phone) : ""}${team.vehicle ? " · " + esc(team.vehicle) : ""}${team.large && LG() ? " · Takes large trees" : ""}<br>Agreed times: ${esc(slotText(team))}${!nowSlot(team) ? ' · <b style="color:var(--bad)">Outside agreed times</b>' : ""}${team.notes ? `<br>Note: ${esc(team.notes)}` : ""}</div>` : `<div class="hint">${teams.size ? "Teams available now are listed first. Teams outside their agreed times are listed below them." : "No teams yet. Add them on the Teams tab, or ask Claude to load the volunteer list."}</div>`}
    ${officeNo() ? "" : `<div class="hint" style="color:var(--bad)">No office mobile set. Add it on the Settings tab so drivers know who to call.</div>`}
    <div class="row"><button class="btn" data-build ${canWrite && team ? "" : "disabled"}>Build run automatically</button><button class="btn ghost" data-pvpick ${canWrite && team ? "" : "disabled"}>Choose addresses myself</button>${team ? "" : '<span class="hint">Choose a team first.</span>'}<span class="hint">${queue.length} addresses waiting (${qTrees} trees)${rb ? `, ${rb} rebooked` : ""}</span></div>
  </div>
  ${pv}
  <h3>On the road (${out.length})</h3>
  ${out.length ? `<div class="list">${out.map(runRow).join("")}</div>` : `<div class="empty">No runs out.</div>`}`; }

/* ===== 10 Map ===== */
let MAP = null, mapEl = null, mapLayers = null, mapPos = [], mapPosAt = 0, leafletLoading = null;
const MAP_LABEL_ZOOM = 15;   // below this, teams are numbered circles and drop-offs small flags (names on hover)
const teamNo = t => 1 + [...teams.values()].sort((a, b) => String(a.id).localeCompare(String(b.id))).findIndex(x => x.id === t.id);
function loadLeaflet() { if (window.L) return Promise.resolve(); if (leafletLoading) return leafletLoading;
  leafletLoading = new Promise((res, rej) => { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css"; document.head.appendChild(l);
    const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"; s.onload = () => res(); s.onerror = () => { leafletLoading = null; rej(new Error("map")); }; document.head.appendChild(s); });
  return leafletLoading; }
async function fetchPositions(force) { if (!force && Date.now() - mapPosAt < 25000) return; mapPosAt = Date.now();
  const { data, error } = await D.sb.from("team_pos").select("team_id,lat,lon,acc,at,run_id"); if (!error) { mapPos = data || []; if (view.tab === "map") drawMap(); } }
setInterval(() => { if (view.tab === "map") fetchPositions(true); }, 30000);
// Where a team is: the newest of their phone's position, the last address they marked and the drop-off they last arrived at.
// With location off on the phone, that means the last address. Before a first job it's the drop-off the run starts from.
function teamWhere(t, r) { let w = null; const see = (o, at, how) => { if (o && o.lat != null && o.lon != null && at && (!w || new Date(at) > new Date(w.at))) w = { lat: +o.lat, lon: +o.lon, at, how }; };
  const p = mapPos.find(x => x.team_id === t.id); see(p, p && p.at, "phone");
  const mine = new Set(); for (const x of runs.values()) if (x.teamId === t.id) { mine.add(x.id); see(x.dropPoint, x.arrivedAt, "drop"); }
  for (const s of stops.values()) {
    if (mine.has(s.run) && (s.status === "Collected" || s.status === "Missed")) see(s, s.collectedAt || s.missedAt, "job");
    else if (mine.has(s.skippedRun) && s.skipReason !== "Van full") see(s, s.skippedAt, "job"); }   // van full puts back stops they never went to
  if (!w && r && r.state === "out") see(runDrop(r), r.sentAt, "start");
  return w; }
const WHERE_HOW = { phone: "by phone", job: "at last address", drop: "at the drop-off", start: "starting from the drop-off" };
function drawMap() { if (!MAP || !window.L) return; mapLayers.clearLayers();
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; L.polyline([[HQ.lat, HQ.lon], [HQ.lat + Math.cos(a) * AREA.max / 111, HQ.lon + Math.sin(a) * AREA.max / (111.32 * Math.cos(52.35 * Math.PI / 180))]], { color: "#888", weight: 1, opacity: .35, dashArray: "4 6", interactive: false }).addTo(mapLayers); }
  for (const c of areaCentres()) for (const r of [AREA.core, AREA.max]) L.circle([+c.lat, +c.lon], { radius: r * 1000, color: "#7b1fa2", weight: 1.5, opacity: r === AREA.core ? .6 : .35, fill: false, dashArray: "6 6", interactive: false }).addTo(mapLayers);
  const tt = s => `${esc(s.name)} · ${s.trees} tree${s.trees > 1 ? "s" : ""}${s.large && LG() ? " · large" : ""}`;
  for (const s of stops.values()) { if (s.lat == null) continue;
    if (s.status === "Collected") L.circleMarker([s.lat, s.lon], { radius: 3, color: "#1e8e3e", weight: 1, fillColor: "#1e8e3e", fillOpacity: .8 }).bindTooltip(`Collected: ${tt(s)}`).addTo(mapLayers);
    else if ((s.status === "" && !outArea(s)) || s.status === "Missed") L.circleMarker([s.lat, s.lon], { radius: s.large && LG() ? 5 : 4, color: "#c62828", weight: s.large && LG() ? 2 : 1, fillColor: "#e53935", fillOpacity: .7 }).bindTooltip(`${s.status === "Missed" ? "Missed" : "To collect"}: ${tt(s)}`).addTo(mapLayers);
    else if (outArea(s)) L.circleMarker([s.lat, s.lon], { radius: 6, color: "#4a148c", weight: 2, fillColor: "#ab47bc", fillOpacity: .9 }).bindTooltip(`Out of area (${areaWhy(s)}): ${tt(s)}`).addTo(mapLayers);
    else if (s.status === "out") { const r = runs.get(s.run); L.circleMarker([s.lat, s.lon], { radius: 7, color: "#7f0000", weight: 3, fillColor: "#e53935", fillOpacity: 1 }).bindTooltip(`${esc(r ? r.team : "")} on the way: ${tt(s)}`).addTo(mapLayers); } }
  // drop-off points, straight from Settings (redrawn whenever they change); full labels only when zoomed right in
  const big = MAP.getZoom() >= MAP_LABEL_ZOOM;
  for (const p of dropList()) { if (p.lat == null || p.lon == null) continue; const off = p.active === false, main1 = p.id === "hq" || p.id === mainDropId();
    const icon = L.divIcon({ className: "", html: big ? `<div style="background:${off ? "#9aa5b1" : "#1565c0"};color:#fff;font:700 12px/1.2 system-ui,sans-serif;padding:4px 8px;border-radius:6px;border:2px solid #fff;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.45);transform:translate(-50%,-50%);display:inline-block">&#9873; ${esc(p.name)}${off ? " (off)" : main1 ? " · main" : ""}</div>`
      : `<div style="background:${off ? "#9aa5b1" : "#1565c0"};color:#fff;font:700 11px/18px system-ui,sans-serif;width:20px;height:20px;text-align:center;border-radius:4px;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.45);transform:translate(-50%,-50%)">&#9873;</div>` });
    L.marker([+p.lat, +p.lon], { icon, zIndexOffset: 500 }).bindTooltip(`Drop-off: ${esc(p.name)}${off ? " (switched off)" : ""}<br>${esc([p.address, p.postcode].filter(Boolean).join(", "))}${p.hours ? "<br>" + esc(p.hours) : ""}`).addTo(mapLayers); }
  for (const t of teams.values()) { const r = [...runs.values()].find(x => x.teamId === t.id && x.state === "out"); const lastRun = r || [...runs.values()].filter(x => x.teamId === t.id).sort((a, b) => new Date(b.sentAt) - new Date(a.sentAt))[0];
    const w = teamWhere(t, lastRun); if (!w) continue;
    // not on a run: keep showing where they were last seen until they log off (We're done for the day)
    const offAt = Math.max(t.loggedOffAt ? +new Date(t.loggedOffAt) : 0, lastRun && lastRun.doneAt ? +new Date(lastRun.doneAt) : 0);
    if (!r && offAt && offAt >= +new Date(w.at || 0)) continue;
    const fresh = w.at && Date.now() - new Date(w.at) < 15 * 60e3;
    const icon = L.divIcon({ className: "", html: big ? `<div style="background:${r ? "#1d2b36" : "#6b7680"};color:#fff;font:700 12px/1.2 system-ui,sans-serif;padding:3px 7px;border-radius:999px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.4);opacity:${fresh ? 1 : .6};transform:translate(-50%,-50%);display:inline-block">${teamNo(t)} · ${esc(t.name)}</div>`
      : `<div style="background:${r ? "#1d2b36" : "#6b7680"};color:#fff;font:700 11px/20px system-ui,sans-serif;width:22px;height:22px;text-align:center;border-radius:50%;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.4);opacity:${fresh ? 1 : .6};transform:translate(-50%,-50%)">${teamNo(t)}</div>` });
    L.marker([w.lat, w.lon], { icon }).bindTooltip(`${teamNo(t)} · ${esc(t.name)} · ${r ? `run ${r.n}` : "not on a run"} · last seen ${w.at ? ago(w.at) : ""} (${WHERE_HOW[w.how]})`).addTo(mapLayers); } }
async function renderMap(main) {
  const live = [...runs.values()].filter(r => r.state === "out").sort((a, b) => a.n - b.n);
  main.innerHTML = `<div id="mapwrap" style="height:min(70vh,620px);border-radius:12px;overflow:hidden;border:1px solid var(--line);background:var(--surface)"><div class="empty" id="mapload">Loading map…</div></div>
   <div class="hint" style="margin:6px 0 10px"><b style="color:#1565c0">Blue flags</b>: drop-off points (grey = switched off). <b>Dark numbered circles</b>: teams on a run; <b style="color:#6b7680">grey circles</b>: teams between runs, at their last known place until they log off (faded if not seen for 15 minutes). <b style="color:#c62828">Red</b>: trees still to collect (bigger red with a dark ring = a team is on the way${LG() ? "; thicker ring = large tree" : ""}). <b style="color:#1e8e3e">Green</b>: trees collected. <b style="color:#7b1fa2">Purple</b>: out of area, not given to teams until the office authorises them on Needs attention. Inside the inner dashed circles (${AREA.core} km of any drop-off) everything is collected; out to the outer circles (${AREA.max} km) an address is collected if another booking is within ${AREA.link} km. Team numbers also show in On the road. Zoom right in to see names on the map, or hover over a marker. Positions come from team phones when they allow it, otherwise their last job, and refresh every 30 seconds.</div>
   <h3>On the road (${live.length})</h3>${live.length ? `<div class="list">${live.map(r => { const t = teams.get(r.teamId) || {}; const w = teamWhere(t, r); const cur = (r.refs || []).map(x => stops.get(x)).find(s => s && s.run === r.id && s.status === "out"); return `<div class="miss"><div class="top"><b>${t.id ? `${teamNo(t)} - ` : ""}${esc(r.team)} · run ${r.n}</b>${phaseChip(r)}</div><div class="hint">${cur ? `Now: ${esc(short(cur.address))}, ${esc(cur.postcode)}` : "No job right now"}${w ? ` · seen ${WHERE_HOW[w.how]} ${w.at ? ago(w.at) : ""}` : ""}</div></div>`; }).join("")}</div>` : `<div class="empty">No teams on the road.</div>`}`;
  try { await loadLeaflet(); } catch (e) { const ml = document.getElementById("mapload"); if (ml) ml.textContent = "Couldn't load the map. Check the internet connection."; return; }
  if (!mapEl) { mapEl = document.createElement("div"); mapEl.style.cssText = "width:100%;height:100%"; }
  const wrap = document.getElementById("mapwrap"); if (!wrap) return; wrap.innerHTML = ""; wrap.appendChild(mapEl);
  if (!MAP) { MAP = L.map(mapEl, { zoomControl: true, preferCanvas: true }).setView([HQ.lat, HQ.lon], 11); L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap" }).addTo(MAP); mapLayers = L.layerGroup().addTo(MAP); MAP.on("zoomend", drawMap); }
  setTimeout(() => MAP.invalidateSize(), 50); drawMap(); fetchPositions(); }

/* ===== 11 Needs attention ===== */
const okImg = u => /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(u || "") ? u : "";   // only ever show real JPEG data from drivers
const PH = new Map(); let phTimer = null;
function phThumbs(ref, kind, t) { const a = (Array.isArray(t) ? t : []).filter(okImg);
  if (!a.length) return `<button class="ph" data-photoview="${ref}" data-pk="${kind}" aria-label="View driver's photo"><span class="hint">Photo</span></button>`;
  return a.map((x, i) => `<button class="ph" data-photoview="${ref}" data-pk="${kind}" data-pn="${i}" aria-label="View driver's photo ${i + 1} of ${a.length}"><img src="${esc(x)}" alt=""></button>`).join(""); }
function photoBtn(s, kind) { const t = PH.get(s.ref + kind); if (t === undefined) { clearTimeout(phTimer); phTimer = setTimeout(fillPhotos, 0); }
  return `<span class="phs" data-phs="${s.ref}" data-pk="${kind}">${phThumbs(s.ref, kind, t)}</span>`; }
// thumbnails of the latest visit's photos for every stop on screen
async function fillPhotos() {
  const want = [...document.querySelectorAll("[data-phs]")].filter(b => !PH.has(b.dataset.phs + b.dataset.pk)); if (!want.length) return;
  const refs = [...new Set(want.map(b => +b.dataset.phs))]; refs.forEach(r => { PH.set(r + "missed", PH.get(r + "missed") || null); PH.set(r + "toobig", PH.get(r + "toobig") || null); });
  const { data, error } = await D.sb.from("photos").select("ref,kind,thumb,taken_at,run_id").in("ref", refs).order("taken_at", { ascending: true }); if (error) return;
  const base = x => String(x || "").split("#")[0], last = new Map();
  (data || []).forEach(p => last.set(p.ref + p.kind, base(p.run_id)));
  const grp = new Map(); (data || []).filter(p => base(p.run_id) === last.get(p.ref + p.kind)).sort((a, b) => String(a.run_id).localeCompare(String(b.run_id))).forEach(p => { const k = p.ref + p.kind; if (!grp.has(k)) grp.set(k, []); grp.get(k).push(p.thumb); });
  grp.forEach((v, k) => PH.set(k, v));
  document.querySelectorAll("[data-phs]").forEach(b => { const t = PH.get(b.dataset.phs + b.dataset.pk); if (Array.isArray(t) && !b.querySelector("img")) b.innerHTML = phThumbs(b.dataset.phs, b.dataset.pk, t); }); }
async function viewPhoto(ref, kind, pn = 0) { const s = stops.get(ref);
  let { data, error } = await D.sb.from("photos").select("img,taken_at,run_id").eq("ref", ref).eq("kind", kind).order("taken_at", { ascending: false }).limit(8);
  if (data && data.length) { const base = String(data[0].run_id || "").split("#")[0]; data = data.filter(p => String(p.run_id || "").split("#")[0] === base).sort((a, b) => String(a.run_id).localeCompare(String(b.run_id))); }
  if (error || !data || !data.length) { toast("Photo not found. Photos are deleted 30 days after they're taken."); return; }
  const d = modal(`<h2>${esc(s ? s.name : "Stop " + ref)}</h2><div class="hint">${s ? esc(short(s.address)) + ", " + esc(s.postcode) + " · " : ""}${kind === "toobig" ? "Skipped: tree too big" : "Missed"} · ${data.length > 1 ? data.length + " photos" : "photo"} taken ${new Date(data[0].taken_at).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</div>${data.map((p, i) => `<img src="${esc(okImg(p.img))}" alt="Driver's photo ${i + 1}" style="margin-bottom:8px">`).join("")}<div class="row" style="justify-content:flex-end"><button class="btn" data-m="0">Close</button></div>`, "phfull");
  const done = show(d, () => { });
  d.addEventListener("click", e => { e.stopPropagation(); if (e.target === d || e.target.closest("[data-m]")) done(); });
  if (pn > 0) { const im = d.querySelectorAll(".phfull img")[pn]; if (im) im.addEventListener("load", () => im.scrollIntoView({ block: "start" }), { once: true }); } }
const W_ = () => canWrite ? "" : "disabled";
const refundBtn = s => s.customerReply === "refund" || s.refundDoneAt ? "" : `<button class="btn ghost rfb" data-refund="${s.ref}" ${W_()} title="Close this collection and add it to Refunds to do">Refund</button>`;
const editBtn = s => `<button class="btn ghost" data-edit="${s.ref}" ${W_()}>Edit address</button>`;
function fastSection() { const fr = fastRuns(); if (!fr.length) return "";
  return `<h3 style="color:var(--bad)">Runs finished too fast (${fr.length})</h3><div class="hint" style="margin-bottom:8px">These runs collected trees in less than the minimum run time (Settings › Click-through checks), so the team has been paused. Check the run, call the team, then resume them or keep them paused.</div><div class="list" style="margin-bottom:14px">${fr.map(r => { const t = teams.get(r.teamId) || {};
    return `<div class="miss" style="border-color:var(--bad)"><div class="top"><b>${esc(r.team)} · Run ${r.n}</b><span class="chip bad">${esc(String(r.tooFastTrees ?? ""))} tree${+r.tooFastTrees === 1 ? "" : "s"} in ${esc(String(r.tooFastMins ?? ""))} min</span></div><div class="hint">Sent ${tm(r.sentAt)} · back ${tm(r.backAt)} · ${esc(who(t) || "No contact")} · ${t.paused ? "Team paused" : "Team already resumed"}</div><div class="steps"><button class="btn ghost" data-run="${esc(r.id)}">Open run</button><button class="btn" data-fastok="${esc(r.id)}" ${W_()}>Checked: resume team</button><button class="btn ghost" data-fastkeep="${esc(r.id)}" ${W_()}>Keep paused</button></div></div>`; }).join("")}</div>`; }
function startReqSection() { const rq = startReqs(); if (!rq.length) return "";
  return `<h3 style="color:var(--bad)">Early start requests (${rq.length})</h3><div class="hint" style="margin-bottom:8px">These teams want to start a run outside their agreed times. <b>Approve</b> lets them start one run now; <b>Decline</b> keeps them waiting for their time.</div><div class="list" style="margin-bottom:14px">${rq.map(t => `<div class="miss" style="border-color:var(--bad)"><div class="top"><b>${esc(t.name)}</b><span class="chip bad">Asked ${tm(t.startRequest.at)}</span></div><div class="hint">Agreed times: ${esc(slotText(t))} · ${esc(who(t) || "No contact")}</div><div class="steps"><button class="btn" data-esok="${esc(t.id)}" ${W_()}>Approve one run</button><button class="btn ghost" data-esno="${esc(t.id)}" ${W_()}>Decline</button></div></div>`).join("")}</div>`; }
function refundsSection() { const rf = [...stops.values()].filter(refundDue); if (!rf.length) return "";
  const sum = rf.reduce((a, s) => a + (+s.paid || 0), 0);
  return `<h3 style="color:var(--bad)">Refunds to do (${rf.length} · ${money(sum) || "£0"})</h3><div class="hint" style="margin-bottom:8px">Customers waiting for a refund (asked from the out-of-area link, or added with <b>Refund</b>). Refund them, then tap <b>Refund done</b>. If they change their mind: <b>Cancel refund &amp; schedule</b> puts the collection back on the list; <b>Just cancel</b> keeps it closed with no refund.</div><div class="list">${rf.map(s => `<div class="miss" style="border-color:var(--bad)"><div class="top"><b>${esc(s.name)} · ${trees(s.trees)}</b><span class="chip bad">Refund ${money(s.paid) || "(amount not recorded)"}</span></div><div>${esc(short(s.address))}, ${esc(s.postcode)}</div><div class="hint">#${s.ref} · ${s.phone ? "Tel " + esc(s.phone) : "No phone"} · Email: ${esc(s.email || "none")} · ${paidTxt(s)} · asked ${tm(s.refundRequestedAt)}${s.refundBy ? " by " + esc(s.refundBy) : ""}${s.closedNote ? " · " + esc(s.closedNote) : ""}</div><div class="steps"><button class="btn" data-refunddone="${s.ref}" ${W_()}>Refund done</button><button class="btn ghost" data-rfsched="${s.ref}" ${W_()}>Cancel refund &amp; schedule</button><button class="btn ghost" data-rfcancel="${s.ref}" ${W_()}>Just cancel</button>${editBtn(s)}</div></div>`).join("")}</div>`; }
function renderMisses(main) {
  const all = [...stops.values()], ms = all.filter(s => s.status === "Missed").sort((a, b) => (a.missedAt || "").localeCompare(b.missedAt || ""));
  const closed = all.filter(s => s.status === "Closed" && !refundDue(s));
  const toEmail = ms.filter(s => s.attempts === 1 && !s.missedEmailAt && s.email), replied = ms.filter(s => s.replyAt && s.attempts === 1);
  const rf = all.filter(refundDue), ac = all.filter(addrNew), don = all.filter(s => s.customerReply === "donate"), rdone = all.filter(s => s.customerReply === "refund" && s.refundDoneAt);
  const sum = l => l.reduce((a, s) => a + (+s.paid || 0), 0), unk = l => l.filter(s => !money(s.paid)).length;
  const oa = all.filter(outArea), oaTo = oa.filter(s => !s.oaEmailAt && s.email), tb = all.filter(tooBig);
  const bigT = !LG() ? null : [...teams.values()].filter(t => t.large && !t.paused).map(t => t.name);
  let h = fastSection() + startReqSection();
  h += `<h3 style="color:var(--bad)">Missed (${ms.length})</h3><div class="hint" style="margin-bottom:8px">First miss: email the customer. Each customer gets their own email with a link to tell us the tree is out (it goes straight back on the list) or not needed (it closes), plus the driver's photo if there is one. They can also reply to the email: replies come to your inbox, so tap <b>Customer replied</b> on the card when one arrives. The emails open one after another in your own email program: press Send, then <b>I've sent it</b> for the next. One rebook only. A second miss gets a final email and the stop is closed.</div>
  <div class="row" style="margin-bottom:8px"><button class="btn bad" data-emailall ${W_() || (!toEmail.length ? "disabled" : "")}>Email ${toEmail.length} missed customer${toEmail.length === 1 ? "" : "s"}</button><button class="btn" data-rebookall ${canWrite && replied.length ? "" : "disabled"}>Rebook ${replied.length} replied</button></div>
  ${ms.length ? `<div class="list">${ms.map(missCard).join("")}</div>` : `<div class="empty">No missed trees.</div>`}`;
  if (don.length || rf.length || rdone.length) h += `<div class="card"><b>Out-of-area answers</b><div class="hint">Kept as a donation: <b>${don.length}</b> · <b>${money(sum(don)) || "£0"}</b>${don.some(s => +s.giftAid) ? ` + ${money(don.reduce((a, s) => a + (+s.giftAid || 0), 0))} Gift Aid` : ""}${unk(don) ? ` (${unk(don)} without an amount)` : ""} · Refunds to do: <b>${rf.length}</b> · <b>${money(sum(rf)) || "£0"}</b> · Refunds done: ${rdone.length} · ${money(sum(rdone)) || "£0"}</div></div>`;
  if (ac.length) h += `<h3>Customer changed address (${ac.length})</h3><div class="hint" style="margin-bottom:8px">Changed from the link in the out-of-area email. Inside the area it's back on the list automatically; check it looks right, then tap Checked.</div><div class="list">${ac.map(s => `<div class="miss"><div class="top"><b>${esc(s.name)} · ${trees(s.trees)}</b><span class="chip ${s.status === "" && !outArea(s) ? "done" : "bad"}">${s.status !== "" ? esc(s.status) : !outArea(s) ? "Now in area: on the list" : s.lat == null ? "Postcode not recognised" : "Still out of area"}</span></div><div>New: ${esc(short(s.address))}, ${esc(s.postcode)}</div><div class="hint">Was: ${esc(s.addrBefore || "")} · ${tm(s.addrChangedAt)} · ${s.phone ? "Tel " + esc(s.phone) : "No phone"} · ${paidTxt(s)}</div><div class="steps"><button class="btn" data-addrack="${s.ref}" ${W_()}>Checked</button>${editBtn(s)}${refundBtn(s)}</div></div>`).join("")}</div>`;
  if (oa.length) h += `<h3 style="color:var(--bad)">Out of area (${oa.length})</h3><div class="hint" style="margin-bottom:8px">These addresses are isolated: more than ${AREA.core} km from every drop-off point with no other booking within ${AREA.link} km, or more than ${AREA.max} km away. Each one costs a team about half an hour for one tree, so they're not planned. Up to ${AUTH_KM} km, the office can tap <b>Authorise collection</b> and it goes on the list. Otherwise email the customer to say so and ask them to contact the office for a refund. If it's a typo, edit the address and it goes back on the list.</div>
  <div class="row" style="margin-bottom:8px"><button class="btn bad" data-oaemailall ${canWrite && oaTo.length ? "" : "disabled"}>Email ${oaTo.length} out-of-area customer${oaTo.length === 1 ? "" : "s"}</button></div><div class="list">${oa.map(s => `<div class="miss" style="border-color:var(--bad)"><div class="top"><b>${esc(s.name)} · ${trees(s.trees)}</b><span class="chip bad">${s.lat == null ? "Postcode not found" : areaWhy(s)}</span></div><div>${esc(short(s.address))}, ${esc(s.postcode)}</div><div class="hint">${s.phone ? "Tel " + esc(s.phone) : "No phone"} · Email: ${esc(s.email || "none")} · ${money(s.paid) ? paidTxt(s) : "Amount paid not recorded (add it with Edit address)"}</div>${s.customerReply === "moved" ? `<div><span class="chip bad">Customer changed the address ${tm(s.addrChangedAt)}: ${s.lat == null ? "postcode not recognised" : "still out of area"}. Call them, or Authorise / Remove.</span></div>` : s.oaEmailAt ? `<div><span class="chip warn">Emailed ${tm(s.oaEmailAt)} · waiting for the customer to choose</span></div>` : ""}<div class="steps">${s.oaEmailAt && s.customerReply !== "moved" ? "" : `<button class="btn bad" data-oaemail="${s.ref}" ${canWrite && s.email ? "" : "disabled"}>Email customer</button>`}${s.lat != null && dropKm(s) <= AUTH_KM ? `<button class="btn" data-oaauth="${s.ref}" ${W_()}>Authorise collection</button>` : `<span class="hint">Over ${AUTH_KM} km: can't be authorised</span>`}${editBtn(s)}<button class="btn ghost" data-oaremove="${s.ref}" ${W_()}>Remove from collection</button>${refundBtn(s)}</div></div>`).join("")}</div>`;
  if (tb.length) h += `<h3>Tree too big (${tb.length})</h3><div class="hint" style="margin-bottom:8px">${!bigT ? "These go back on the list for another team. Nothing to do unless the photo shows it can't be collected." : bigT.length ? `These go back on the list for a team that takes large trees (${esc(bigT.join(", "))}). Nothing to do unless the photo shows it can't be collected.` : `<b>No team is set to take large trees</b>, so nobody will be sent. Tick <b>Large trees OK</b> for a team on the Teams tab, or close these.`}</div>
    <div class="list">${tb.map(s => `<div class="miss" style="border-color:var(--skip)"><div class="top"><b>${esc(s.name)} · ${trees(s.trees)}</b><span class="chip ${!bigT || bigT.length ? "warn" : "bad"}">${!bigT ? "Back on the list" : bigT.length ? "Waiting for a large-tree team" : "No large-tree team"}</span></div>
     <div>${esc(short(s.address))}, ${esc(s.postcode)}</div>${s.photoAt && s.photoKind === "toobig" ? `<div class="row" style="align-items:center;gap:10px">${photoBtn(s, "toobig")}<span class="hint">Driver's ${+s.photoCount > 1 ? s.photoCount + " photos" : "photo"} ${tm(s.photoAt)}. Tap to enlarge.</span></div>` : `<div class="hint">No photo.</div>`}
     <div class="hint">${s.phone ? "Tel " + esc(s.phone) : "No phone"} · ${paidTxt(s)}${s.note ? " · Info: " + esc(s.note) : ""}</div>
     <div class="steps">${editBtn(s)}<button class="btn ghost" data-tbclose="${s.ref}" ${W_()}>Close: can't collect</button>${refundBtn(s)}</div></div>`).join("")}</div>`;
  if (closed.length) h += `<h3>Closed (${closed.length})</h3><div class="hint" style="margin-bottom:8px">Closed after a second miss, by the customer from their link, or by the office. <b>Authorise collection</b> puts one back on the list.</div><div class="list">${closed.map(missCard).join("")}</div>`;
  main.innerHTML = h + refundsSection(); }
function missCard(s) {
  const second = s.attempts >= 2, dis = W_();
  let state, acts = "";
  if (s.status === "Closed") { state = s.closedReason ? `<span class="chip grey">Closed · ${esc(s.closedReason)}</span>` : `<span class="chip grey">Closed · final email ${tm(s.finalEmailAt)}</span>`; acts = `<button class="btn" data-reopen="${s.ref}" ${dis}>Authorise collection</button>${editBtn(s)}${refundBtn(s)}`; }
  else if (second) { state = `<span class="chip bad">Missed twice</span>`; acts = `<button class="btn bad" data-final="${s.ref}" ${dis}>Send final email &amp; close</button>`; }
  else if (s.replyAt) { state = `<span class="chip done">Replied ${tm(s.replyAt)}</span>`; acts = `<button class="btn" data-rebook="${s.ref}" ${dis}>Rebook</button>`; }
  else if (s.missedEmailAt) { state = `<span class="chip warn">Emailed ${tm(s.missedEmailAt)} · waiting</span>`; acts = `<button class="btn" data-replied="${s.ref}" ${dis}>Customer replied</button><button class="btn ghost" data-email="${s.ref}" ${dis}>Open email again</button><button class="btn ghost" data-rebook="${s.ref}" ${dis}>Rebook anyway</button>`; }
  else { state = `<span class="chip bad">Not emailed yet</span>`; acts = `<button class="btn bad" data-email="${s.ref}" ${dis}>Email customer</button>`; }
  const ph = s.photoAt && s.photoKind === "missed" ? `<div class="row" style="align-items:center;gap:10px">${photoBtn(s, "missed")}<span class="hint">Driver's ${+s.photoCount > 1 ? s.photoCount + " photos" : "photo"} ${tm(s.photoAt)}. Tap to enlarge.</span></div>` : (s.noPhotoAt && s.noPhotoKind === "missed" && s.status !== "Closed" ? `<div class="hint">Driver didn't take a photo.</div>` : "");
  const mr = s.missRun ? runOf(s.missRun) : null;
  return `<div class="miss"><div class="top"><b>${esc(s.name)} · ${trees(s.trees)}</b><span>${s.missReason ? `<span class="chip warn">${esc(s.missReason)}</span> ` : ""}${state}</span></div>
   <div>${esc(short(s.address))}, ${esc(s.postcode)}</div>${ph}${s.status === "Closed" && s.closedNote ? `<div class="hint"><b>Note:</b> ${esc(s.closedNote)}</div>` : ""}${s.status !== "Closed" && s.reopenNote ? `<div class="hint"><b>Authorised${s.reopenedAt ? " " + tm(s.reopenedAt) : ""}:</b> ${esc(s.reopenNote)}</div>` : ""}
   <div class="hint">${s.phone ? "Tel " + esc(s.phone) : "No phone"} · ${esc(s.email || "No email address")} · ${paidTxt(s)} · missed ${tm(s.missedAt)}${s.missRun ? ` on run ${s.missRun}${mr ? ` (${esc(mr.team)} · ${esc(whoRun(mr))})` : ""}` : ""}</div>
   ${s.status !== "Closed" ? `<div class="steps">${acts}<button class="btn" data-mauth="${s.ref}" ${dis}>Authorise collection</button>${editBtn(s)}<button class="btn ghost" data-mremove="${s.ref}" ${dis}>Remove from collection</button>${refundBtn(s)}</div>` : acts ? `<div class="steps">${acts}</div>` : ""}</div>`; }

/* ===== 12 Addresses ===== */
function statusChip(s) { if (outArea(s)) return '<span class="chip bad">Out of area</span>'; if (s.status === "" && authFar(s)) return `<span class="chip warn">Waiting · authorised ${Math.round(dropKm(s))} km</span>`;
  if (s.status === "" && s.skippedRun) return `<span class="chip grey">Waiting · skipped${s.skipReason ? ": " + esc(s.skipReason) : ""}</span>${s.skipReason === "Tree too big" && s.photoAt && s.photoKind === "toobig" ? ` <button class="chip" data-photoview="${s.ref}" data-pk="toobig" style="border:0;cursor:pointer">View photo</button>` : ""}`;
  return { "": `<span class="chip grey">Waiting</span>`, out: '<span class="chip out">On the road</span>', Collected: '<span class="chip done">Collected</span>', Missed: '<span class="chip bad">Missed</span>', Closed: '<span class="chip grey">Closed</span>' }[s.status] || ""; }
function renderAddresses(main) {
  const q = ($("#addr-q")?.value ?? view.q ?? "").trim().toLowerCase();
  const all = [...stops.values()].sort((a, b) => a.ref - b.ref);
  const cat = s => s.status === "Collected" || s.status === "Closed" ? "done" : (s.status === "Missed" || outArea(s)) ? "iss" : "todo";
  const asub = ["todo", "iss", "done", "build"].includes(view.asub) ? view.asub : "todo", cnt = { todo: 0, iss: 0, done: 0 }; for (const s of all) cnt[cat(s)]++;
  const hit = s => [s.name, s.address, s.postcode, s.phone, s.email, String(s.ref)].join(" ").toLowerCase().includes(q);
  if (asub === "build") { const bar = `<div class="subtabs" role="tablist"><button data-asub="todo" aria-pressed="false">To collect (${cnt.todo})</button><button data-asub="iss" aria-pressed="false">Issues (${cnt.iss})</button><button data-asub="done" aria-pressed="false">Completed (${cnt.done})</button><button data-asub="build" aria-pressed="true">Build a manual run</button></div>`;
    renderDispatch(main); main.insertAdjacentHTML("afterbegin", bar + `<div class="hint" style="margin-bottom:8px">Most teams use their team link. Build a run here for a team with no smartphone or poor signal, a mop-up day, an authorised out-of-area pickup or a big vehicle on a dense estate.</div>`); return; }
  const pool = all.filter(s => cat(s) === asub), hits = q ? pool.filter(hit) : pool, other = q ? all.filter(s => cat(s) !== asub && hit(s)).length : 0;
  main.innerHTML = `<div class="subtabs" role="tablist"><button data-asub="todo" aria-pressed="${asub === "todo"}">To collect (${cnt.todo})</button><button data-asub="iss" aria-pressed="${asub === "iss"}">Issues (${cnt.iss})</button><button data-asub="done" aria-pressed="${asub === "done"}">Completed (${cnt.done})</button><button data-asub="build" aria-pressed="${asub === "build"}">Build a manual run</button></div>
  <div class="card"><div class="row" style="justify-content:space-between"><h2>Addresses (${all.length})</h2><button class="btn" data-addstop ${W_()}>Add a collection</button></div>
   <div class="field"><label for="addr-q">Search name, address, postcode or phone</label><input id="addr-q" type="text" value="${esc(q)}" placeholder="e.g. Hill Lane or B60 3"></div>
   <div class="hint">${({ todo: "Waiting or on the road.", iss: "Missed, or out of area: handle them on Needs attention.", done: "Collected, or closed." })[asub]} ${q ? `${hits.length} match${hits.length === 1 ? "" : "es"} here${other ? ` · ${other} more in the other tabs` : ""}` : hits.length > 40 ? "Showing the first 40. Search to find others." : ""}${q && hits.length > 40 ? " · showing the first 40" : ""}</div></div>
  <div class="list" style="margin-top:10px">${hits.slice(0, 40).map(s => `<div class="miss"><div class="top"><b>${esc(s.name)} · ${trees(s.trees)}</b>${s.large && LG() ? ' <span class="chip out">Large tree</span>' : ""}${statusChip(s)}</div><div>${esc(short(s.address))}, ${esc(s.postcode)}</div><div class="hint">#${s.ref} · ${s.phone ? "Tel " + esc(s.phone) : "No phone"} · Email: ${esc(s.email || "none")} · ${esc(s.where)}${s.added ? " · added by office" : ""}</div><div class="steps"><button class="btn ghost" data-edit="${s.ref}" ${canWrite && s.status !== "out" ? "" : "disabled"}>${s.status === "out" ? "On a run · can't edit" : "Edit"}</button></div></div>`).join("") || `<div class="empty">No addresses match.</div>`}</div>`; }
document.addEventListener("input", e => { if (e.target.id === "pv-q") { view.pvq = e.target.value; clearTimeout(renderDispatch.t);
  renderDispatch.t = setTimeout(() => { const pos = e.target.selectionStart; render(); const el = $("#pv-q"); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (x) { } } }, 250); return; } });
document.addEventListener("input", e => { if (e.target.id === "addr-q") { view.q = e.target.value; clearTimeout(renderAddresses.t);
  renderAddresses.t = setTimeout(() => { const pos = e.target.selectionStart; render(); const el = $("#addr-q"); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (x) { } } }, 250); } });
// Add or edit a collection (address, trees, contact, paid). The postcode sets the pin and the area check.
function editStop(s) { return new Promise(async res => {
  try { await loadPC(); } catch (e) { toast("Couldn't load the postcode list. Reload the page and try again."); return res(false); }
  const isNew = !s; s = s || { name: "", address: "", postcode: "", phone: "", email: "", where: "Front garden", trees: 1 };
  const parts = String(s.address || "").split(",").map(x => x.trim());
  const d = modal(`<h2>${isNew ? "Add a collection" : "Edit " + esc(s.name)}</h2>
   <div class="field"><label for="e-name">Name</label><input id="e-name" type="text" value="${esc(s.name)}"></div>
   <div class="field"><label for="e-street">House and street</label><input id="e-street" type="text" value="${esc(parts[0] || "")}"></div>
   <div class="row"><div class="field"><label for="e-town">Town</label><input id="e-town" type="text" value="${esc(parts.slice(1, parts.length > 2 ? -1 : undefined).join(", "))}"></div><div class="field" style="flex:0 1 130px"><label for="e-pc">Postcode</label><input id="e-pc" type="text" value="${esc(s.postcode)}" autocapitalize="characters"></div></div>
   <div id="e-geo" class="hint"></div>
   <div class="row"><div class="field"><label for="e-phone">Phone</label><input id="e-phone" type="text" inputmode="tel" value="${esc(s.phone)}"></div><div class="field" style="flex:0 1 90px"><label for="e-trees">Trees</label><input id="e-trees" type="number" min="1" max="20" value="${esc(s.trees)}"></div></div>
   <div class="row"><div class="field"><label for="e-email">Email</label><input id="e-email" type="email" value="${esc(s.email)}"></div><div class="field" style="flex:0 1 110px"><label for="e-paid">Paid (£)</label><input id="e-paid" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(s.paid ?? "")}"></div></div>
   <div class="field"><label for="e-where">Where the tree is</label><input id="e-where" type="text" value="${esc(s.where)}"></div>
   <label style="display:${LG() ? "flex" : "none"};gap:6px;align-items:center;font-weight:600"><input type="checkbox" id="e-large" ${s.large ? "checked" : ""}> Large tree (only teams set up for large trees can collect it)</label>
   <div class="row" style="justify-content:flex-end"><button class="btn ghost" data-m="0">Cancel</button><button class="btn" data-m="1">${isNew ? "Add collection" : "Save"}</button></div>`);
  d.firstElementChild.style.cssText = "max-height:92vh;overflow:auto";
  const q = id => d.querySelector(id);
  const geoMsg = () => { const g = geocode(q("#e-pc").value), el = q("#e-geo");
    if (!normPC(q("#e-pc").value)) { el.textContent = ""; return null; }
    if (!g) { el.innerHTML = '<b style="color:var(--bad)">Postcode not recognised.</b> Check it. If saved as is, it goes on the Out of area list.'; return null; }
    const nd = nearDrop(g), k = nd.d; el.innerHTML = !areaOK(g, s && s.ref) ? `<b style="color:var(--bad)">${k.toFixed(1)} km from the nearest drop-off (${esc(nd.name)})${k > AREA.max ? "" : ` and no other booking within ${AREA.link} km`}: out of area.</b> It won't be planned unless the office authorises it.` : `<span style="color:var(--ok);font-weight:700">${k.toFixed(1)} km from ${esc(nd.name)}, inside the area.</span>${g.how === "sector" ? " Postcode found by area only, so the pin is approximate." : ""}`; return g; };
  const close = v => { d.remove(); res(v); };
  d.addEventListener("input", e => { if (e.target.id === "e-pc") geoMsg(); });
  d.addEventListener("click", async e => { e.stopPropagation(); const t = e.target.closest("[data-m]"); if (!t) return; if (t.dataset.m === "0") return close(false);
    const name = q("#e-name").value.trim(), street = q("#e-street").value.trim(), town = q("#e-town").value.trim(), pc = normPC(q("#e-pc").value), n = parseInt(q("#e-trees").value, 10);
    if (!name || !street || !town || !pc || !(n > 0)) { toast("Fill in name, street, town, postcode and trees"); return; }
    const g = geocode(pc); t.disabled = true; t.textContent = "Saving…";
    const county = parts.length > 2 ? parts[parts.length - 1] : "Worcestershire";
    const data = { name: name.slice(0, 80), address: `${street}, ${town}, ${county}`.slice(0, 160), area: town, postcode: pc, phone: q("#e-phone").value.trim().slice(0, 30), email: q("#e-email").value.trim().slice(0, 120),
      paid: (v => v === "" || isNaN(+v) || +v < 0 ? null : Math.round(+v * 100) / 100)(q("#e-paid").value.trim()), where: q("#e-where").value.trim().slice(0, 60) || "Front garden", large: q("#e-large").checked, trees: Math.min(n, 20), lat: g ? g.lat : null, lon: g ? g.lon : null };
    let ok;
    if (isNew) { let ref = Math.max(0, ...[...stops.keys()]) + 1; for (let i = 0; i < 5; i++) { const ex = await D.get("stops/" + sid(ref)).catch(() => null); if (!ex) break; ref++; }
      ok = await put("stops/" + sid(ref), { ref, ...data, status: "", run: null, attempts: 0, rebooked: false, note: "", added: true, addedAt: nowISO(), addedBy: me });
      if (ok) toast(`${name} added${g && areaOK(g, ref) ? " to the waiting list" : " (out of area)"}`); }
    else { ok = await patch("stops/" + sid(s.ref), { ...data, editedAt: nowISO(), editedBy: me }, { status: s.status }); if (ok) toast(`${name} updated`); }
    if (ok) close(true); else { t.disabled = false; t.textContent = isNew ? "Add collection" : "Save"; } });
  document.body.appendChild(d); geoMsg(); q("#e-name").focus(); }); }

/* ===== 13 Teams ===== */
async function overMax(extra) { const n = teams.size + 1, mx = MAX_TEAMS(); if (n <= mx) return true; return await confirmBox("Over the team limit", `That makes ${n} teams, over your limit of ${mx}.${extra || ""} Add it anyway?`, "Add anyway"); }
function signupCard(dis) { const ns = newSignups(), open = settings.signupOpen !== false, used = teams.size + ns.length, mx = MAX_TEAMS();
  return `<div class="card"><h2 style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">Teams Sign Up${open ? "" : '<span class="chip bad">Sign-ups are closed</span>'}</h2>
   <div class="hint" style="margin-top:6px">Teams: <b>${teams.size}</b> of <b>${mx}</b>${ns.length ? ` · ${ns.length} waiting for approval` : ""}${used >= mx ? ` · <b style="color:var(--bad)">Full${used > mx ? ` (${used - mx} over the limit)` : ""}: the sign-up page says you have all the teams you need</b>` : ` · ${mx - used} place${mx - used === 1 ? "" : "s"} left`}</div>
   <div class="row" style="margin-top:8px">${open ? `<button class="btn" data-cpsignup>Copy sign-up link</button>` : ""}<button class="btn ${open ? "ghost" : ""}" data-suopen="${open ? "0" : "1"}" ${dis}>${open ? "Close sign-ups" : "Open sign-ups"}</button><button class="btn ghost" data-newteam ${dis}>Add a team</button></div>
   <h3 style="${ns.length ? "color:var(--bad)" : ""}">Sign-ups to approve (${ns.length})</h3>
   ${ns.length ? `<div class="list">${ns.map(s => `<div class="miss"><div class="top"><b>${esc(s.name)} · ${s.capacity} trees per load</b><span class="chip warn">Sent ${esc(tm(s.submittedAt))}</span></div>
     <div class="hint">${esc(s.contact)} · ${esc(s.phone)} · ${esc(s.email)}<br>${esc(s.vehicle)}${s.large && LG() ? " · Can take large trees" : ""} · ${esc(slotText(s))}</div>
     <div class="steps"><button class="btn" data-sureview="${esc(s.id)}" ${dis}>Review</button></div></div>`).join("")}</div>` : `<div class="hint">No sign-ups waiting.</div>`}</div>`; }
function teamLinkCell(t, dis) { const pause = `<button class="btn tsm ghost" data-pause="${esc(t.id)}" ${dis} ${t.paused ? 'style="background:var(--bad);border-color:var(--bad);color:#fff" title="Tap to resume jobs"' : ""}>${t.paused ? "Resume Jobs" : "Pause Jobs"}</button>${t.paused && t.pausedReason ? `<span class="chip bad" title="Paused automatically: run too fast">Too fast · ${esc(t.pausedReason)}</span>` : ""}`;
  if (!t.teamToken) return `<div class="tbtns"><button class="btn ghost tsm" data-mklink="${esc(t.id)}" ${dis}>Create Link</button><button class="btn ghost tsm" data-tmail="${esc(t.id)}" ${dis} title="${t.email ? "Creates the link and emails it to " + esc(t.email) : "No email address for this team"}">Email Link</button>${pause}<button class="btn ghost tsm" disabled title="No link yet">Reset Link</button></div>`;
  return `<div class="tbtns"><button class="btn ghost tsm" data-cplink="${esc(t.id)}">Copy Link</button><button class="btn ghost tsm" data-tmail="${esc(t.id)}" ${dis} title="${t.linkEmailedAt ? "Emailed " + esc(tm(t.linkEmailedAt)) : (t.email ? "Email the link to " + esc(t.email) : "No email address for this team")}">${t.linkEmailedAt ? "Email Again" : "Email Link"}</button>${pause}<button class="btn ghost tsm" data-mklink="${esc(t.id)}" data-renew="1" ${dis}>Reset Link</button></div>`; }
function renderTeams(main) {
  const all = [...teams.values()].sort((a, b) => a.name.localeCompare(b.name)), dis = W_(), noLink = all.filter(t => !t.teamToken).length;
  main.innerHTML = `${signupCard(dis)}<div class="card" style="margin-top:10px"><h2>Team links</h2><div class="hint">Each team gets one link for all the collection days. They tap <b>Let's go get some trees!</b> and get one collection at a time until the van is full. Tap <b>Copy Link</b> and send it to the team contact by text or email. <b>Pause Jobs</b> stops a team getting new jobs; <b>Reset Link</b> makes a new link and stops the old one working.</div>
   ${noLink ? `<div class="row" style="margin-top:8px"><button class="btn" data-alllinks ${dis}>Create links for ${noLink} team${noLink === 1 ? "" : "s"}</button></div>` : ""}</div>
  <h3>Teams (${all.length})</h3>
  ${all.length ? `<div class="tw"><table><thead><tr><th>Team</th><th>Load &amp; done</th><th>Agreed times</th><th>Team link</th></tr></thead><tbody>
   ${all.map(t => { const n = [...runs.values()].filter(r => r.teamId === t.id).length, b = teamBusy(t.id), col = [...stops.values()].reduce((a, s) => a + (s.status === "Collected" && runs.get(s.run)?.teamId === t.id ? s.trees : 0), 0);
     return `<tr><td><b>${esc(t.name)}</b>${t.large && LG() ? ' <span class="chip out">Large trees</span>' : ""}<div class="hint ppl">${[{ name: t.contact, phone: t.phone, email: t.email }, ...(t.members || [])].filter(m => m && (m.name || m.phone || m.email)).map(m => `<div>${[m.name, m.phone, m.email].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join(" · ")}</div>`).join("")}${t.vehicle ? `<div>${esc(t.vehicle)}</div>` : ""}${t.homeDrop ? `<div>Drop-off: <b>${esc((dropList().find(p => p.id === t.homeDrop) || { name: "removed" }).name)}</b></div>` : ""}${t.notes ? `<div><i>${esc(t.notes)}</i></div>` : ""}</div></td><td><b>${t.capacity}</b> per load${t.capEst != null ? `<br><span class="hint">Learned Avg<br><b>${t.capEst}</b> Per Load</span>` : ""}<div style="margin-top:6px">${n} run${n === 1 ? "" : "s"} · ${col} tree${col === 1 ? "" : "s"}</div>${b ? `<span class="chip out">Out</span>` : ""}</td><td><div class="slotl">${(t.slots || []).length ? [...t.slots].sort((a, b) => normDay(a.day).localeCompare(normDay(b.day))).map(s => `<div><b>${esc(dayLbl(s.day))}</b> ${esc(s.from)}–${esc(s.to)}</div>`).join("") : '<div class="hint">No times agreed</div>'}</div>${nowSlot(t) ? '<span class="chip done">Now</span>' : '<span class="chip bad">Outside hours</span>'}</td><td>${teamLinkCell(t, dis)}<div class="tbtns" style="margin-top:6px"><button class="btn ghost tsm" data-editteam="${esc(t.id)}" ${dis}>Edit Team</button>${LG() ? `<button class="btn ghost tsm" data-tlarge="${esc(t.id)}" ${dis}>${t.large ? "Stop large trees" : "Allow large trees"}</button>` : ""}</div></td></tr>`; }).join("")}</tbody></table></div>`
   : `<div class="empty">No teams yet. Add them above, or send Claude the volunteer list to load.</div>`}`; }
function teamGrid(pre, t, veh) { t = t || {}; const m = (t.members || []), v = (x, k) => esc((x || {})[k] || ""), ph = !t.name;
  const F = (id, label, type, val, extra = "") => `<div class="field"><label for="${pre}-${id}">${label}</label><input id="${pre}-${id}" type="${type}" ${type === "tel" ? 'inputmode="tel"' : ""} autocomplete="off" value="${val}" ${extra}></div>`;
  return `<div class="tgrid">
   ${F("name", "Team name", "text", esc(t.name || ""), ph ? 'placeholder="e.g. Rotary Club, Team 4"' : "")}
   ${F("cap", "Trees per load", "number", esc(t.capacity ?? (ph ? 10 : "")), 'min="8" max="25" inputmode="numeric"')}
   <div class="field"><label for="${pre}-vehicle">Vehicle</label><select id="${pre}-vehicle"><option value="">Choose…</option>${veh.map(x => `<option ${x === t.vehicle ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></div>
   <div class="sep"></div>
   ${F("contact", "Contact name", "text", esc(t.contact || ""), ph ? 'placeholder="e.g. Karen Bannister"' : "")}${F("phone", "Mobile", "tel", esc(t.phone || ""), ph ? 'placeholder="07700 900000"' : "")}${F("email", "Email", "email", esc(t.email || ""), ph ? 'placeholder="name@example.com"' : "")}
   ${F("m2n", "Team member 2 (optional)", "text", v(m[0], "name"))}${F("m2p", "Their mobile", "tel", v(m[0], "phone"))}${F("m2e", "Their email", "email", v(m[0], "email"))}
   ${F("m3n", "Team member 3 (optional)", "text", v(m[1], "name"))}${F("m3p", "Their mobile", "tel", v(m[1], "phone"))}${F("m3e", "Their email", "email", v(m[1], "email"))}
  </div>`; }
// Add, edit or remove a team. su = a sign-up being reviewed: Approve adds it as a new team, Decline closes it.
function editTeam(t, su) { return new Promise(res => {
  const veh = VEHICLES.includes(t.vehicle) || !t.vehicle ? VEHICLES : [...VEHICLES, t.vehicle], hasRuns = !t.__new && [...runs.values()].some(r => r.teamId === t.id);
  const btns = su ? `<button class="btn ghost" data-m="decl" style="color:var(--bad);border-color:var(--bad);margin-right:auto">Decline</button><button class="btn ghost" data-m="0">Cancel</button><button class="btn" data-m="1">Approve &amp; add team</button></div>`
    : t.__new ? `<button class="btn ghost" data-m="0">Cancel</button><button class="btn" data-m="1">Add team</button></div>`
    : `${hasRuns ? "" : `<button class="btn ghost" data-m="del" style="color:var(--bad);border-color:var(--bad);margin-right:auto">Remove team</button>`}<button class="btn ghost" data-m="0">Cancel</button><button class="btn" data-m="1">Save</button></div>${hasRuns ? `<div class="hint">This team has done runs, so it can't be removed.</div>` : ""}`;
  const d = modal(`<h2>${su ? "Review sign-up" : t.__new ? "Add a team" : "Edit " + esc(t.name)}</h2>${su ? `<div class="hint" style="margin-bottom:8px">Sent ${esc(tm(su.submittedAt))} from the sign-up link. Check it and change anything you need, then approve or decline.${su.teamToken ? " They already have their team link from signing up: approving switches it on." : ""}</div>` : ""}
     ${teamGrid("et", t, veh)}
     <div class="field"><label>Agreed times (tick each day they're coming and set the times)</label>${slotRows("et", t)}</div>
     <div class="field"><label for="et-notes">Notes</label><input id="et-notes" type="text" maxlength="300" value="${esc(t.notes || "")}"></div>
     <div class="field"><label for="et-home">Preferred drop-off (their runs start here, work outwards and come back here to unload)</label><select id="et-home"><option value="">No preference: the first drop-off they use is remembered</option>${dropList().filter(p => p.id !== "hq").map(p => `<option value="${esc(p.id)}" ${p.id === t.homeDrop ? "selected" : ""}>${esc(p.name)}${p.active === false ? " (switched off)" : ""}</option>`).join("")}</select></div>
     <label style="display:${LG() ? "flex" : "none"};gap:6px;align-items:center;font-weight:600"><input type="checkbox" id="et-large" ${t.large ? "checked" : ""}> Can take large trees</label>
     <div class="row" style="justify-content:flex-end">${btns}`);
  d.firstElementChild.style.cssText = "max-height:92vh;overflow:auto;max-width:720px";
  const close = show(d, res, false), q = id => d.querySelector(id);
  q("#et-vehicle").addEventListener("change", e => { if (/Transit|trailer|Luton/i.test(e.target.value)) q("#et-large").checked = true; });
  d.addEventListener("click", async e => { e.stopPropagation(); const b = e.target.closest("[data-m]"); if (!b) return; if (b.dataset.m === "0") return close(false);
    if (b.dataset.m === "decl") { close(false); if (!await confirmBox("Decline sign-up?", `${su.name} won't be added as a team.`, "Decline")) return; if (await patch("signups/" + su.id, { status: "declined", doneAt: nowISO(), doneBy: me }, { status: "new" })) toast(`${su.name} declined`); return; }
    if (b.dataset.m === "del") { close(false); if (!await confirmBox("Remove team?", `${t.name} will be deleted, along with their team link.`, "Remove team")) return; try { await D.remove("teams/" + t.id); teams.delete(t.id); render(); toast("Team removed"); } catch (err) { fail(err); } return; }
    const name = q("#et-name").value.trim(), cap = parseInt(q("#et-cap").value, 10), contact = q("#et-contact").value.trim(), email = q("#et-email").value.trim(), vehicle = q("#et-vehicle").value;
    const phone = (p => { const x = p.replace(/[^\d+]/g, ""); return /^0\d{10}$/.test(x) ? x.slice(0, 5) + " " + x.slice(5) : p; })(q("#et-phone").value.trim());
    if (!name || !(cap >= 8 && cap <= 25)) { toast("Enter a team name and trees per load (8 to 25)"); return; }
    if (!contact || !phone || !vehicle) { toast("Enter the contact name, phone and vehicle"); return; }
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast("That email address doesn't look right"); return; }
    const slots = readSlots("et", d); if (!slots) return;
    b.disabled = true;
    const vals = { name: name.slice(0, 60), capacity: Math.min(cap, 60), contact: contact.slice(0, 80), phone: phone.slice(0, 30), email: email.slice(0, 120), vehicle, slots, notes: q("#et-notes").value.trim().slice(0, 300), large: q("#et-large").checked, members: readMembers("et", d), homeDrop: q("#et-home").value || null };
    if (su) { if (!await overMax(" Sign-ups waiting count towards the limit too.")) { b.disabled = false; return; }
      const id = "t" + Date.now().toString(36); const ok = await put("teams/" + id, { id, ...vals, signupId: su.id, ...(su.teamToken ? { teamToken: su.teamToken, teamTokenAt: nowISO() } : {}) });
      if (ok) { await patch("signups/" + su.id, { status: "added", teamId: id, doneAt: nowISO(), doneBy: me }); toast(su.teamToken ? `${vals.name} approved. Their sign-up link is now their team link.` : `${vals.name} approved and added`); close(true); } else b.disabled = false; return; }
    if (t.__new) { if (!await overMax()) { b.disabled = false; return; } const id = "t" + Date.now().toString(36); if (await put("teams/" + id, { id, ...vals })) { toast(`${vals.name} added`); close(true); } else b.disabled = false; return; }
    const ok = await patch("teams/" + t.id, vals);
    if (ok && name !== t.name) { for (const r of runs.values()) if (r.teamId === t.id && r.state === "out") await patch("runs/" + r.id, { team: name.slice(0, 60) }); }
    b.disabled = false; if (ok) close(true); });
  q("#et-name").focus(); }); }

/* ===== 14 Settings ===== */
let officeUsers = null, ouAt = 0, officeRole = null, roleAt = 0;
async function loadRole() { if (Date.now() - roleAt < 60000) return; roleAt = Date.now();
  const { data, error } = await D.sb.rpc("office_role"); if (error || !data) return; if (officeRole !== data.role) { officeRole = data.role; if (view.tab === "settings") render(); } }
async function loadOfficeUsers(force) { if (!force && Date.now() - ouAt < 60000) return; ouAt = Date.now();
  const { data, error } = await D.sb.rpc("office_users_list"); if (error || !data || !data.ok) return; officeUsers = data; if (view.tab === "settings") render(); }
const isBoss = () => officeRole === "owner" || officeRole === "deputy";
// why the Demo/Live switch is locked for this user (same rules as the database trigger), or ""
function modeLock() { const st = settings || {};
  if (isLive()) { if (st.collectionsStartedAt && officeRole !== "owner") return `Collections started ${tm(st.collectionsStartedAt)}: only Jon can switch back to Demo.`; if (!isBoss()) return "Only Jon or Hannah can switch back to Demo."; return ""; }
  if (!st.realStartedAt) return "Test data is still loaded. Jon clears it with Start Real Collection before anyone can go Live.";
  if (!isBoss()) return "Only Jon or Hannah can go Live."; return ""; }
function realStartBlock(dis) { const st = settings || {}, whoE = e => esc(String(e || "").replace(/@.*/, ""));
  const line = [st.realStartedAt ? `Test data cleared ${esc(tm(st.realStartedAt))}${st.realStartedBy ? " by " + whoE(st.realStartedBy) : ""}` : "<b>Test data still loaded</b>",
    st.liveAt && isLive() ? `Live since ${esc(tm(st.liveAt))}${st.liveBy ? " (" + whoE(st.liveBy) + ")" : ""}` : "",
    st.collectionsStartedAt ? `<b>Collections started ${esc(tm(st.collectionsStartedAt))}</b>` : ""].filter(Boolean).join(" · ");
  return `<div class="hint" style="margin-bottom:8px">${line}</div>${!st.realStartedAt && officeRole === "owner" ? `<div class="row" style="margin-bottom:10px"><button class="btn bad" data-realstart ${dis}>Start Real Collection: Clear Test Data</button></div>` : ""}`; }
function evCal(dis) { const y = +(view.evYear || EV_YEAR), first = new Date(Date.UTC(y, 0, 1)).getUTCDay(), pad = (first + 6) % 7;
  const cells = Array.from({ length: pad }, () => '<span></span>').concat(Array.from({ length: 31 }, (_, i) => { const d = `${y}-01-${String(i + 1).padStart(2, "0")}`;
    return `<label class="evd${EVENT_DAYS[d] ? " on" : ""}"><input type="checkbox" id="evd-${d}" data-evday="${d}" ${EVENT_DAYS[d] ? "checked" : ""} ${dis}><b>${i + 1}</b></label>`; }));
  return `<div class="row" style="align-items:center;gap:8px;margin-bottom:6px"><b>January</b><select id="ev-year" aria-label="Year" style="width:auto" ${dis}>${[y - 1, y, y + 1, y + 2].map(v => `<option ${v === y ? "selected" : ""}>${v}</option>`).join("")}</select></div>
   <div class="evcal">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(w => `<span class="evh">${w}</span>`).join("")}${cells.join("")}</div>`; }
function editDrop(p) { return new Promise(async res => { try { await loadPC(); } catch (e) { toast("Couldn't load the postcode list. Reload the page and try again."); return res(false); }
  const isNew = !p, hq = p && p.id === "hq"; p = p || { name: "", address: "", postcode: "", hours: "", notes: "", active: true };
  const d = modal(`<h2>${isNew ? "Add a drop-off point" : "Edit " + esc(p.name)}</h2>
   <div class="field"><label for="dp-name">Name</label><input id="dp-name" type="text" value="${esc(p.name)}" placeholder="e.g. Redditch yard"></div>
   <div class="row"><div class="field" style="flex:2 1 200px"><label for="dp-addr">Address</label><input id="dp-addr" type="text" value="${esc(p.address || "")}" ${hq ? "disabled" : ""}></div><div class="field" style="flex:1 1 110px"><label for="dp-pc">Postcode</label><input id="dp-pc" type="text" value="${esc(p.postcode || "")}" ${hq ? "disabled" : ""}></div></div>
   <div class="field"><label for="dp-hours">Opening times (optional)</label><input id="dp-hours" type="text" value="${esc(p.hours || "")}" placeholder="e.g. 9am to 4pm"></div>
   <div class="field"><label for="dp-notes">Notes for drivers (optional)</label><input id="dp-notes" type="text" value="${esc(p.notes || "")}" placeholder="e.g. Use the side gate"></div>
   ${hq ? '<div class="hint">HQ is always on and its address can\'t change.</div>' : ""}
   <div class="row" style="justify-content:flex-end"><button class="btn ghost" data-m="0">Cancel</button><button class="btn" data-m="1">Save</button></div>`);
  d.firstElementChild.style.maxWidth = "480px";
  const close = v => { d.remove(); res(v); };
  d.addEventListener("click", async e => { e.stopPropagation(); const b = e.target.closest("[data-m]"); if (!b) return; if (b.dataset.m === "0") return close(false);
    const q = id => d.querySelector(id).value.trim(), name = q("#dp-name").slice(0, 60);
    if (!name) { toast("Enter a name"); return; }
    let upd = { name, hours: q("#dp-hours").slice(0, 80), notes: q("#dp-notes").slice(0, 160) };
    if (!hq) { const address = q("#dp-addr").slice(0, 120), pc = normPC(q("#dp-pc")); if (!address || !pc) { toast("Enter the address and postcode"); return; }
      const g = geocode(pc); if (!g) { toast("That postcode wasn't found. Check it and try again."); return; }
      upd = { ...upd, address, postcode: pc, lat: g.lat, lon: g.lon }; }
    const cur = settings.dropPoints || []; let next;
    if (isNew) next = [...cur, { id: "p" + Date.now().toString(36), active: true, ...upd }];
    else if (hq) { const h = cur.find(x => x.id === "hq") || { id: "hq" }; next = [{ ...h, ...upd, id: "hq" }, ...cur.filter(x => x.id !== "hq")]; }
    else next = cur.map(x => x.id === p.id ? { ...x, ...upd } : x);
    b.disabled = true; const ok = await patch("settings/main", { dropPoints: next }); b.disabled = false; if (ok) close(true); });
  document.body.appendChild(d); d.querySelector("#dp-name").focus(); }); }
function renderSettings(main) {
  const dis = W_(), sub = ["plan"].includes(view.ssub) ? view.ssub : "set";
  const bar = `<div class="subtabs" role="tablist"><button data-ssub="set" aria-pressed="${sub === "set"}">Settings</button><button data-ssub="plan" aria-pressed="${sub === "plan"}">Planning figures</button></div>`;
  if (sub === "plan") { renderPlan(main, bar); return; }
  loadOfficeUsers(); loadRole();
  const oaN = [...stops.values()].filter(outArea).length, st = dropStats();
  main.innerHTML = bar + `<div class="card" style="margin-bottom:10px"><h2>Backup run sheets</h2><div class="hint">If the app stops working on a collection day, hand teams paper sheets instead. This makes a PDF of every address still waiting: 10 collections a page, in driving order, grouped by drop-off. <b>Save a fresh copy the evening before each collection day</b> (if the system is down you can't make one). Choose <b>Save as PDF</b> in the print window.</div>
   <div class="row" style="margin-top:8px;align-items:center"><button class="btn" data-backup="1">Make backup sheets (PDF)</button><span class="hint">${(() => { const n = backupTodo().length; return `${n} address${n === 1 ? "" : "es"} waiting · about ${Math.ceil(n / 10)} pages`; })()}</span></div></div>
  <div class="card"><h2>Collection days &amp; mode</h2>
   ${realStartBlock(dis)}
   <div class="row" style="align-items:center;gap:14px;margin-bottom:6px"><label class="tgl" aria-label="Mode: Demo or Live"><b style="${isLive() ? "color:var(--muted);opacity:.5" : "color:#1e7a4c"}">Demo</b><input type="checkbox" data-modetoggle ${isLive() ? "checked" : ""} ${dis || modeLock() ? "disabled" : ""}><span class="tgl-s" aria-hidden="true"></span><b style="${isLive() ? "background:var(--yellow);color:#1d2a26;padding:2px 10px;border-radius:8px" : "color:var(--muted);opacity:.5"}">Live</b></label><label style="display:flex;gap:6px;align-items:center;font-weight:600${isLive() ? ";opacity:.45" : ""}" title="${isLive() ? "Live always enforces team hours" : "Untick to test the hours rule, early-start requests and approvals"}"><input type="checkbox" data-demoany ${isLive() ? "checked disabled" : (settings.demoAnyTime === false ? "" : "checked")} ${isLive() ? "" : dis}> Allow out-of-hours starts <span class="hint" style="font-weight:400">(Demo mode only)</span></label></div>${modeLock() ? `<div class="hint" style="margin:-2px 0 8px;color:var(--bad)">${esc(modeLock())}</div>` : ""}
   <div class="hint" style="margin-bottom:10px;padding-bottom:10px;border-bottom:1px solid var(--line)"><b>Demo:</b> practice data, customer emails come to you, and teams can start runs at any time (untick <b>Allow out-of-hours starts</b> to test the hours rule and early-start approvals). <b>Live:</b> customer emails go to customers, and teams can only start a run on a collection day, from 15 minutes before their agreed time to the end of it, unless you approve an early start (Needs attention). A run that's already going can always be finished.</div>
   <div class="hint" style="margin-bottom:6px">Tick up to 7 days in January, e.g. Thursday to Tuesday plus a Thursday mop-up. Teams give their times for each ticked day; emails, the sign-up page and the team page all use these dates.</div>
   ${evCal(dis)}
   <div class="row" style="margin-top:8px;align-items:center"><button class="btn" data-saveev ${dis}>Save days</button><span class="hint">Now: <b>${esc(evRange(true))} ${EV_YEAR}</b></span></div></div>
  <div class="card" style="margin-top:10px"><h2>Load planning</h2>
   <div class="hint" style="margin-bottom:8px">When a team starts a run, this much of their expected load is planned as one route. After that they're given the next nearest tree on the way back, one at a time, until they tap <b>Van full</b>. Planning less means fewer jobs put back on the list when a van fills early. Each team's expected load is learned from their earlier runs.</div>
   <div class="row"><div class="field" style="flex:0 1 220px"><label for="plan-pct">Plan ahead (% of expected load)</label><input id="plan-pct" type="number" min="50" max="120" step="5" value="${planPct()}"></div><button class="btn" data-saveplanpct ${dis}>Save</button></div>
   <label style="display:flex;gap:8px;align-items:flex-start;font-weight:600;margin-top:10px"><input type="checkbox" data-largeon ${LG() ? "checked" : ""} ${dis} style="margin-top:3px"><span>Use large-tree matching<br><span class="hint" style="font-weight:400">When on, trees marked large only go to teams that can take them, and large-tree labels and buttons show. When off, any team can be sent to any tree; large-tree details are still recorded, just hidden.</span></span></label></div>
  <div class="card" style="margin-top:10px"><h2>Spread teams out</h2>
   <div class="hint" style="margin-bottom:8px">Each team run starts a random distance from where the team sets off (usually its drop-off), between these two distances, and in a direction no other team is working. Max 0 switches it off.</div>
   <div class="row"><div class="field" style="flex:0 1 200px"><label for="sp-min">Minimum distance (miles)</label><input id="sp-min" type="number" min="0" max="5" step="0.1" inputmode="decimal" value="${SPREAD().min}" ${dis}></div>
   <div class="field" style="flex:0 1 200px"><label for="sp-max">Maximum distance (miles)</label><input id="sp-max" type="number" min="0" max="5" step="0.1" inputmode="decimal" value="${SPREAD().max}" ${dis}></div><button class="btn" data-savespread ${dis}>Save</button></div></div>
  <div class="card" style="margin-top:10px"><h2>Click-through checks</h2>
   <div class="hint" style="margin-bottom:8px">Stops a team tapping through jobs without collecting them. A job marked too soon after the last one is refused ("slow down"). A run that collects trees faster than the minimum run time <b>pauses the team</b> and shows under Needs attention for the office to check. Always switched on when you go Live.</div>
   <label style="display:flex;gap:8px;align-items:center;font-weight:600;margin-bottom:8px"><input type="checkbox" id="g-on" ${GUARD().on ? "checked" : ""} ${dis}> Checks on</label>
   <div class="row"><div class="field" style="flex:0 1 220px"><label for="g-job">Minimum time between jobs (minutes)</label><input id="g-job" type="number" min="0" max="10" step="0.5" inputmode="decimal" value="${GUARD().job}" ${dis}></div>
   <div class="field" style="flex:0 1 220px"><label for="g-run">Minimum time for a run (minutes)</label><input id="g-run" type="number" min="0" max="180" step="1" value="${GUARD().run}" ${dis}></div><button class="btn" data-saveguard ${dis}>Save</button></div></div>
  <div class="card" style="margin-top:10px"><h2>Team limit</h2>
   <div class="hint" style="margin-bottom:8px">Most teams allowed, counting approved teams and sign-ups waiting. When it's reached the sign-up page says you have all the teams you need. Teams so far: <b>${teams.size}${newSignups().length ? ` + ${newSignups().length} waiting` : ""} of ${MAX_TEAMS()}</b>.</div>
   <div class="row" style="align-items:flex-end"><div class="field" style="flex:0 1 140px"><label for="su-max">Team limit</label><input id="su-max" type="number" min="1" max="200" value="${MAX_TEAMS()}"></div><button class="btn" data-sumax ${dis}>Save</button></div></div>
  <div class="card" style="margin-top:10px"><h2>Office mobile</h2>
   <div class="row"><div class="field" style="flex:1 1 200px"><label for="office-phone">Shown to drivers on their phone and in emails</label><input id="office-phone" type="text" inputmode="tel" placeholder="e.g. 07700 900000" value="${esc(officeNo())}"></div><button class="btn" data-saveoffice ${dis}>Save</button></div></div>
  <div class="card" style="margin-top:10px"><h2>Collection area</h2>
   <div class="hint" style="margin-bottom:8px">An address costs a team time because it's far from the <b>next booking</b>, not because it's far from a drop-off. So: everything near any drop-off point is collected; further out, an address is collected if another booking is close by; isolated ones go to <b>Needs attention › Out of area</b>, where the office can <b>Authorise collection</b> (up to ${AUTH_KM} km) or refund.</div>
   <div class="row"><div class="field" style="flex:1 1 150px"><label for="area-core">Always collect within (km of any drop-off)</label><input id="area-core" type="number" min="2" max="30" step="0.5" value="${AREA.core}"></div>
    <div class="field" style="flex:1 1 150px"><label for="area-link">Further out, collect if another booking is within (km)</label><input id="area-link" type="number" min="0.5" max="10" step="0.5" value="${AREA.link}"></div>
    <div class="field" style="flex:1 1 150px"><label for="area-max">Never beyond (km of the nearest drop-off)</label><input id="area-max" type="number" min="5" max="40" step="0.5" value="${AREA.max}"></div>
    <button class="btn" data-savearea ${dis}>Save</button></div>
   <div class="hint">Now: <b>${oaN}</b> address${oaN === 1 ? "" : "es"} out of area. About ${Math.round(AREA.core / 1.609)}, ${Math.round(AREA.link / 1.609 * 10) / 10} and ${Math.round(AREA.max / 1.609)} miles.</div></div>
  <div class="card" style="margin-top:10px"><h2>Office users</h2><div class="hint">People who can sign in to this page. They sign in with their email address and get a link by email. Jon Till's account can't be removed.</div>
   ${officeUsers === null ? '<div class="hint" style="margin-top:8px">Loading…</div>' : `<div class="list" style="margin-top:8px">${officeUsers.users.map(u => `<div class="row" style="align-items:center;justify-content:space-between;border-bottom:1px solid var(--line);padding:6px 0"><span><b>${esc(u)}</b>${u === officeUsers.owner ? ' <span class="chip done">Owner</span>' : ""}${u === (me || "").toLowerCase() ? ' <span class="chip grey">You</span>' : ""}</span>${u === officeUsers.owner || u === (me || "").toLowerCase() ? "" : `<button class="btn ghost" data-rmuser="${esc(u)}" ${dis} style="color:var(--bad);border-color:var(--bad)">Remove</button>`}</div>`).join("")}</div>`}
   <div class="row" style="margin-top:8px"><div class="field" style="flex:1 1 220px"><label for="new-user">Add an office user</label><input id="new-user" type="email" placeholder="name@example.com" autocomplete="off"></div><button class="btn" data-adduser ${dis}>Add</button></div></div>
  <div class="card" style="margin-top:10px"><h2>Drop-off points</h2><div class="hint">When a team taps Van full or Returning to unload, they're sent to the nearest switched-on point. They can change it on their phone if it's shut or full. The main drop-off is used when a team's position isn't known.</div>
   <div class="list" style="margin-top:8px">${dropList().map(p => { const o = st[p.id] || { today: 0, all: 0 }, main1 = p.id === "hq" || p.id === mainDropId();
     return `<div class="miss"><div class="top"><b>${esc(p.name)}</b>${main1 ? '<span class="chip done">Main drop-off</span>' : p.active === false ? '<span class="chip grey">Switched off</span>' : '<span class="chip done">On</span>'}</div><div>${esc(p.address || "")}${p.postcode ? ", " + esc(p.postcode) : ""}</div>${p.hours || p.notes ? `<div class="hint">${esc([p.hours, p.notes].filter(Boolean).join(" · "))}</div>` : ""}<div class="hint">Trees unloaded: <b>${o.today}</b> today · <b>${o.all}</b> this collection</div><div class="steps"><button class="btn ghost" data-editdrop="${esc(p.id)}" ${dis}>Edit</button>${main1 ? "" : `<button class="btn ghost" data-maindrop="${esc(p.id)}" ${dis}>Make main</button><button class="btn ghost" data-togdrop="${esc(p.id)}" ${dis}>${p.active === false ? "Switch on" : "Switch off"}</button><button class="btn ghost" data-deldrop="${esc(p.id)}" ${dis} style="color:var(--bad);border-color:var(--bad)">Remove</button>`}</div></div>`; }).join("")}</div>
   <div class="row" style="margin-top:8px"><button class="btn" data-adddrop ${dis}>Add a drop-off point</button></div></div>`; }

// ---- Settings › Planning figures ----
const PLAN_ROWS = [
  ["teams", "Teams on the road", 16, "teams", "teams"], ["days", "Collection days", 3, "days", "days"], ["hours", "Hours each team works a day", 6, "h", "hours"],
  ["perStop", "Minutes loading at each address", 3, "min", ""], ["perExtra", "Extra minutes for each extra tree", 1, "min", ""],
  ["between", "Minutes from one collection to the next (drive + load)", 7, "min", "between"], ["perLoad", "Trees per load", 10, "trees", "perLoad"],
  ["back", "Minutes driving back to unload", 12, "min", "back"], ["unload", "Minutes to unload", 30, "min", "unload"], ["lunch", "Minutes for lunch", 30, "min", ""],
  ["missRate", "% of addresses with no tree out", 2, "%", "missRate"], ["rebook", "% of misses rebooked", 50, "%", "rebook"], ["rate", "Trees per team per hour", 6.2, "trees", "rate"]];
function planVal(k) { const p = settings.plan || {}, r = PLAN_ROWS.find(x => x[0] === k); return p[k] != null && p[k] !== "" ? +p[k] : r[2]; }
// figures measured from this year's runs on the collection days (test runs on other days are ignored)
function planActuals() {
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null, mins = (a, b) => (new Date(b) - new Date(a)) / 60000;
  const ev = Object.values(EVENT_DAYS), all = [...stops.values()], rs = [...runs.values()].filter(r => r.sentAt && ev.includes(new Date(r.sentAt).toLocaleDateString("en-CA")));
  const byRun = {}; for (const s of all) if (s.run && s.status === "Collected") (byRun[s.run] = byRun[s.run] || []).push(s);
  const between = [], perLoad = [], back = [], unload = [], day = {}, per = {};
  const T = r => { const id = r.teamId || r.team; return per[id] || (per[id] = { name: (teams.get(r.teamId) || {}).name || r.team || id, loads: 0, trees: 0, gaps: [], unl: [], hrs: 0, days: 0, miss: 0 }); };
  for (const r of rs) { const got_ = byRun[r.id] || [], c = got_.filter(s => s.collectedAt).map(s => new Date(s.collectedAt)).sort((a, b) => a - b), tr = got_.reduce((a, s) => a + s.trees, 0);
    for (let i = 1; i < c.length; i++) { const m = (c[i] - c[i - 1]) / 60000; if (m > 0 && m < 60) { between.push(m); T(r).gaps.push(m); } }
    if ((r.unloadedAt || r.arrivedAt) && tr) { perLoad.push(tr); T(r).loads++; }
    T(r).trees += tr;
    if (r.returningAt && r.arrivedAt) { const m = mins(r.returningAt, r.arrivedAt); if (m > 0 && m < 120) back.push(m); }
    if (r.arrivedAt && r.unloadedAt) { const m = mins(r.arrivedAt, r.unloadedAt); if (m > 0 && m < 180) { unload.push(m); T(r).unl.push(m); } }
    const k = (r.teamId || r.team) + "|" + new Date(r.sentAt).toDateString(), end = [r.unloadedAt, r.doneAt, r.arrivedAt, ...c.map(x => x.toISOString())].filter(Boolean).map(x => new Date(x)).sort((a, b) => b - a)[0] || new Date(r.sentAt);
    const o = day[k] || (day[k] = { a: new Date(r.sentAt), b: end, trees: 0, tid: r.teamId || r.team }); if (new Date(r.sentAt) < o.a) o.a = new Date(r.sentAt); if (end > o.b) o.b = end; o.trees += tr; }
  for (const s of all) if (s.attempts && s.missRun != null) { const r = rs.find(x => x.n === s.missRun); if (r) T(r).miss += s.attempts; }
  const td = Object.values(day).filter(o => o.b > o.a); for (const o of td) { const p = per[o.tid]; if (p) { p.hrs += (o.b - o.a) / 3600000; p.days++; } }
  const hrs = td.map(o => (o.b - o.a) / 3600000), th = hrs.reduce((a, b) => a + b, 0), tt = td.reduce((a, o) => a + o.trees, 0);
  const coll = all.filter(s => s.status === "Collected").length, misses = all.reduce((a, s) => a + (s.attempts || 0), 0), reb = all.filter(s => s.rebooked === true).length;
  const teamsUsed = new Set(rs.map(r => r.teamId || r.team)).size, daysUsed = new Set(rs.map(r => new Date(r.sentAt).toDateString())).size;
  const out = { teams: [teamsUsed || null, teamsUsed], days: [daysUsed || null, daysUsed], hours: [avg(hrs), hrs.length], between: [avg(between), between.length], perLoad: [avg(perLoad), perLoad.length], back: [avg(back), back.length], unload: [avg(unload), unload.length],
    missRate: [rs.length && coll + misses ? 100 * misses / (coll + misses) : null, rs.length ? coll + misses : 0], rebook: [rs.length && misses ? 100 * reb / misses : null, rs.length ? misses : 0], rate: [th ? tt / th : null, td.length] };
  const yr = rs.length ? Math.max(...rs.map(r => new Date(r.sentAt).getFullYear())) : null, r1 = v => v == null ? null : Math.round(v * 10) / 10;
  const teamRows = Object.entries(per).map(([id, p]) => ({ id, name: p.name, days: p.days, hrs: r1(p.hrs), loads: p.loads, trees: p.trees, rate: p.hrs ? r1(p.trees / p.hrs) : null, between: r1(avg(p.gaps)), perLoad: p.loads ? r1(p.trees / p.loads) : null, unload: r1(avg(p.unl)), miss: p.miss })).sort((a, b) => (b.rate || 0) - (a.rate || 0));
  return { out, yr, teamRows, booked: all.filter(s => s.status !== "Closed").reduce((a, s) => a + (s.trees || 1), 0), collected: all.reduce((a, s) => a + (s.status === "Collected" ? s.trees : 0), 0) }; }
let planSavedAt = 0;
// keep this year's measured figures under the year (at most every 10 minutes) so next year's plan starts from them
function planAutosave(A) { if (!canWrite || !A.yr || Date.now() - planSavedAt < 600000) return; const snap = {}; for (const [k, [v, n]] of Object.entries(A.out)) if (v != null) snap[k] = { v: Math.round(v * 10) / 10, n };
  if (!Object.keys(snap).length) return; const h = settings.planHistory || {}, prev = JSON.stringify([(h[A.yr] || {}).figs || {}, (h[A.yr] || {}).teams || []]);
  planSavedAt = Date.now(); if (prev === JSON.stringify([snap, A.teamRows])) return;
  patch("settings/main", { planHistory: { ...h, [A.yr]: { figs: snap, teams: A.teamRows, trees: A.collected, booked: A.booked, savedAt: nowISO() } } }); }
function renderPlan(main, bar) {
  const dirty = {}; document.querySelectorAll("input.pf[data-dirty]").forEach(i => dirty[i.dataset.pk] = i.value);
  const dis = W_(), A = planActuals(), H = settings.planHistory || {}, yrs = Object.keys(H).sort().slice(-3), f1 = v => v == null ? "–" : (Math.round(v * 10) / 10).toString();
  planAutosave(A);
  const live = A.out.rate[1] >= 10 && A.out.rate[0] > 1, rate = live ? A.out.rate[0] : planVal("rate"), need = Math.ceil(A.booked / (rate * planVal("hours") * planVal("days")));
  main.innerHTML = bar + `<div class="card"><h2>Planning figures</h2><div class="hint">The <b>Plan</b> column is what we expect; change it and tap Save. The <b>This year</b> column is worked out from the app as teams collect, and is saved under the year so next year's plan can start from real figures. It only counts runs on the collection days (${esc(evDayList())}), so test runs are ignored. A dash means not measured yet.</div>
   <div class="tally" style="grid-template-columns:repeat(3,1fr);margin-top:10px"><div class="tile"><span>Trees booked</span><b>${A.booked}</b><small>${A.collected} collected</small></div><div class="tile"><span>Trees / team / hour</span><b>${f1(rate)}</b><small>${live ? "this year" : "plan"}</small></div><div class="tile"><span>Teams needed</span><b>${need}</b><small>${planVal("days")} days of ${planVal("hours")} hours</small></div></div>
   <div class="tw" style="margin-top:10px"><table><thead><tr><th>Figure</th><th>Plan</th><th>This year</th>${yrs.map(y => `<th>${esc(y)}</th>`).join("")}</tr></thead><tbody>
   ${PLAN_ROWS.map(([k, l, def, u, act]) => { const a = act ? A.out[act] : null; return `<tr><td>${esc(l)}</td><td style="white-space:nowrap"><input class="pf" id="pf-${k}" data-pk="${k}" ${k in dirty ? "data-dirty" : ""} type="number" step="any" min="0" value="${esc(String(k in dirty ? dirty[k] : planVal(k)))}" aria-label="${esc(l)}, plan" style="width:5.5em" ${dis}> ${u}</td><td>${act ? (a && a[0] != null ? `<b>${f1(a[0])}</b> <span class="hint">(${a[1]})</span>` : "–") : '<span class="hint">not measured</span>'}</td>${yrs.map(y => { const v = ((H[y] || {}).figs || {})[k]; return `<td>${v ? f1(v.v) : "–"}</td>`; }).join("")}</tr>`; }).join("")}
   </tbody></table></div>
   <h3>Each team this year</h3>${A.teamRows.length ? `<div class="tw"><table><thead><tr><th>Team</th><th>Days</th><th>Hours</th><th>Loads</th><th>Trees</th><th>Trees / hour</th><th>Min between collections</th><th>Trees / load</th><th>Min to unload</th><th>Misses</th></tr></thead><tbody>${A.teamRows.map(t => `<tr><td>${esc(t.name)}</td><td>${t.days}</td><td>${f1(t.hrs)}</td><td>${t.loads}</td><td>${t.trees}</td><td><b>${f1(t.rate)}</b></td><td>${f1(t.between)}</td><td>${f1(t.perLoad)}</td><td>${f1(t.unload)}</td><td>${t.miss}</td></tr>`).join("")}</tbody></table></div>` : `<div class="hint">Fills in once teams start collecting on the collection days.</div>`}
   ${yrs.filter(y => (H[y].teams || []).length).map(y => `<details class="hq" style="margin-top:8px"><summary>Each team in ${esc(y)}</summary><div class="tw"><table><thead><tr><th>Team</th><th>Hours</th><th>Trees</th><th>Trees / hour</th><th>Trees / load</th><th>Min to unload</th></tr></thead><tbody>${H[y].teams.map(t => `<tr><td>${esc(t.name)}</td><td>${f1(t.hrs)}</td><td>${t.trees}</td><td>${f1(t.rate)}</td><td>${f1(t.perLoad)}</td><td>${f1(t.unload)}</td></tr>`).join("")}</tbody></table></div></details>`).join("")}
   <div class="row" style="margin-top:10px"><button class="btn" data-saveplan ${dis}>Save plan</button><button class="btn ghost" data-planreset ${dis}>Back to defaults</button></div>
   <div class="hint" style="margin-top:8px">Numbers in brackets are how many runs, stops or team-days the figure comes from. Defaults come from the October 2026 test simulation (979 addresses, 1,019 trees).</div></div>`;
  main.querySelectorAll("input.pf").forEach(i => i.addEventListener("input", () => i.dataset.dirty = "1")); }

/* ===== 15 Help ===== */
const HELP = [
  ["Before the collection", [
    ["Send each team its link", "Teams tab, <b>Create links</b> (once), then <b>Copy Link</b> on each team row and send it to the contact by text or email. The link works on every collection day. Teams tap <b>Let's go get some trees!</b> and get one collection at a time."],
    ["Set the office mobile", "Settings tab, <b>Office mobile</b>, Save. Drivers see it on their <b>Call office</b> button and in emails."],
    ["Add or change a drop-off point", "Settings tab, <b>Drop-off points</b>. <b>Add a drop-off point</b> needs a name, address and postcode. The main drop-off (Primrose HQ) is used when a team's position isn't known; tap <b>Make main</b> on another point to change it. <b>Switch off</b> a point that's shut or full."],
    ["Add a team", "Teams tab, <b>Add a team</b>. Name, start trees per load, contact, phone and vehicle are needed. The app plans each load for that many trees, then learns the real figure from the team's full loads. Add up to two more team members and their phones if you want. Tick <b>Can take large trees</b> for a van, trailer or Luton."],
    ["Let someone else use this page", "Settings tab, <b>Office users</b>. Type their email and tap <b>Add</b>; they sign in with that email. <b>Remove</b> stops them signing in. Jon Till's account can't be removed."],
    ["Check how many teams we need", "Settings tab, <b>Planning figures</b>. Change the plan figures and tap Save; <b>Teams needed</b> updates. During the collection the <b>This year</b> column fills in from the app and is saved under the year for next time."]]],
  ["During the collection", [
    ["See where every team is", "<b>Teams Status</b>: On road, Returning to unload, Unloading, and Not on a run / logged off (every team with nothing on the road, when it logged off, and completed runs underneath). <b>Map</b> shows teams on the road and the jobs they're holding."],
    ["A team gave up or missed a step", "Open the run on Teams Status. <b>Move this run on</b>: <b>Abandoned</b> puts unmarked stops back on the list for another team; or move it to Unloading, Completed or Logged off."],
    ["Stop a team getting new jobs", "Teams tab, <b>Pause Jobs</b> on the team. It turns red (<b>Resume Jobs</b>) until you tap it again."],
    ["A team has no smartphone, or it's a mop-up day", "Addresses tab, <b>Build a manual run</b>. Pick the team, <b>Build run</b>, then <b>Send run &amp; copy driver link</b>. Paste the link into a text; it is also emailed to the team."],
    ["Late booking or phone booking", "Addresses tab, <b>Add a collection</b>. Tick Large tree if it needs a bigger vehicle."]]],
  ["Missed trees and problems", [
    ["A tree was missed", "<b>Needs attention</b>: <b>Email customer</b>, send it, tap <b>I've sent it</b>. When they reply, tap <b>Customer replied</b>, then <b>Rebook</b>. Each address gets one rebook."],
    ["Can't find address", "The card shows the driver's note (and photo if taken). Phone the customer, <b>Edit address</b>, then <b>Authorise collection</b> to send a team back."],
    ["Take an address off the collection", "<b>Remove from collection</b> on its card. Add a note if you want; no email is sent. It moves to Closed."],
    ["Bring a closed address back", "In the Closed list, <b>Authorise collection</b> (with a note) puts it back on the to-do list as a 2nd visit. <b>Edit address</b> fixes typos."],
    ["Address is out of area", "Needs attention, Out of area: <b>Authorise collection</b> (up to 35 km), <b>Edit address</b> if it's a typo, or <b>Email</b> them about a refund."]]],
  ["Troubleshooting", [
    ["A team link shows the wrong team or old screen", "Ask them to close the tab and open the link again. If it keeps happening, <b>Reset Link</b> on the Teams tab and send the new one."],
    ["Team link stuck on Loading", "Usually poor signal; the page shows <b>Try again</b>. Move to better signal."],
    ["Team sent to a drop-off point that's shut", "They tap <b>Change drop-off</b> on their phone. Their next runs use the new one too. Switch the shut point off in Settings."],
    ["Sign-in email hasn't arrived", "Check junk for noreply@mail.app.supabase.io. Only a few sign-in emails go out per hour; wait and try again."],
    ["Someone else changed it first", "If the page says <b>That item has just changed</b>, a team phone or another office user got there first. Have another look at the card and try again."],
    ["Still stuck", "Call Jon Till."]]]];
function renderHelp(main, force) {
  if (!force && $("#help-q")) return;
  const q = ($("#help-q")?.value || "").trim().toLowerCase(), plain = h => h.replace(/<[^>]+>/g, "").toLowerCase();
  const secs = HELP.map(([h, items]) => [h, items.filter(([t, b]) => !q || plain(t + " " + b).includes(q))]).filter(([, i]) => i.length);
  main.innerHTML = `<div class="card"><h2>Help</h2><div class="hint">Quick answers for the office. Tap a question to open it.</div><div class="field" style="margin-top:8px"><input id="help-q" type="search" placeholder="Search help, e.g. missed, drop-off, link" value="${esc(q)}"></div></div>
  ${secs.length ? secs.map(([h, items]) => `<h3>${esc(h)}</h3>${items.map(([t, b]) => `<details class="hq"${q ? " open" : ""}><summary>${esc(t)}</summary><div>${b}</div></details>`).join("")}`).join("") : `<div class="empty">Nothing matches. Try another word.</div>`}`;
  const inp = $("#help-q"); inp.addEventListener("input", () => { const pos = inp.selectionStart; renderHelp(main, true); const n = $("#help-q"); n.focus(); n.setSelectionRange(pos, pos); }, { once: true }); }

/* ===== 16 actions ===== */
const S = ref => stops.get(+ref), P = s => "stops/" + sid(s.ref);
// stop action with a note pop-up; patch only if the stop is still as the office saw it
async function stopNote(s, title, text, ok, ph, data) { const n = await noteBox(title, text, ok, ph); if (n === null) return false; return await patch(P(s), typeof data === "function" ? data(n) : { ...data, closedNote: n }, { status: s.status }); }
const where = s => `${s.name}, ${short(s.address)}, ${s.postcode}`;
// back on the list after a close or refund; out-of-area ones are authorised at the same time (refused over 35 km)
function reopenData(s, n, extra) { const now = nowISO(), far = s.lat != null && !areaOK(s, s.ref);
  return { status: "", run: null, rebooked: true, rebookedAt: now, reopenedAt: now, reopenedBy: me || "", reopenNote: n, closedReason: null, closedAt: null, finalEmailAt: null, ...(extra || {}), ...(far ? { oaAuth: true, oaAuthBy: me || "", oaAuthAt: now } : {}) }; }
const tooFar = s => s.lat != null && !areaOK(s, s.ref) && dropKm(s) > AUTH_KM;
async function emailMany(b, list, kind, field) {
  if (!list.length) { toast("No one to email"); return; }
  let n = 0; for (const s of list) { b.textContent = `Email ${n + 1} of ${list.length}…`; if (!await sendCustomerEmail(s, kind)) break; await patch(P(s), { [field]: nowISO() }); n++; }
  toast(`${n} email${n === 1 ? "" : "s"} done${n < list.length ? ` · ${list.length - n} still to email` : ""}`); render(); }

const ACT = {
  async backup() { const w = window.open("", "_blank"); if (!w) { toast("Allow pop-ups for this page, then try again"); return; } w.document.write("<p style='font:14px Arial'>Making backup sheets…</p>"); await backupSheets(w); },
  // ---- office runs ----
  async build() { const teamId = $("#team-sel")?.value || preview?.teamId, t = teams.get(teamId); if (!t) { toast("Choose a team first"); return; }
    const cap = Math.max(1, Math.min(60, parseInt($("#cap")?.value, 10) || t.capacity));
    const r = await call("office_run_preview", { p_team: teamId, p_cap: cap }); if (!r || r.error) { if (r) toast("Couldn't build a run. Try again."); return; }
    preview = { teamId, capacity: r.capacity, refs: r.refs || [] }; render(); },
  async pvpick() { const teamId = $("#team-sel")?.value, t = teams.get(teamId); if (!t) { toast("Choose a team first"); return; }
    preview = { teamId, capacity: Math.max(1, Math.min(60, parseInt($("#cap")?.value, 10) || t.capacity)), refs: [] }; view.pvq = ""; render(); $("#pv-q")?.focus(); },
  async pvadd(b, d) { if (!preview) return; const ref = +d.pvadd; if (!preview.refs.includes(ref)) preview.refs.push(ref); render(); },
  async pvdel(b, d) { if (!preview) return; preview.refs = preview.refs.filter(r => r !== +d.pvdel); render(); },
  async pvfill() { return pvServer(true); },
  async pvorder() { return pvServer(false); },
  async cancelpv() { preview = null; render(); },
  async send() { const t = teams.get(preview?.teamId); if (!t || !preview.refs.length) return;
    const r = await call("office_run_send", { p_team: t.id, p_cap: preview.capacity, p_refs: preview.refs }); if (!r) return;
    if (r.error) { if (r.error === "taken") { await pvServer(false); toast("Some of these addresses went to another team or were collected, so they've come off. Check the run and send again."); return; } toast(r.error === "team_busy" ? `${t.name} already has a run out` : "Couldn't send the run. Try again."); return; }
    const run = { id: r.id, n: r.n, token: r.token, teamId: t.id, team: t.name, refs: preview.refs, trees: r.trees, state: "out" };
    runs.set(r.id, { ...run, sentAt: nowISO() }); for (const ref of preview.refs) { const x = stops.get(ref); if (x) { x.status = "out"; x.run = r.id; } }
    const ok = await copyText(driverLink(run));
    preview = null; toast(ok ? `Run ${r.n} sent · driver link copied` : `Run ${r.n} sent`);
    view = { tab: "runs", run: r.id }; save(); render(); window.scrollTo(0, 0);
    if (t.email) emailRun(runs.get(r.id)).then(em => { if (em) toast(`Run ${r.n} emailed to ${t.email}`); }); return r.id; },
  async sendprint() { const w = window.open("", "_blank"); if (!w) { toast("Allow pop-ups for this page, then try again"); return; } w.document.write("<p style='font:14px Arial'>Making the run sheet…</p>");
    const id = await ACT.send(); if (!id) { w.close(); return; } await runSheet(w, runs.get(id)); },
  async runsheet(b, d) { const r = runs.get(d.runsheet); if (!r) return; const w = window.open("", "_blank"); if (!w) { toast("Allow pop-ups for this page, then try again"); return; } w.document.write("<p style='font:14px Arial'>Making the run sheet…</p>"); await runSheet(w, r); },
  async emailrun(b, d) { const r = runs.get(d.emailrun); b.textContent = "Sending…"; if (await emailRun(r)) toast(`Driver link emailed for run ${r.n}`); render(); },
  async copydl(b, d) { const ok = await copyText(driverLink(runs.get(d.copydl))); toast(ok ? "Driver link copied" : "Couldn't copy"); },
  async ref(b, d) { if (d.v !== "Missed") return;   // Missed button on a run's stop: mark missed, or undo
    const r = await call("office_stop_miss", { p_ref: +d.ref, p_run: d.rid, p_from: d.from || null }); if (!r) return;
    if (r.error) { toast("That stop has just changed. Have another look and try again."); return; } },
  async stage(b, d) { const r = runs.get(d.rid); if (!r) return; let note = null;
    if (d.stage === "abandon") { const todo = runStops(r).filter(x => x.status === "out" && x.run === r.id), gotT = runStops(r).filter(x => x.status === "Collected" && x.run === r.id).reduce((a, x) => a + x.trees, 0);
      note = await noteBox(`Run ${r.n} abandoned?`, `${r.team}: ${todo.length} unmarked stop${todo.length === 1 ? "" : "s"} go back on the list for another team. Stops already marked stay as they are (${gotT} tree${gotT === 1 ? "" : "s"} collected). The run moves to Returning to unload.`, "Put stops back", "e.g. Van broke down");
      if (note === null) return; }
    else { const lab = { arrived: "Unloading", unloaded: "Completed Runs", off: "Logged off" }[d.stage];
      if (!await confirmBox(`Move run ${r.n} to ${lab}?`, `${r.team}. Use this if the team didn't tap through the steps themselves.`, "Move")) return; }
    const res = await call("office_run_stage", { p_run: r.id, p_stage: d.stage, p_note: note }); if (!res) return;
    if (res.error) { toast("That run has just changed. Have another look and try again."); return; }
    toast(d.stage === "abandon" ? `Run ${r.n}: ${res.back} stop${res.back === 1 ? "" : "s"} back on the list` : `Run ${r.n} moved to ${{ arrived: "Unloading", unloaded: "Completed Runs", off: "Logged off" }[d.stage]}`); },
  async return(b, d) { const r = runs.get(d.return), todo = runStops(r).filter(s => s.status === "out" && s.run === r.id), miss = runStops(r).filter(s => s.status === "Missed" && s.run === r.id);
    if (!await confirmBox(`Complete run ${r.n}?`, `${r.team}: ${todo.length} stop${todo.length === 1 ? "" : "s"} (${todo.reduce((a, s) => a + s.trees, 0)} trees) will be marked collected${miss.length ? ` and ${miss.length} stay missed` : ""}.`, "Complete run")) return;
    b.disabled = true; b.textContent = "Completing…";
    const res = await call("office_run_complete", { p_run: r.id }); if (!res) { render(); return; }
    toast(res.error ? "That run has just changed. Have another look and try again." : `Run ${r.n} complete · ${res.collected} collected`); },
  // ---- missed trees and customers ----
  async replied(b, d) { const s = S(d.replied); if (await patch(P(s), { replyAt: nowISO(), replyBy: me || "" }, { status: "Missed" })) toast(`${s.name} marked as replied. Tap Rebook to send a team again.`); },
  async email(b, d) { const s = S(d.email); if (await sendCustomerEmail(s, "missed")) { await patch(P(s), { missedEmailAt: nowISO() }); toast(`Emailed ${s.name}`); } },
  async emailall(b) { await emailMany(b, [...stops.values()].filter(s => s.status === "Missed" && s.attempts === 1 && !s.missedEmailAt && s.email), "missed", "missedEmailAt"); },
  async oaemail(b, d) { const s = S(d.oaemail); if (await sendCustomerEmail(s, "outarea")) { await patch(P(s), { oaEmailAt: nowISO() }); toast(`Emailed ${s.name}`); } },
  async oaemailall(b) { await emailMany(b, [...stops.values()].filter(s => outArea(s) && !s.oaEmailAt && s.email), "outarea", "oaEmailAt"); },
  async edit(b, d) { await editStop(S(d.edit)); },
  async addstop() { await editStop(null); },
  async oaauth(b, d) { const s = S(d.oaauth); if (await confirmBox("Authorise this collection?", `${where(s)} is ${Math.round(dropKm(s))} km from the nearest drop-off. It goes on the to-do list and is planned with stops on the way back.`, "Authorise"))
    if (await patch(P(s), { oaAuth: true, oaAuthAt: nowISO(), oaAuthBy: me || "" }, { status: s.status })) toast(`${s.name} authorised`); },
  async reopen(b, d) { const s = S(d.reopen); const n = await noteBox("Authorise this collection?", `${where(s)} goes back on the to-do list as a 2nd visit. No email is sent.`, "Authorise", "e.g. Customer rang, tree is out now"); if (n === null) return;
    if (tooFar(s)) { toast(`${s.name} is over ${AUTH_KM} km away, so it can't be collected`); return; }
    const far = s.lat != null && !areaOK(s, s.ref); if (await patch(P(s), reopenData(s, n), { status: "Closed" })) toast(`${s.name} is back on the list${far ? " (authorised out of area)" : ""}`); },
  async mauth(b, d) { const s = S(d.mauth); if (await confirmBox("Authorise this collection?", `${where(s)} goes back on the to-do list for another visit. No email is sent.`, "Authorise"))
    if (await patch(P(s), { status: "", run: null, rebooked: true, rebookedAt: nowISO(), authBy: me || "", authAt: nowISO() }, { status: "Missed" })) toast(`${s.name} authorised: back on the list`); },
  async mremove(b, d) { const s = S(d.mremove); if (await stopNote(s, "Remove this address?", `${where(s)} will be taken off the collection. No email is sent.`, "Remove", "e.g. Customer rang, tree already gone", { status: "Closed", closedReason: "Removed by office", closedAt: nowISO(), closedBy: me || "" })) toast(`${s.name} removed`); },
  async refund(b, d) { const s = S(d.refund); if (!s) return;
    if (await stopNote(s, "Refund this customer?", `${where(s)}${money(s.paid) ? ": paid " + money(s.paid) + (+s.giftAid ? " + " + money(s.giftAid) + " Gift Aid" : "") : " (amount paid not recorded)"}. The collection is closed and it goes on Refunds to do. No email is sent.`, "Refund", "e.g. Customer rang and asked for their money back",
      n => { const now = nowISO(); return { status: "Closed", closedReason: "Refund", closedAt: now, closedNote: n, closedBy: me || "", customerReply: "refund", refundRequestedAt: now, refundBy: me || "office" }; })) toast(`${s.name} added to Refunds to do`); },
  async rfsched(b, d) { const s = S(d.rfsched); if (!s) return; if (tooFar(s)) { toast(`${s.name} is over ${AUTH_KM} km away, so it can't be collected`); return; }
    const far = s.lat != null && !areaOK(s, s.ref);
    if (await stopNote(s, "Cancel the refund and collect?", `${where(s)}: no refund, and the collection goes back on the to-do list${far ? " (authorised out of area)" : ""}. No email is sent.`, "Cancel refund & schedule", "e.g. Customer rang, wants the collection after all",
      n => reopenData(s, n, { customerReply: null, refundRequestedAt: null, refundCancelledAt: nowISO(), refundCancelledBy: me || "" }))) toast(`Refund cancelled. ${s.name} is back on the list`); },
  async rfcancel(b, d) { const s = S(d.rfcancel); if (!s) return;
    if (await stopNote(s, "Just cancel the refund?", `${where(s)}: no refund. The collection stays closed. No email is sent.`, "Cancel refund", "e.g. Customer happy to leave it as a donation",
      n => ({ customerReply: "refund_cancelled", refundRequestedAt: null, refundCancelledAt: nowISO(), refundCancelledBy: me || "", refundCancelNote: n, closedReason: "Refund cancelled" }))) toast(`Refund cancelled for ${s.name}`); },
  async refunddone(b, d) { const s = S(d.refunddone);
    if (await stopNote(s, "Refund done?", `${where(s)}${money(s.paid) ? ": " + money(s.paid) : ""}. Mark the refund as done.`, "Refund done", "e.g. Refunded by card 12 Jan", n => ({ refundDoneAt: nowISO(), refundDoneBy: me || "", refundNote: n }))) toast(`Refund marked done for ${s.name}`); },
  async addrack(b, d) { const s = S(d.addrack); await patch(P(s), { addrAckAt: nowISO(), addrAckBy: me || "" }); },
  async tbclose(b, d) { const s = S(d.tbclose); if (await stopNote(s, "Close this collection?", `${where(s)}: tree too big to collect. No email is sent.`, "Close", "e.g. Customer told by phone", { status: "Closed", closedReason: "Tree too big", closedAt: nowISO(), closedBy: me || "" })) toast(`${s.name} closed`); },
  async oaremove(b, d) { const s = S(d.oaremove); if (await stopNote(s, "Remove this address?", `${where(s)} will be taken off the collection. No email is sent.`, "Remove", "e.g. Refund arranged", { status: "Closed", closedReason: "Out of area", closedAt: nowISO(), closedBy: me || "" })) toast(`${s.name} removed`); },
  async rebook(b, d) { const s = S(d.rebook); if (await patch(P(s), { status: "", run: null, rebooked: true, rebookedAt: nowISO() }, { status: "Missed" })) toast(`${s.name} rebooked`); },
  async rebookall() { const list = [...stops.values()].filter(s => s.status === "Missed" && s.replyAt && s.attempts === 1); let n = 0;
    for (const s of list) { const up = { status: "", run: null, rebooked: true, rebookedAt: nowISO() }; if (await D.patch(P(s), up, { status: "Missed" }).catch(() => false) === true) { localApply(P(s), up, false); n++; } } toast(`${n} rebooked`); },
  async final(b, d) { const s = S(d.final); if (await sendCustomerEmail(s, "final") && await patch(P(s), { status: "Closed", finalEmailAt: nowISO() }, { status: "Missed" })) toast(`Final email sent to ${s.name}`); },
  // ---- teams ----
  async mklink(b, d) { const t = teams.get(d.mklink); if (!t) return; if (d.renew && !await confirmBox("Reset link?", `${t.name}'s old link will stop working. Send them the new one.`, "Reset Link")) return;
    if (await patch("teams/" + t.id, { teamToken: d.renew ? newTeamToken() : signupToken(t), teamTokenAt: nowISO() })) toast(`Link ready for ${t.name}. Tap Copy Link to send it.`); },
  async alllinks() { const list = [...teams.values()].filter(t => !t.teamToken); for (const t of list) await patch("teams/" + t.id, { teamToken: signupToken(t), teamTokenAt: nowISO() }); toast(`${list.length} team link${list.length === 1 ? "" : "s"} created`); },
  async cpsignup() { const ok = await copyText(SIGNUP_URL); if (ok) toast("Sign-up link copied"); else if (ok === false) toast("Couldn't copy"); },
  async suopen(b, d) { if (await patch("settings/main", { signupOpen: d.suopen === "1" })) toast(d.suopen === "1" ? "Sign-ups open" : "Sign-ups closed"); },
  async sureview(b, d) { const s = signups.get(d.sureview); if (!s || s.status !== "new") return; await editTeam({ name: s.name, capacity: s.capacity, contact: s.contact, phone: s.phone, email: s.email, vehicle: s.vehicle, slots: s.slots || [], large: !!s.large, members: s.members || [], notes: s.notes || "" }, s); },
  async newteam() { if (settings.signupOpen === false && !await confirmBox("Sign-ups are closed", "Sign-ups are closed. Do you still want to add a team?", "Carry on")) return; await editTeam({ __new: true }); },
  async editteam(b, d) { const t = teams.get(d.editteam); if (t && await editTeam(t)) toast(`${t.name} updated`); },
  async tlarge(b, d) { const t = teams.get(d.tlarge); if (t && await patch("teams/" + t.id, { large: !t.large })) toast(`${t.name}: ${t.large ? "no longer takes" : "now takes"} large trees`); },
  async tmail(b, d) { const t = teams.get(d.tmail); if (t) await emailTeamLink(t); },
  async cplink(b, d) { const t = teams.get(d.cplink); const ok = await copyText(teamLink(t)); if (ok) toast(`${t.name} link copied`); else if (ok === false) toast("Couldn't copy"); },
  async pause(b, d) { const t = teams.get(d.pause); if (await patch("teams/" + t.id, t.paused ? { paused: false, pausedReason: null } : { paused: true, pausedBy: me || "", pausedReason: null })) toast(t.paused ? `${t.name}: jobs resumed` : `${t.name}: jobs paused`); },
  async esok(b, d) { return startAnswer(d.esok, true); },
  async esno(b, d) { return startAnswer(d.esno, false); },
  // ---- settings ----
  async sumax() { const v = parseInt($("#su-max").value, 10); if (!(v >= 1 && v <= 200)) { toast("Enter a team limit from 1 to 200"); return; } if (await patch("settings/main", { maxTeams: v })) toast(`Team limit set to ${v}`); },
  async savespread() { const r1 = v => Math.round(parseFloat(v) * 10) / 10, mn = r1($("#sp-min").value), mx = r1($("#sp-max").value);
    if (!(mn >= 0 && mn <= 5) || !(mx >= 0 && mx <= 5)) { toast("Enter 0 to 5 miles"); return; } if (mn > mx) { toast("The minimum can't be more than the maximum"); return; }
    if (await patch("settings/main", { spreadMinMi: mn, spreadMaxMi: mx })) toast(mx > 0 ? `Runs start ${mn}–${mx} miles out` : "Spreading out switched off"); },
  async saveguard() { const on = $("#g-on").checked, job = Math.round(parseFloat($("#g-job").value) * 2) / 2, run = parseInt($("#g-run").value, 10);
    if (!(job >= 0 && job <= 10) || !(run >= 0 && run <= 180)) { toast("Between jobs: 0 to 10 minutes. Run: 0 to 180 minutes."); return; }
    if (await patch("settings/main", { guardOn: on, guardJobMins: job, guardRunMins: run })) toast(on ? `Checks on: ${job} min between jobs, ${run} min per run` : "Click-through checks off"); },
  async fastok(b, d) { const r = runs.get(d.fastok); if (!r) return; const t = teams.get(r.teamId);
    if (t && t.paused && await patch("teams/" + t.id, { paused: false, pausedReason: null })) toast(`${t.name}: jobs resumed`);
    await patch("runs/" + r.id, { tooFastReviewedAt: nowISO(), tooFastReviewedBy: me || "" }); },
  async fastkeep(b, d) { const r = runs.get(d.fastkeep); if (!r) return; if (await patch("runs/" + r.id, { tooFastReviewedAt: nowISO(), tooFastReviewedBy: me || "" })) toast("Kept paused: resume from the Teams tab when ready"); },
  async saveplanpct() { const v = parseInt($("#plan-pct").value, 10); if (!(v >= 50 && v <= 120)) { toast("Enter 50 to 120"); return; } if (await patch("settings/main", { planPct: v })) toast(`New runs will plan ${v}% of the expected load`); },
  async saveev() { const v = [...document.querySelectorAll("input[data-evday]:checked")].map(i => i.dataset.evday).sort();
    if (!v.length) { toast("Tick at least one day"); return; } if (v.length > 7) { toast("Pick up to 7 days"); return; }
    const lost = [...teams.values()].filter(t => (t.slots || []).some(s => EVENT_DAYS[normDay(s.day)] && !v.includes(normDay(s.day))));
    if (lost.length && !await confirmBox("Remove days teams have times on?", `${lost.length} team${lost.length === 1 ? " has" : "s have"} agreed times on a day you've unticked (${lost.slice(0, 4).map(t => t.name).join(", ")}${lost.length > 4 ? "…" : ""}). Those times will stop counting.`, "Save days")) return;
    if (await patch("settings/main", { eventDays: v })) { view.evYear = null; toast(`Collection days saved: ${v.length} day${v.length === 1 ? "" : "s"}`); } },
  async realstart(b) { if (officeRole !== "owner") { toast("Only Jon can do this"); return; }
    if (!await typeBox("Start the real collection?", "This clears all the test data: every address, run, photo and team position, plus each team's learned load size, paused state and early-start requests. Teams (with their links and times), sign-ups and all settings stay. A backup copy is kept. It can only be done once and only Jon can undo it. The app goes to Demo: load the real list next, then Go Live. Type CLEAR to confirm.", "CLEAR", "Clear test data")) return;
    b.disabled = true; const r = await call("office_clear_test_data", { p_confirm: "CLEAR" }); b.disabled = false; if (!r) return;
    if (r.error) { toast(r.error === "collections_started" ? "Collections have started: this is locked" : r.error === "already_done" ? "Test data has already been cleared" : r.error === "owner_only" ? "Only Jon can do this" : "Couldn't clear the test data. Try again."); return; }
    toast(`Test data cleared: ${r.stops} addresses and ${r.runs} runs removed. Teams kept.`); },
  async maindrop(b, d) { const p = (settings.dropPoints || []).find(x => x.id === d.maindrop); if (!p) return; if (await patch("settings/main", { mainDrop: p.id, dropPoints: settings.dropPoints.map(x => x.id === p.id ? { ...x, active: true } : x) })) toast(`${p.name} is now the main drop-off`); },
  async adddrop() { if (await editDrop(null)) toast("Drop-off point added"); },
  async editdrop(b, d) { const p = dropList().find(x => x.id === d.editdrop); if (p && await editDrop(p)) toast(`${p.name} saved`); },
  async togdrop(b, d) { const p = (settings.dropPoints || []).find(x => x.id === d.togdrop); if (!p) return; if (await patch("settings/main", { dropPoints: settings.dropPoints.map(x => x.id === p.id ? { ...x, active: x.active === false } : x) })) toast(`${p.name} switched ${p.active === false ? "on" : "off"}`); },
  async deldrop(b, d) { const p = (settings.dropPoints || []).find(x => x.id === d.deldrop); if (!p) return; if (!await confirmBox("Remove this drop-off point?", `${p.name} will be removed. Teams already heading there keep their directions.`, "Remove")) return; if (await patch("settings/main", { dropPoints: settings.dropPoints.filter(x => x.id !== p.id) })) toast(`${p.name} removed`); },
  async adduser() { const e = ($("#new-user").value || "").trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { toast("Enter a full email address"); return; }
    const r = await call("office_users_add", { p_email: e }); if (!r || !r.ok) { toast("Couldn't add that user"); return; } $("#new-user").value = ""; toast(`${e} can now sign in`); await loadOfficeUsers(true); },
  async rmuser(b, d) { if (!await confirmBox("Remove office user?", `${d.rmuser} won't be able to sign in to this page any more.`, "Remove")) return;
    const r = await call("office_users_remove", { p_email: d.rmuser }); if (!r || !r.ok) { toast(r?.error === "owner" ? "Jon Till's account can't be removed" : r?.error === "self" ? "You can't remove yourself" : "Couldn't remove that user"); return; } toast(`${d.rmuser} removed`); await loadOfficeUsers(true); },
  async saveplan() { const p = {}; document.querySelectorAll("input.pf").forEach(i => { const v = parseFloat(i.value); if (!isNaN(v) && v >= 0) p[i.dataset.pk] = v; }); if (await patch("settings/main", { plan: p })) { document.querySelectorAll("input.pf").forEach(i => delete i.dataset.dirty); toast("Plan saved"); } },
  async planreset() { if (!await confirmBox("Put the plan back to the defaults?", "This-year and past-year figures are kept.", "Reset")) return; if (await patch("settings/main", { plan: null })) toast("Plan back to defaults"); },
  async savearea() { const c = parseFloat($("#area-core").value), l = parseFloat($("#area-link").value), m = parseFloat($("#area-max").value);
    if (!(c >= 2 && c <= 30 && l >= 0.5 && l <= 10 && m >= 5 && m <= 40 && m >= c)) { toast("Check the figures: always-collect 2 to 30 km, nearby booking 0.5 to 10 km, never beyond 5 to 40 km and not less than always-collect"); return; }
    if (await patch("settings/main", { areaCore: c, areaLink: l, areaMax: m })) toast(`Collection area saved: ${c} km, then ${l} km to the next booking, up to ${m} km`); },
  async saveoffice() { const v = $("#office-phone").value.trim().slice(0, 30); if (await patch("settings/main", { officePhone: v })) toast(v ? `Office mobile set to ${v}` : "Office mobile removed"); },
};
// office run built by hand: fill the rest of the load (fill) or just put it in driving order
async function pvServer(fill) { if (!preview) return; const t = teams.get(preview.teamId); if (!t) return;
  const cap = Math.max(1, Math.min(60, parseInt($("#cap")?.value, 10) || preview.capacity));
  const r = await call("office_run_fill", { p_team: t.id, p_cap: cap, p_refs: preview.refs, p_fill: fill }); if (!r || r.error) { if (r) toast("Couldn't do that. Try again."); return; }
  const added = (r.refs || []).length - preview.refs.length + (r.gone || []).length;
  preview = { ...preview, capacity: r.capacity, refs: r.refs || [] }; render();
  toast((r.gone || []).length ? `${r.gone.length} address${r.gone.length === 1 ? " has" : "es have"} gone to another team or been collected, so came off` : fill ? (added > 0 ? `Added ${added} nearby address${added === 1 ? "" : "es"}` : "Nothing else nearby fits") : "Put in driving order"); }
async function startAnswer(id, ok) { const t = teams.get(id); if (!t) return; const now = nowISO();
  if (await patch("teams/" + t.id, ok ? { startApproved: true, startApprovedAt: now, startRequest: { ...(t.startRequest || {}), status: "approved", by: me || "", decidedAt: now } } : { startApproved: false, startRequest: { ...(t.startRequest || {}), status: "declined", by: me || "", decidedAt: now } }))
    toast(ok ? `${t.name} can start one run now` : `${t.name} told to wait for their time`); }

document.addEventListener("change", async e => {
  const el = e.target;
  if (el.id === "team-sel") { preview = null; const t = teams.get(el.value); render(); const c = $("#cap"); if (c && t) c.value = t.capacity; return; }
  if (el.id === "ev-year") { view.evYear = el.value; render(); return; }
  if (el.matches("input[data-modetoggle]")) { const live = el.checked; if (modeLock()) { el.checked = !live; toast(modeLock()); return; }
    const ok = live ? await typeBox("Go Live?", "Customer emails will go to real customers, and teams can only start runs in their agreed times, and click-through checks are switched on. Only do this once the real address list is loaded. Type LIVE to confirm.", "LIVE", "Go Live")
      : await typeBox("Switch back to Demo?", "Customer emails will stop going to customers and come to you instead, so real customers won't hear from us. Teams can start runs at any time (unless Allow out-of-hours starts is unticked). Runs already going carry on. Only do this if you're not running the real collection. Type DEMO to confirm.", "DEMO", "Switch to Demo");
    if (!ok || !await patch("settings/main", { mode: live ? "live" : "demo", modeChangedAt: nowISO(), modeChangedBy: me || "" })) { el.checked = !live; return; }
    toast(live ? "Live: hours are now enforced" : "Demo mode on"); render(); return; }
  if (el.matches("input[data-demoany]")) { if (isLive()) return; const on = el.checked; if (await patch("settings/main", { demoAnyTime: on })) toast(on ? "Demo: teams can start any time" : "Demo: team hours now enforced, so you can test early-start requests"); else el.checked = !on; return; }
  if (el.matches("input[data-largeon]")) { const on = el.checked; if (await patch("settings/main", { largeOn: on })) toast(on ? "Large-tree matching on" : "Large-tree matching off: any team can take any tree"); else el.checked = !on; return; }
  if (el.matches("input[data-evday]") && el.checked && document.querySelectorAll("input[data-evday]:checked").length > 7) { el.checked = false; toast("Up to 7 days"); } });
document.addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
  if (d.photoview) { viewPhoto(+d.photoview, d.pk, +(d.pn || 0)); return; }
  if (d.sub) { view.sub = d.sub; save(); render(); return; }
  if (d.asub) { view.asub = d.asub; save(); render(); return; }
  if (d.ssub) { view.ssub = d.ssub; save(); render(); return; }
  if (d.tab) { view = { ...view, tab: d.tab, run: null }; save(); render(); window.scrollTo(0, 0); return; }
  if (d.run) { view = { tab: "runs", run: d.run, sub: view.sub }; save(); render(); window.scrollTo(0, 0); return; }
  if ("backlist" in d) { view.run = null; save(); render(); return; }
  const key = Object.keys(ACT).find(k => k in d); if (!key) return;
  if (busy) { toast("Still finishing the last action. Try again in a moment."); return; }
  busy = true; try { await ACT[key](b, d); } catch (err) { console.error(err); toast("That item has just changed. Try again."); } finally { busy = false; } });

/* ===== 17 start-up ===== */
render();
(async () => {
  me = await D.signIn(); connected = true; render();
  // redraw shortly after changes arrive, keeping only what this user has typed or ticked but not saved (data-edited);
  // everything else shows the latest saved value, so a colleague's change is never put back
  document.addEventListener("input", e => { if (e.target.id && e.target.closest("#main")) e.target.dataset.edited = "1"; }, true);
  const keep = () => { const ae = document.activeElement; return ae && ae.id && ae.tagName !== "BUTTON" ? { id: ae.id } : null; };
  let rdT = null; const redrawSoon = () => { clearTimeout(rdT); rdT = setTimeout(redraw, 120); };
  const redraw = () => { const k = keep(), vals = {}, ticks = {};
    document.querySelectorAll("#main input[id][data-edited], #main select[id][data-edited]").forEach(el => { if (el.type === "checkbox") ticks[el.id] = el.checked; else vals[el.id] = el.value; });
    if (view.tab === "map" && MAP && document.getElementById("mapwrap")) { renderTally(); renderTabs(); drawMap(); } else render();
    for (const [id, v] of Object.entries(vals)) { const el = document.getElementById(id); if (!el || el.value === v) continue; if (id === "team-sel") { if (teams.has(v)) el.value = v; } else if (!/^pf-/.test(id)) el.value = v; if (el.value === v) el.dataset.edited = "1"; }
    for (const [id, v] of Object.entries(ticks)) { const el = document.getElementById(id); if (el && el.checked !== v) { el.checked = v; el.dataset.edited = "1"; } }
    if (k) { const el = document.getElementById(k.id); if (el) el.focus(); } };
  const lost = () => { if (!got.stops) { connected = null; render(); } if (Date.now() - (window.__lostAt || 0) > 60000) { window.__lostAt = Date.now(); toast("Connection lost: retrying…"); } };
  D.watch("stops", rows => { stops = new Map(rows.map(r => [+r.data.ref, tidyStop({ ...r.data })])); got.stops = true; ISO = null; redrawSoon(); }, lost);
  D.watch("runs", rows => { runs = new Map(rows.map(r => [r.data.id, r.data])); redrawSoon(); });
  D.watch("settings", rows => { settings = { ...((rows.find(r => r.path === "settings/main") || {}).data || {}) }; applySettings(); redrawSoon(); });
  D.watch("signups", rows => { signups = new Map(rows.filter(r => r.data.id).map(r => [r.data.id, r.data])); redrawSoon(); });
  D.watch("teams", rows => { teams = new Map(rows.map(r => [r.data.id, r.data])); redrawSoon(); });
})();
