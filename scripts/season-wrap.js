#!/usr/bin/env node
/* The season wrap: the league's year on 1080x1350 pages (the shape a phone
   shows whole), as PNGs and one PDF, in wrap/<season>/.

     node scripts/season-wrap.js

   Every number comes from data.json through compute.js, the same model the app
   draws, so the wrap and the app always agree. The words are written by fixed
   rules from those numbers. Needs Playwright (require("playwright") or
   playwright-core) and a Chromium; run by hand once a season is over. */
"use strict";
const fs = require("fs"), path = require("path"), http = require("http");
const ROOT = path.join(__dirname, "..");
const F = require(path.join(ROOT, "compute.js"));
const CONFIG = require(path.join(ROOT, "config.js"));
const D = JSON.parse(fs.readFileSync(path.join(ROOT, "data.json"), "utf8"));
const M = F.build(D);
const P = F.prizes(M, { entry: CONFIG.xp.stake, perRound: CONFIG.xp.perRace, split: CONFIG.xp.split });
const SEASON = (D.league && D.league.season) || CONFIG.season;
const LEAGUE = (D.league && D.league.name) || CONFIG.leagueName;
const OUT = path.join(ROOT, "wrap", String(SEASON));
const N = M.N, R = Array.from({ length: N }, (_, i) => i + 1);

/* ---------- helpers ---------- */
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n) => Math.round(n).toLocaleString("en-GB");
const ord = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const pl = (n, w, ws) => n + " " + (n === 1 ? w : ws || w + "s");
const first = (m) => m.name.split(/\s+/)[0];
const last = (m) => { const p = m.name.split(/\s+/); return p.slice(1).join(" ") || p[0]; };
const ini = (m) => { const p = m.name.trim().split(/\s+/); return ((p[0] || "?")[0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase(); };
const hue = (m) => { let h = 0; const id = String(m.id); for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360; return h; };
const gp = (r) => { const i = M.roundInfo[r - 1]; return i ? i.short : "R" + r; };
const core = (t) => (t ? (t.length > 7 ? t.slice(0, 7) : t) : []);
const asset = (id) => D.assets[id] || { id, name: id, short: "?", type: "D", team: "" };
const tcol = (team) => (D.teamColors || {})[team] || "#888";
const medal = (k) => (k === 1 ? "g" : k === 2 ? "s" : k === 3 ? "b" : "");
const has = (f) => fs.existsSync(path.join(ROOT, "photos", f));
const money = (v) => "$" + (Math.round(v * 10) / 10).toFixed(1) + "m";

/* ---------- the season in numbers ---------- */
const ms = M.managers.slice().sort((a, b) => a.rank - b.rank);
const champ = ms[0], second = ms[1];
const xpOf = (m) => P.by[m.id];
ms.forEach((m) => {
  m.winRounds = R.filter((r) => m.roundRank[r] === 1);
  m.lastRounds = R.filter((r) => m.roundRank[r] === M.managers.length);
  const use = {}, boost = {};
  R.forEach((r) => core(m.team_[r]).forEach((id) => { use[id] = (use[id] || 0) + 1; }));
  Object.keys(m.boost || {}).forEach((r) => { const b = m.boost[r]; boost[b.id] = (boost[b.id] || 0) + 1; });
  const byUse = Object.keys(use).sort((a, b) => use[b] - use[a]);
  m.topDrivers = byUse.filter((id) => asset(id).type === "D").slice(0, 3).map((id) => ({ id, n: use[id] }));
  m.topCon = byUse.filter((id) => asset(id).type === "C").slice(0, 2).map((id) => ({ id, n: use[id] }));
  const fb = Object.keys(boost).sort((a, b) => boost[b] - boost[a])[0];
  m.favBoost = fb ? { id: fb, n: boost[fb] } : null;
  m.distinct = byUse.length;
  let climb = { by: 0, r: null };
  R.forEach((r) => { if (r > 1 && m.rankAt[r - 1] && m.rankAt[r]) { const by = m.rankAt[r - 1] - m.rankAt[r]; if (by > climb.by) climb = { by, r }; } });
  m.climb = climb;
  const first3 = R.slice(0, 5).reduce((s, r) => s + (m.pts[r] || 0), 0), last5 = R.slice(-5).reduce((s, r) => s + (m.pts[r] || 0), 0);
  m.last5 = last5; m.first5 = first3;
  m.gap = m.total - champ.total;
});

// leaders round by round, and when the lead changed hands
const leaderAt = R.map((r) => M.managers.filter((m) => m.rankAt[r] === 1));
let changes = 0;
R.forEach((r, i) => { if (i && leaderAt[i].map((m) => m.id).join() !== leaderAt[i - 1].map((m) => m.id).join()) changes++; });
const champLeadFrom = (() => { let r = N; while (r > 1 && champ.rankAt[r - 1] === 1) r--; return r; })();
const leaders = M.managers.filter((m) => m.roundsLeading > 0).sort((a, b) => b.roundsLeading - a.roundsLeading);
// the closest the chase got after the champion took the lead for good
let closest = { gap: Infinity, r: null, who: null };
R.forEach((r) => { if (r < champLeadFrom) return; const other = ms.filter((m) => m !== champ).sort((a, b) => b.cum[r] - a.cum[r])[0]; const g = champ.cum[r] - other.cum[r]; if (g < closest.gap) closest = { gap: g, r, who: other }; });

const allRounds = [];
M.managers.forEach((m) => R.forEach((r) => { if (m.pts[r] != null) allRounds.push({ m, r, p: m.pts[r] }); }));
const hi = allRounds.slice().sort((a, b) => b.p - a.p)[0], lo = allRounds.slice().sort((a, b) => a.p - b.p)[0];
const info = M.roundInfo;
const bestRound = info.slice().sort((a, b) => b.avg - a.avg)[0], worstRound = info.slice().sort((a, b) => a.avg - b.avg)[0];
const totalPts = M.managers.reduce((s, m) => s + m.total, 0);
const top = (key, dir = -1, pool = ms) => pool.slice().sort((a, b) => dir * (a[key] - b[key]) || a.rank - b.rank)[0];

// what the league picked: rounds each driver / constructor spent in a team
const own = {};
M.managers.forEach((m) => R.forEach((r) => core(m.team_[r]).forEach((id) => { own[id] = (own[id] || 0) + 1; })));
const slots = M.managers.length * N;
const ownDrivers = Object.keys(own).filter((id) => asset(id).type === "D").sort((a, b) => own[b] - own[a]).slice(0, 6);
const ownCons = Object.keys(own).filter((id) => asset(id).type === "C").sort((a, b) => own[b] - own[a]).slice(0, 4);
const boosts = {};
M.managers.forEach((m) => Object.values(m.boost || {}).forEach((b) => { boosts[b.id] = (boosts[b.id] || 0) + 1; }));
const topBoost = Object.keys(boosts).sort((a, b) => boosts[b] - boosts[a]).slice(0, 3);
// the drivers and constructors that scored most over the season (F1's own points)
const seasonPts = {};
R.forEach((r) => Object.entries((D.assetPoints || {})[r] || {}).forEach(([id, p]) => { seasonPts[id] = (seasonPts[id] || 0) + (Number(p) || 0); }));

const topScorers = Object.keys(seasonPts).filter((id) => asset(id).type === "D").sort((a, b) => seasonPts[b] - seasonPts[a]).slice(0, 6);
// awards: each to whoever tops it (ties to the better-placed)
const AW = [
  { k: "Champion", m: champ, v: fmt(champ.total) + " pts", d: "won by " + fmt(champ.total - second.total) },
  { k: "Most round wins", m: top("wins"), v: pl(top("wins").wins, "win"), d: "top scorer of the weekend" },
  { k: "Podium machine", m: top("podiums"), v: pl(top("podiums").podiums, "podium"), d: "top three in a round" },
  { k: "Highest round", m: hi.m, v: fmt(hi.p) + " pts", d: gp(hi.r) + " GP, R" + hi.r },
  { k: "Mr Consistent", m: top("sd", 1), v: "±" + Math.round(top("sd", 1).sd), d: "steadiest scores, round to round" },
  { k: "Strongest finish", m: top("last5"), v: fmt(top("last5").last5) + " pts", d: "the last five rounds" },
  { k: "Biggest leap", m: top("climb", -1, ms.map((m) => Object.assign(Object.create(m), { climb: m.climb.by }))), v: "", d: "" },
  { k: "Busiest manager", m: top("totalTransfers"), v: pl(top("totalTransfers").totalTransfers, "transfer"), d: "changes made over the season" },
  { k: "Set and forget", m: top("totalTransfers", 1), v: pl(top("totalTransfers", 1).totalTransfers, "transfer"), d: "fewest changes all season" },
  { k: "Above the curve", m: top("aboveAvg"), v: top("aboveAvg").aboveAvg + "/" + N, d: "rounds above the league average" },
  { k: "Wooden spoon", m: top("lastPlace"), v: pl(top("lastPlace").lastPlace, "last place"), d: "bottom of a round, most often" },
  { k: "Moneyball", m: top("valueGain"), v: "+" + money(top("valueGain").valueGain), d: "team value grown since round 1" }
];
// the biggest single-round climb, spelt out
const leap = ms.slice().sort((a, b) => b.climb.by - a.climb.by || a.rank - b.rank)[0];
Object.assign(AW[6], { m: leap, v: "+" + leap.climb.by + " places", d: "in one round: " + ord(leap.rankAt[leap.climb.r - 1]) + " → " + ord(leap.rankAt[leap.climb.r]) + " at " + gp(leap.climb.r) });
AW.forEach((a) => { a.m = ms.find((m) => m.id === a.m.id); });

/* ---------- drawing ---------- */
function avatar(m, size, cls) {
  return '<span class="av ' + (cls || "") + '" style="--h:' + hue(m) + ";width:" + size + "px;height:" + size + "px;font-size:" + Math.round(size * 0.38) + 'px">' + esc(ini(m)) + "</span>";
}
function face(id, size) {
  const a = asset(id), col = tcol(a.team);
  const img = a.type === "C" ? (has("car-" + id + ".webp") ? "car-" + id + ".webp" : null) : has("head-" + id + ".webp") ? "head-" + id + ".webp" : null;
  return '<span class="face ' + (a.type === "C" ? "car" : "") + '" style="--c:' + col + ";width:" + size + "px;height:" + size + 'px">' +
    (img ? '<img src="photos/' + img + '" alt="">' : "<b>" + esc(a.short) + "</b>") + "</span>";
}
// position chart: every manager's place after each round; `focus` drawn on top
function rankChart(w, h, focus, opts) {
  opts = opts || {};
  const pad = { l: 44, r: opts.labels ? 150 : 20, t: 16, b: 34 }, n = M.managers.length;
  const x = (r) => pad.l + ((r - 1) / (N - 1)) * (w - pad.l - pad.r), y = (k) => pad.t + ((k - 1) / (n - 1)) * (h - pad.t - pad.b);
  let s = '<svg viewBox="0 0 ' + w + " " + h + '" width="' + w + '" height="' + h + '" class="chart">';
  for (let k = 1; k <= n; k++) s += '<text x="' + (pad.l - 14) + '" y="' + (y(k) + 5) + '" class="ax" text-anchor="end">' + k + "</text>";
  R.forEach((r) => { if (r === 1 || r % 2 === 1 || r === N) s += '<text x="' + x(r) + '" y="' + (h - 8) + '" class="ax" text-anchor="middle">' + r + "</text>"; });
  const line = (m) => R.filter((r) => m.rankAt[r]).map((r, i) => (i ? "L" : "M") + x(r).toFixed(1) + " " + y(m.rankAt[r]).toFixed(1)).join("");
  const col = (m) => (opts.podium && m.rank <= 3 ? ["#f2c94c", "#d3d6dc", "#d08a4a"][m.rank - 1] : focus && m.id === focus.id ? "#ff2d26" : null);
  const order = ms.slice().sort((a, b) => (col(a) ? 1 : 0) - (col(b) ? 1 : 0));
  order.forEach((m) => {
    const c = col(m);
    s += '<path d="' + line(m) + '" fill="none" stroke="' + (c || "rgba(255,255,255,.16)") + '" stroke-width="' + (c ? 5 : 2.5) + '" stroke-linejoin="round" stroke-linecap="round"/>';
    if (opts.labels) s += '<text x="' + (x(N) + 14) + '" y="' + (y(m.rankAt[N]) + 6) + '" class="lbl" fill="' + (c || "rgba(255,255,255,.55)") + '">' + esc(first(m)) + "</text>";
    if (c) s += '<circle cx="' + x(N) + '" cy="' + y(m.rankAt[N]) + '" r="7" fill="' + c + '"/>';
  });
  return s + "</svg>";
}
// the gap to the champion after each round, for the top four
function gapChart(w, h) {
  const pad = { l: 64, r: 150, t: 16, b: 34 }, four = ms.slice(0, 4);
  const gaps = four.map((m) => R.map((r) => m.cum[r] - Math.max(...M.managers.map((o) => o.cum[r] || 0))));
  const lo = Math.min(...gaps.flat()), hiV = 0;
  const x = (r) => pad.l + ((r - 1) / (N - 1)) * (w - pad.l - pad.r), y = (v) => pad.t + ((hiV - v) / (hiV - lo || 1)) * (h - pad.t - pad.b);
  let s = '<svg viewBox="0 0 ' + w + " " + h + '" width="' + w + '" height="' + h + '" class="chart">';
  [0, -100, -200, -300, -400, -500].filter((v) => v >= lo - 20).forEach((v) => { s += '<line x1="' + pad.l + '" x2="' + (w - pad.r) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="grid"/><text x="' + (pad.l - 12) + '" y="' + (y(v) + 5) + '" class="ax" text-anchor="end">' + v + "</text>"; });
  R.forEach((r) => { if (r % 2 === 1 || r === N) s += '<text x="' + x(r) + '" y="' + (h - 8) + '" class="ax" text-anchor="middle">' + r + "</text>"; });
  const cols = ["#f2c94c", "#d3d6dc", "#d08a4a", "#ff2d26"];
  four.forEach((m, i) => {
    s += '<path d="' + R.map((r, j) => (j ? "L" : "M") + x(r).toFixed(1) + " " + y(gaps[i][j]).toFixed(1)).join("") + '" fill="none" stroke="' + cols[i] + '" stroke-width="4.5" stroke-linejoin="round"/>';
    s += '<text x="' + (x(N) + 14) + '" y="' + (y(gaps[i][N - 1]) + 6 + (i === 0 ? -6 : 0)) + '" class="lbl" fill="' + cols[i] + '">' + esc(first(m)) + "</text>";
  });
  return s + "</svg>";
}
// a manager's points each round: wins gold, other podiums silver
function barChart(m, w, h) {
  const pad = { l: 10, r: 10, t: 34, b: 30 }, max = Math.max(...allRounds.map((x) => x.p));
  const bw = (w - pad.l - pad.r) / N;
  let s = '<svg viewBox="0 0 ' + w + " " + h + '" width="' + w + '" height="' + h + '" class="chart">';
  const avgY = pad.t + (1 - M.managers.reduce((t, o) => t + o.avg, 0) / M.managers.length / max) * (h - pad.t - pad.b);
  R.forEach((r, i) => {
    const p = m.pts[r] || 0, bh = (p / max) * (h - pad.t - pad.b), k = m.roundRank[r];
    const c = k === 1 ? "#f2c94c" : k <= 3 ? "#d3d6dc" : "rgba(255,255,255,.28)";
    s += '<rect x="' + (pad.l + i * bw + 3).toFixed(1) + '" y="' + (h - pad.b - bh).toFixed(1) + '" width="' + (bw - 6).toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="3" fill="' + c + '"/>';
    if (k === 1 || r === m.best.round) s += '<text x="' + (pad.l + i * bw + bw / 2).toFixed(1) + '" y="' + (h - pad.b - bh - 8).toFixed(1) + '" class="bv" text-anchor="middle">' + p + "</text>";
    if (r === 1 || r % 2 === 1 || r === N) s += '<text x="' + (pad.l + i * bw + bw / 2).toFixed(1) + '" y="' + (h - 8) + '" class="ax" text-anchor="middle">' + r + "</text>";
  });
  s += '<line x1="' + pad.l + '" x2="' + (w - pad.r) + '" y1="' + avgY + '" y2="' + avgY + '" stroke="#ff2d26" stroke-width="2" stroke-dasharray="6 6"/>';
  return s + "</svg>";
}

/* ---------- the pages ---------- */
const pages = [];
const page = (key, cls, html) => pages.push({ key, html: '<section class="pg ' + cls + '" id="' + key + '"><div class="stripe"></div>' + html +
  '<footer><span>' + esc(LEAGUE.toUpperCase()) + " · " + SEASON + ' SEASON WRAP</span><span class="pn">' + String(pages.length + 1).padStart(2, "0") + "</span></footer></section>" });
const kick = (t) => '<div class="kick">' + esc(t) + "</div>";

// 1. cover
page("01-cover", "cover", kick(LEAGUE + " · F1 Fantasy · " + SEASON) +
  '<h1 class="huge">SEASON<br><span class="red">WRAP</span></h1>' +
  '<div class="champ"><div class="crown">CHAMPION</div>' + avatar(champ, 150, "ring") +
  '<div class="cn"><div class="cf">' + esc(first(champ)) + '</div><div class="cl">' + esc(last(champ).toUpperCase()) + '</div><div class="ct">' + esc(champ.team) + "</div></div>" +
  '<div class="cp"><b>' + fmt(champ.total) + "</b><span>points</span></div></div>" +
  '<div class="runners">' + ms.slice(1, 3).map((m) => '<div class="ru ' + medal(m.rank) + '"><i>' + ord(m.rank) + "</i>" + avatar(m, 64) + "<div><b>" + esc(m.name) + "</b><small>" + esc(m.team) + '</small></div><em>' + fmt(m.total) + "</em></div>").join("") + "</div>" +
  '<p class="lede">' + esc(first(champ)) + " led " + champ.roundsLeading + " of " + N + " rounds and won the title by " + pl(champ.total - second.total, "point") + " from " + esc(second.name) + ".</p>" +
  '<div class="tiles four">' + [[N, "rounds"], [M.managers.length, "managers"], [fmt(totalPts), "points scored"], [fmt(P.pot), "XP in the pool"]].map((t) => "<div><b>" + t[0] + "</b><span>" + t[1] + "</span></div>").join("") + "</div>");

// 2. final standings
page("02-standings", "", kick("Final standings") + "<h2>THE TABLE</h2>" +
  '<table class="tbl stand"><thead><tr><th></th><th class="l">Manager</th><th>Points</th><th>Gap</th><th>Wins</th><th>Podiums</th><th>XP</th></tr></thead><tbody>' +
  ms.map((m) => '<tr class="' + medal(m.rank) + '"><td class="pos">' + m.rank + '</td><td class="l"><div class="who">' + avatar(m, 54) + "<div><b>" + esc(m.name) + "</b><small>" + esc(m.team) + "</small></div></div></td>" +
    '<td class="big">' + fmt(m.total) + "</td><td>" + (m.gap ? fmt(m.gap) : "—") + "</td><td>" + m.wins + "</td><td>" + m.podiums + '</td><td class="xp">' + fmt(xpOf(m).total) + "</td></tr>").join("") +
  "</tbody></table>");

// 3. the title race
page("03-title-race", "", kick("How it unfolded") + "<h2>THE TITLE RACE</h2>" +
  '<div class="chartcard"><h3>Position after every round</h3>' + rankChart(940, 400, null, { labels: true, podium: true }) + "</div>" +
  '<div class="chartcard"><h3>Points behind the leader</h3>' + gapChart(940, 270) + "</div>" +
  '<div class="facts">' + [
    [champ.roundsLeading + "/" + N, "rounds " + esc(first(champ)) + " led"],
    [changes, changes === 1 ? "change of leader" : "changes of leader"],
    ["R" + champLeadFrom, "lead taken for good"],
    [fmt(closest.gap), "closest after that · " + esc(first(closest.who)) + ", R" + closest.r]
  ].map((f) => "<div><b>" + f[0] + "</b><span>" + f[1] + "</span></div>").join("") + "</div>" +
  (leaders.length > 1 ? '<p class="note">Also led: ' + leaders.filter((m) => m !== champ).map((m) => esc(m.name) + " (" + pl(m.roundsLeading, "round") + ")").join(", ") + ".</p>" : ""));

// 4. race by race
page("04-race-by-race", "", kick("Every round's top scorer") + "<h2>RACE BY RACE</h2>" +
  '<table class="tbl races"><thead><tr><th>R</th><th class="l">Grand Prix</th><th class="l">Won by</th><th>Pts</th><th>Avg</th></tr></thead><tbody>' +
  info.map((ri) => "<tr><td class=\"rn\">" + ri.round + '</td><td class="l">' + esc(ri.short) + (ri.sprint ? ' <i class="spr">SPRINT</i>' : "") + '</td><td class="l">' +
    ri.winners.map((w) => '<span class="wn">' + avatar(w, 26) + esc(first(w)) + "</span>").join("") + '</td><td class="big">' + ri.high + '</td><td class="muted">' + Math.round(ri.avg) + "</td></tr>").join("") + "</tbody></table>");

// 5. XP
page("05-xp", "", kick("Where the XP went") + "<h2>THE XP</h2>" +
  '<p class="lede sm">Everyone put in ' + fmt(CONFIG.xp.stake) + " XP: " + fmt(P.pot) + " in the pool. Each round's top scorer took " + fmt(CONFIG.xp.perRace) +
  " (shared on a tie), and what was left, " + fmt(P.seasonPool) + ", went to the top three " + CONFIG.xp.split.join(" : ") + ".</p>" +
  '<table class="tbl xpt"><thead><tr><th class="l">Manager</th><th>Rounds won</th><th>Race XP</th><th>Season XP</th><th>Total</th><th>Net</th></tr></thead><tbody>' +
  ms.slice().sort((a, b) => xpOf(b).total - xpOf(a).total || a.rank - b.rank).map((m) => {
    const x = xpOf(m), net = x.total - CONFIG.xp.stake;
    return '<tr><td class="l"><div class="who">' + avatar(m, 44) + "<b>" + esc(m.name) + "</b></div></td><td>" + x.raceWins.length + "</td><td>" + fmt(x.race) + "</td><td>" +
      (x.projected ? fmt(x.projected) + "<small>" + ord(m.rank) + "</small>" : '<span class="muted">—</span>') + '</td><td class="big">' + fmt(x.total) +
      '</td><td class="' + (net >= 0 ? "up" : "down") + '">' + (net >= 0 ? "+" : "−") + fmt(Math.abs(net)) + "</td></tr>";
  }).join("") + "</tbody></table>");

// 6. records
page("06-awards", "", kick("The season's honours") + "<h2>AWARDS</h2>" +
  '<div class="awards">' + AW.map((a) => '<div class="aw"><div class="ak">' + esc(a.k) + '</div><div class="am">' + avatar(a.m, 52) + "<div><b>" + esc(a.m.name) +
    "</b><small>" + esc(a.d) + '</small></div></div><div class="av2">' + esc(a.v) + "</div></div>").join("") + "</div>" +
  '<div class="facts">' + [
    [fmt(hi.p), "highest round · " + esc(first(hi.m)) + ", " + esc(gp(hi.r))],
    [fmt(lo.p), "lowest round · " + esc(first(lo.m)) + ", " + esc(gp(lo.r))],
    [Math.round(bestRound.avg), "best weekend for all · " + esc(bestRound.short)],
    [Math.round(worstRound.avg), "toughest weekend · " + esc(worstRound.short)]
  ].map((f) => "<div><b>" + f[0] + "</b><span>" + f[1] + "</span></div>").join("") + "</div>");

// 7. the league's picks
page("07-picks", "", kick("What the league backed") + "<h2>THE PICKS</h2>" +
  '<h3 class="sec">Most-picked drivers <small>share of all team slots, every round</small></h3><div class="picks">' +
  ownDrivers.map((id) => '<div class="pk">' + face(id, 116) + "<b>" + esc(asset(id).last || asset(id).name) + "</b><span>" + Math.round((own[id] / slots) * 100) + "%</span><small>" + fmt(seasonPts[id] || 0) + " season pts</small></div>").join("") + "</div>" +
  '<h3 class="sec">Most-picked constructors</h3><div class="picks cons">' +
  ownCons.map((id) => '<div class="pk">' + face(id, 150) + "<b>" + esc(asset(id).name) + "</b><span>" + Math.round((own[id] / slots) * 100) + "%</span><small>" + fmt(seasonPts[id] || 0) + " pts</small></div>").join("") + "</div>" +
  '<h3 class="sec">Most-boosted <small>rounds given the 2x</small></h3><div class="boosts">' +
  topBoost.map((id) => "<div>" + face(id, 64) + "<b>" + esc(asset(id).last || asset(id).name) + "</b><span>" + boosts[id] + "</span></div>").join("") + "</div>" +
  '<h3 class="sec">The season\'s top scorers <small>F1 Fantasy points · how often the league had them</small></h3><div class="picks">' +
  topScorers.map((id) => '<div class="pk">' + face(id, 116) + "<b>" + esc(asset(id).last || asset(id).name) + "</b><span>" + fmt(seasonPts[id]) + "</span><small>in " + Math.round(((own[id] || 0) / slots) * 100) + "% of teams</small></div>").join("") + "</div>");

// 8+. one page each
function sentence(m) {
  const s = [];
  if (m.rank === 1) s.push(first(m) + " is the " + SEASON + " champion: " + fmt(m.total) + " points, " + pl(m.total - second.total, "point") + " clear, and top of the table for " + m.roundsLeading + " of " + N + " rounds.");
  else s.push(first(m) + " finished " + ord(m.rank) + " on " + fmt(m.total) + " points, " + fmt(-m.gap) + " behind the champion" + (m.gapAbove ? " and " + fmt(m.gapAbove) + " off " + ord(m.rank - 1) : "") + ".");
  s.push(m.wins ? "Top scorer in " + pl(m.wins, "round") + " (" + m.winRounds.map(gp).join(", ") + ")" + (m.podiums > m.wins ? ", on the podium in " + m.podiums + "." : ".")
    : m.podiums ? "No round wins, but " + pl(m.podiums, "podium") + "." : "No round wins or podiums this time.");
  s.push("Best weekend: " + gp(m.best.round) + " with " + m.best.pts + "." + (m.bestRank !== m.rank ? " Peaked at " + ord(m.bestRank) + " in the table." : ""));
  return s.map(esc).join(" ");
}
ms.forEach((m) => {
  const x = xpOf(m), mine = AW.filter((a) => a.m.id === m.id);
  const chips = Object.keys(m.chips || {}).sort((a, b) => m.chips[a] - m.chips[b]);
  page(String(8 + m.rank - 1).padStart(2, "0") + "-" + first(m).toLowerCase(), "prof " + medal(m.rank),
    '<div class="ph"><div class="rk">' + m.rank + "<small>" + ord(m.rank).slice(-2) + "</small></div>" + avatar(m, 120, "ring") +
    '<div class="pn2"><div class="pf">' + esc(first(m)) + '</div><div class="pl">' + esc(last(m).toUpperCase()) + '</div><div class="pt">' + esc(m.team) + "</div></div>" +
    '<div class="pp"><b>' + fmt(m.total) + "</b><span>points</span><em>" + fmt(x.total) + " XP</em></div></div>" +
    (mine.length ? '<div class="badges">' + mine.map((a) => '<span class="badge">★ ' + esc(a.k) + "</span>").join("") + "</div>" : "") +
    '<p class="lede sm">' + sentence(m) + "</p>" +
    '<div class="tiles six">' + [
      [Math.round(m.avg), "avg per round"], [m.best.pts, "best · " + esc(gp(m.best.round))], [m.worst.pts, "worst · " + esc(gp(m.worst.round))],
      [m.wins, "round wins"], [m.podiums, "podiums"], [m.aboveAvg + "/" + N, "above league avg"],
      [ord(m.bestRank) + "–" + ord(m.worstRank), "range in the table"], [m.roundsLeading, "rounds leading"], [m.totalTransfers, "transfers"]
    ].map((t) => "<div><b>" + t[0] + "</b><span>" + t[1] + "</span></div>").join("") + "</div>" +
    '<div class="two"><div class="chartcard"><h3>Points each round <small><i class="k g"></i>won <i class="k s"></i>podium <i class="k a"></i>league avg</small></h3>' + barChart(m, 940, 210) + "</div></div>" +
    '<div class="two"><div class="chartcard half"><h3>Position</h3>' + rankChart(450, 230, m) + "</div>" +
    '<div class="chartcard half"><h3>Most-used picks</h3><div class="fav">' +
    m.topDrivers.concat(m.topCon.slice(0, 1)).map((p) => "<div>" + face(p.id, 62) + "<b>" + esc(asset(p.id).last || asset(p.id).name) + "</b><span>" + p.n + "/" + N + "</span></div>").join("") + "</div>" +
    '<div class="meta">' + (m.favBoost ? "<span>Favourite 2x: <b>" + esc(asset(m.favBoost.id).last || asset(m.favBoost.id).name) + "</b> (" + m.favBoost.n + ")</span>" : "") +
    "<span>Chips: <b>" + (chips.length ? chips.map((c) => esc(c) + " R" + m.chips[c]).join(", ") : "none seen") + "</b></span>" +
    "<span>Team value: <b>" + (m.currentValue != null ? money(m.currentValue) + " (" + (m.valueGain >= 0 ? "+" : "") + money(m.valueGain).replace("$", "$") + ")" : "—") + "</b></span></div></div></div>");
});

// last: the podium
page(String(8 + ms.length).padStart(2, "0") + "-finale", "cover fin", kick(SEASON + " · " + pl(N, "round") + " · " + pl(M.managers.length, "manager")) +
  '<h1 class="huge">THE<br><span class="red">PODIUM</span></h1><div class="podium">' +
  [ms[1], ms[0], ms[2]].map((m) => '<div class="step s' + m.rank + '">' + avatar(m, m.rank === 1 ? 150 : 118, "ring") + "<b>" + esc(first(m)) + "</b><span>" + fmt(m.total) + '</span><div class="blk">' + m.rank + "</div></div>").join("") +
  '</div><p class="lede">Thanks for racing. See you on the grid in ' + (SEASON + 1) + ".</p>");

/* ---------- the page and its look ---------- */
const CSS = `
@font-face{font-family:T;src:url(fonts/titillium-900.woff2) format("woff2");font-weight:900}
@font-face{font-family:T;src:url(fonts/titillium-700.woff2) format("woff2");font-weight:700}
@page{size:1080px 1350px;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#07070b}
body{font-family:Inter,"Helvetica Neue",Arial,sans-serif;color:#f4f4f6;-webkit-font-smoothing:antialiased}
.pg{width:1080px;height:1350px;position:relative;overflow:hidden;padding:70px 70px 90px;page-break-after:always;break-after:page;
  background:radial-gradient(1200px 700px at 100% -10%,rgba(225,6,0,.28),transparent 60%),radial-gradient(900px 600px at -20% 110%,rgba(225,6,0,.12),transparent 60%),
  repeating-linear-gradient(135deg,rgba(255,255,255,.018) 0 2px,transparent 2px 14px),#0b0b11}
.stripe{position:absolute;left:0;top:0;width:100%;height:12px;background:linear-gradient(90deg,#e10600 0 62%,transparent 62% 64%,#e10600 64% 70%,transparent 70% 72%,#e10600 72% 76%,transparent 76%)}
footer{position:absolute;left:70px;right:70px;bottom:40px;display:flex;justify-content:space-between;font:700 17px/1 T,sans-serif;letter-spacing:.18em;color:rgba(255,255,255,.4)}
.kick{font:700 22px/1 T,sans-serif;letter-spacing:.2em;text-transform:uppercase;color:#ff2d26;margin-bottom:14px}
h1.huge{font:900 150px/.86 T,sans-serif;letter-spacing:-.01em;font-style:italic}
h2{font:900 86px/.9 T,sans-serif;font-style:italic;letter-spacing:-.01em;margin-bottom:34px}
h3{font:700 22px/1 T,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:rgba(255,255,255,.62);margin-bottom:12px}
h3 small{font:600 15px Inter;letter-spacing:0;text-transform:none;color:rgba(255,255,255,.45);margin-left:10px}
.red{color:#e10600}
.lede{font-size:30px;line-height:1.35;color:rgba(255,255,255,.86);margin:28px 0}
.lede.sm{font-size:24px;margin:16px 0 22px}
.note{font-size:20px;color:rgba(255,255,255,.6);margin-top:18px}
.muted{color:rgba(255,255,255,.45)}
.av{display:inline-flex;align-items:center;justify-content:center;border-radius:50%;flex:none;font:900 20px T,sans-serif;color:#fff;
  background:linear-gradient(145deg,hsl(var(--h) 42% 46%),hsl(var(--h) 48% 30%));box-shadow:inset 0 0 0 2px rgba(255,255,255,.14)}
.av.ring{box-shadow:0 0 0 5px #0b0b11,0 0 0 9px #e10600}
.face{display:inline-flex;align-items:flex-end;justify-content:center;border-radius:18px;overflow:hidden;flex:none;
  background:linear-gradient(160deg,var(--c),color-mix(in srgb,var(--c) 45%,#000));box-shadow:inset 0 0 0 2px rgba(255,255,255,.12)}
.face img{width:100%;height:100%;object-fit:cover;object-position:top}
.face.car{align-items:center}.face.car img{object-fit:contain;object-position:center;transform:scale(1.1)}
.face b{font:900 22px T;align-self:center}
.tiles{display:grid;gap:14px;margin:22px 0}
.tiles.four{grid-template-columns:repeat(4,1fr)}.tiles.six{grid-template-columns:repeat(3,1fr)}
.tiles>div{background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.08);border-radius:18px;padding:18px 20px}
.tiles b{display:block;font:900 46px/1 T;font-style:italic}.tiles span{display:block;margin-top:8px;font-size:17px;color:rgba(255,255,255,.6)}
.tiles.six b{font-size:40px}
.facts{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-top:22px}
.facts>div{border-left:5px solid #e10600;padding:4px 0 4px 16px}.facts b{display:block;font:900 44px/1 T;font-style:italic}.facts span{display:block;margin-top:8px;font-size:17px;line-height:1.3;color:rgba(255,255,255,.62)}
/* cover */
.cover h1{margin-top:40px}
.champ{display:flex;align-items:center;gap:34px;margin-top:70px;padding:36px 40px;border-radius:30px;position:relative;
  background:linear-gradient(120deg,rgba(242,201,76,.22),rgba(242,201,76,.04));border:2px solid rgba(242,201,76,.5)}
.crown{position:absolute;top:-17px;left:40px;background:#f2c94c;color:#1a1406;font:900 20px/1 T;letter-spacing:.2em;padding:8px 16px;border-radius:8px}
.cn{flex:1}.cf{font:700 34px/1 T}.cl{font:900 64px/1 T;font-style:italic}.ct{margin-top:8px;font-size:20px;color:rgba(255,255,255,.6)}
.cp{text-align:right}.cp b{display:block;font:900 84px/1 T;color:#f2c94c;font-style:italic}.cp span{font-size:18px;color:rgba(255,255,255,.6);letter-spacing:.14em;text-transform:uppercase}
/* tables */
.tbl{width:100%;border-collapse:separate;border-spacing:0 8px}
.tbl th{font:700 16px T;letter-spacing:.14em;text-transform:uppercase;color:rgba(255,255,255,.45);text-align:right;padding:0 12px 4px}
.tbl td{background:rgba(255,255,255,.05);padding:12px;text-align:right;font-size:24px;font-variant-numeric:tabular-nums}
.tbl td:first-child{border-radius:14px 0 0 14px}.tbl td:last-child{border-radius:0 14px 14px 0}
.tbl .l{text-align:left}.tbl .big{font:900 32px T;font-style:italic}
.tbl small{display:block;font-size:15px;color:rgba(255,255,255,.5)}
.who{display:flex;align-items:center;gap:16px}.who b{font-size:24px}
.stand td{padding:13px 12px}.stand .pos{font:900 40px T;font-style:italic;width:70px;text-align:center}
.stand tr.g td{background:rgba(242,201,76,.15)}.stand tr.g .pos{color:#f2c94c}
.stand tr.s td{background:rgba(211,214,220,.11)}.stand tr.s .pos{color:#d3d6dc}
.stand tr.b td{background:rgba(208,138,74,.13)}.stand tr.b .pos{color:#d08a4a}
.stand .xp{color:#f2c94c;font-weight:700}
.races{border-spacing:0 3px}.races td{padding:3px 12px;font-size:18px;height:38px}.races .big{font-size:22px}
.races .rn{font:900 20px T;color:#ff2d26;text-align:center;width:50px}
.wn{display:inline-flex;align-items:center;gap:8px;margin-right:14px;font-weight:600}
.spr{font:700 12px T;letter-spacing:.14em;color:#ff2d26;font-style:normal;margin-left:6px}
.xpt td{font-size:22px}.up{color:#4ade80;font-weight:700}.down{color:#f87171;font-weight:700}
/* charts */
.chart .ax{font:600 15px Inter;fill:rgba(255,255,255,.45)}.chart .lbl{font:700 19px T}.chart .grid{stroke:rgba(255,255,255,.08)}.chart .bv{font:700 15px Inter;fill:#fff}
.chartcard{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:22px;padding:22px 0 10px;margin-bottom:18px}
.chartcard h3{padding:0 22px}.chartcard .chart{display:block}
.two{display:flex;gap:18px}.chartcard.half{flex:1;padding-bottom:18px}
.k{display:inline-block;width:12px;height:12px;border-radius:3px;margin:0 6px 0 14px;vertical-align:-1px}.k.g{background:#f2c94c}.k.s{background:#d3d6dc}.k.a{background:#ff2d26;height:3px;vertical-align:3px}
/* awards */
.awards{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.aw{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);border-radius:18px;padding:16px 18px;position:relative}
.ak{font:700 16px T;letter-spacing:.14em;text-transform:uppercase;color:#ff2d26;margin-bottom:10px}
.am{display:flex;align-items:center;gap:14px}.am b{display:block;font-size:22px}.am small{display:block;font-size:15px;color:rgba(255,255,255,.55);margin-top:3px}
.av2{position:absolute;right:18px;top:14px;font:900 26px T;font-style:italic;color:#f2c94c}
/* picks */
.sec{margin:8px 0 16px}
.picks{display:grid;grid-template-columns:repeat(6,1fr);gap:12px;margin-bottom:30px}.picks.cons{grid-template-columns:repeat(4,1fr)}
.pk{display:flex;flex-direction:column;align-items:center;text-align:center}.pk .face{margin-bottom:10px}.pk b{font:900 22px T}.pk span{font:900 34px T;font-style:italic;color:#f2c94c}.pk small{font-size:14px;color:rgba(255,255,255,.5);margin-top:4px}
.picks.cons .face{width:200px!important;height:120px!important}
.boosts{display:flex;gap:18px;margin-bottom:30px}.boosts>div{flex:1 1 0;min-width:0;display:flex;align-items:center;gap:14px;background:rgba(255,255,255,.05);border-radius:18px;padding:12px 16px}
.boosts b{flex:1;font:900 24px T}.boosts span{font:900 34px T;font-style:italic;color:#ff2d26}
/* profiles */
.ph{display:flex;align-items:center;gap:28px;margin-top:8px}
.rk{font:900 150px/.8 T;font-style:italic;color:rgba(255,255,255,.9);min-width:150px}.rk small{font-size:44px;margin-left:4px}
.prof.g .rk{color:#f2c94c}.prof.s .rk{color:#d3d6dc}.prof.b .rk{color:#d08a4a}
.pn2{flex:1}.pf{font:700 30px/1 T}.pl{font:900 56px/1 T;font-style:italic}.pt{margin-top:6px;font-size:19px;color:rgba(255,255,255,.55)}
.pp{text-align:right}.pp b{display:block;font:900 70px/1 T;font-style:italic}.pp span{font-size:16px;letter-spacing:.14em;text-transform:uppercase;color:rgba(255,255,255,.55)}.pp em{display:block;margin-top:8px;font:700 22px T;font-style:normal;color:#f2c94c}
.badges{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px}.badge{background:#e10600;font:700 17px T;letter-spacing:.1em;text-transform:uppercase;padding:8px 14px;border-radius:8px}
.prof .tiles{margin:0 0 16px;gap:10px}.prof .tiles>div{padding:11px 16px}.prof .tiles b{font-size:32px}.prof .tiles span{margin-top:5px;font-size:16px}.prof .lede.sm{font-size:21px;margin:14px 0 16px}.prof .badges{margin-top:16px}.prof .chartcard{margin-bottom:14px;padding-top:18px}
.fav{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;padding:0 16px}.fav>div{display:flex;flex-direction:column;align-items:center;text-align:center}
.fav b{font:900 17px T;margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}.fav span{font-size:14px;color:rgba(255,255,255,.55)}
.meta{display:flex;flex-direction:column;gap:6px;padding:16px 20px 0;font-size:16px;color:rgba(255,255,255,.6)}.meta b{color:#fff}
.runners{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:16px}
.ru{display:flex;align-items:center;gap:14px;padding:16px 18px;border-radius:20px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08)}
.ru i{font:900 30px T;font-style:italic;width:54px}.ru.s i{color:#d3d6dc}.ru.b i{color:#d08a4a}.ru div{flex:1;min-width:0}.ru b{display:block;font-size:21px}.ru small{display:block;font-size:15px;color:rgba(255,255,255,.55)}
.ru em{font:900 32px T;font-style:italic}
.boosts small{font-size:14px;color:rgba(255,255,255,.5)}
/* finale */
.podium{display:flex;align-items:flex-end;justify-content:center;gap:22px;margin-top:70px}
.step{display:flex;flex-direction:column;align-items:center;width:270px}.step b{font:900 36px T;margin-top:22px}.step>span:not(.av){font:700 24px T;color:rgba(255,255,255,.6);margin:4px 0 16px}
.blk{width:100%;display:flex;align-items:flex-start;justify-content:center;font:900 96px/1.3 T;font-style:italic;border-radius:18px 18px 0 0;color:#0b0b11}
.s1 .blk{height:330px;background:linear-gradient(#f2c94c,#a4832a)}.s2 .blk{height:240px;background:linear-gradient(#e6e8ec,#8f939b)}.s3 .blk{height:180px;background:linear-gradient(#e0a067,#8c5528)}
.fin .lede{text-align:center;margin-top:44px}
`;
const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + esc(LEAGUE) + " " + SEASON + " season wrap</title><style>" + CSS + "</style></head><body>" + pages.map((p) => p.html).join("") + "</body></html>";

/* ---------- render ---------- */
async function main() {
  let pw;
  for (const name of ["playwright", "playwright-core"]) { try { pw = require(name); break; } catch (e) { /* next */ } }
  if (!pw) throw new Error("Playwright is not installed");
  fs.mkdirSync(OUT, { recursive: true });
  const T = { ".html": "text/html", ".woff2": "font/woff2", ".webp": "image/webp" };
  const srv = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split("?")[0]);
    if (u === "/__wrap.html") { r.writeHead(200, { "content-type": "text/html" }); return r.end(html); }
    const f = path.join(ROOT, path.normalize(u).replace(/^([/\\])+/, ""));
    if (!f.startsWith(ROOT + path.sep)) { r.writeHead(403); return r.end(); }
    fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { "content-type": T[path.extname(f)] || "application/octet-stream" }); r.end(b); });
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const base = "http://127.0.0.1:" + srv.address().port;
  const browser = await pw.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
    await page.route((u) => !u.toString().startsWith(base), (r) => r.abort());
    await page.goto(base + "/__wrap.html", { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    fs.readdirSync(OUT).filter((f) => /\.(png|pdf)$/.test(f)).forEach((f) => fs.unlinkSync(path.join(OUT, f)));
    for (const p of pages) await (await page.$("[id=\"" + p.key + "\"]")).screenshot({ path: path.join(OUT, p.key + ".png") });
    await page.pdf({ path: path.join(OUT, LEAGUE.toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-" + SEASON + "-season-wrap.pdf"), width: "1080px", height: "1350px", printBackground: true });
    fs.writeFileSync(path.join(OUT, "index.html"), html.replace(/url\(fonts\//g, "url(../../fonts/").replace(/src="photos\//g, 'src="../../photos/'));
    console.log("wrote " + pages.length + " pages to " + path.relative(ROOT, OUT));
  } finally { await browser.close(); srv.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
