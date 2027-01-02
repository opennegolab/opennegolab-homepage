/* ============================================================
   방문 기록 — 모으고, 세고, 보여준다.

   GA4 는 데이터는 정확한데 화면이 복잡하다. 여기서는 홈페이지 운영에
   실제로 필요한 숫자만 뽑아서 한 화면에 보여준다. GA 를 대신하는 게
   아니라, 매일 열어 보는 용도다.

   저장
     DATABASE_URL 이 있으면 PostgreSQL 에 남긴다 (시뮬레이터가 쓰는 그 DB).
     없으면 메모리에만 담는다 — 서버가 다시 뜨면 사라지므로, 화면에도
     그렇게 적어 준다. 설정을 깜빡했을 때 숫자를 믿어 버리면 안 된다.

   개인정보
     IP 주소는 저장하지 않는다. 날짜·IP·브라우저를 한 덩어리로 해시해서
     16자만 남긴다. 같은 사람이 하루에 몇 번 왔는지는 셀 수 있지만,
     그 값으로 사람을 되짚을 수는 없고 날짜가 바뀌면 값도 달라진다.

   환경변수
     DATABASE_URL    (선택) 없으면 메모리 모드. 못 붙으면 그 이유를 화면에 띄운다
     STATS_PASSWORD  (필수) 이게 없으면 통계 화면 자체를 열지 않는다
     STATS_SALT      (선택) 방문자 구분값에 섞는 소금. 없으면 기동할 때 새로 만든다
   ============================================================ */
const crypto = require("crypto");

const KINDS = new Set(["view", "inquiry_open", "generate_lead", "simulator_click"]);
const KEEP_DAYS = 400;

/* 홈페이지가 아닌 화면 — 같은 서버에 있어도 홈페이지 방문자로 세지 않는다.
   하루랑(/haru)·타자 연습(/typing)·초등 공부방(/grade1-learning)은 아이들이 쓰는
   별도 서비스라 숫자에 섞이면 안 된다. 그 아래 없는 주소로 들어오면 서버가 홈페이지를
   대신 보여 주는데, 그때도 홈페이지 방문으로 세지 않도록 서버에서 한 번 더 거른다.
   아래 SQL 의 NOT_HOMEPAGE_SQL 과 반드시 같은 규칙이어야 한다 */
const NOT_HOMEPAGE = /^\/(haru|typing|grade1-learning|stats|api)(\/|\.|$)/i;
const NOT_HOMEPAGE_SQL = "^/(haru|typing|grade1-learning|stats|api)(/|\\.|$)";

/* ---------- 저장소 ---------- */
let pool = null;
let connecting = null;
let lastTry = 0;
let note = "";                 /* 메모리 모드로 떨어졌을 때 그 이유. 화면에 그대로 보여 준다 */
const memory = [];
const MEM_MAX = 20000;

const TABLE = `
  CREATE TABLE IF NOT EXISTS hp_hits (
    id      BIGSERIAL PRIMARY KEY,
    at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    kind    TEXT NOT NULL,
    path    TEXT,
    ref     TEXT,
    device  TEXT,
    visitor TEXT
  )`;

/* DB 주소에 sslmode=require·ssl=true 같은 값이 붙어 있으면 pg 는 그 값을 아래 ssl 설정보다
   우선한다. 그러면 "SSL 없이 다시 해보기"가 실제로는 또 SSL 로 붙어, SSL 을 받지 않는 DB 에서
   두 번 다 실패한다. 그래서 주소에서 SSL 관련 값은 떼고, 쓸지 말지는 여기서만 정한다 */
function withoutSslParams(url) {
  url = String(url || "");
  const q = url.indexOf("?", url.lastIndexOf("@") + 1);   /* 비밀번호 안의 ? 는 건드리지 않는다 */
  if (q < 0) return url;
  const keep = url.slice(q + 1).split("&")
    .filter(kv => kv && !/^(sslmode|ssl|uselibpqcompat)=/i.test(kv));
  return url.slice(0, q) + (keep.length ? "?" + keep.join("&") : "");
}

function makePool(useSsl) {
  const { Pool } = require("pg");
  const p = new Pool({
    connectionString: withoutSslParams(process.env.DATABASE_URL),
    max: 3,
    connectionTimeoutMillis: 8000,
    ssl: useSsl ? { rejectUnauthorized: false } : false,   /* false 도 꼭 적는다 — 없으면 PGSSLMODE 환경변수를 따른다 */
  });
  p.on("error", e => console.error("통계 DB 풀 오류:", e && e.message));
  return p;
}

async function connect() {
  const url = process.env.DATABASE_URL;
  if (!url) { note = "DATABASE_URL 환경변수가 없습니다."; return null; }
  try { require.resolve("pg"); }
  catch { note = "pg 모듈이 없습니다. 설치 명령(npm install)이 실행됐는지 확인해 주세요."; return null; }

  /* 클라우드타입 내부 DB 는 SSL 을 받지 않고, 외부 관리형 DB 는 대개 요구한다.
     주소만 보고 맞히려다 틀리면 조용히 메모리 모드로 떨어져 원인을 찾기 어렵다.
     그래서 한 번 해보고 안 되면 반대로 한 번 더 해본다 */
  const guess = !/localhost|127\.0\.0\.1|@postgresql:|\.svc|sslmode=disable/i.test(url);
  const fails = [];
  for (const useSsl of [guess, !guess]) {
    let p;
    try {
      p = makePool(useSsl);
      await p.query(TABLE);
      await p.query(`CREATE INDEX IF NOT EXISTS hp_hits_at_idx ON hp_hits (at)`);
      /* 광고 표시(utm) 칸 — 2026-12 추가. 기존 기록은 그대로 두고 칸만 더한다 */
      await p.query(`ALTER TABLE hp_hits ADD COLUMN IF NOT EXISTS utm_source TEXT,
                       ADD COLUMN IF NOT EXISTS utm_medium TEXT, ADD COLUMN IF NOT EXISTS utm_campaign TEXT,
                       ADD COLUMN IF NOT EXISTS utm_content TEXT`);
      note = "";
      console.log("통계: DB 연결 완료 (SSL " + (useSsl ? "사용" : "미사용") + ")");
      return p;
    } catch (e) {
      /* 두 번 다 실패하면 둘 다 보여 준다 — 마지막 것만 보이면 진짜 원인이 가려진다 */
      fails.push("SSL " + (useSsl ? "사용" : "미사용") + ": " + ((e && e.message) || String(e)));
      if (p) { try { await p.end(); } catch {} }
    }
  }
  note = "DB에 연결하지 못했습니다 — " + fails.join(" / ");
  console.error("통계:", note);
  return null;
}

/* 연결은 한 번만 시도하되, 실패했으면 1분 뒤에 다시 해본다.
   서버가 뜰 때 DB 가 잠깐 늦게 준비되는 경우가 있는데, 그때 한 번 실패했다고
   끝까지 메모리 모드로 남아 있으면 안 된다 */
function store() {
  if (pool) return Promise.resolve(pool);
  if (connecting) return connecting;
  if (Date.now() - lastTry < 60000) return Promise.resolve(null);
  lastTry = Date.now();
  connecting = connect().then(async p => {
    pool = p;
    connecting = null;
    /* 연결되기 전에 메모리에 쌓인 게 있으면 옮겨 담는다 */
    if (p && memory.length) {
      const pending = memory.splice(0, memory.length);
      for (const r of pending) {
        try {
          await p.query(`INSERT INTO hp_hits (at, kind, path, ref, device, visitor, utm_source, utm_medium, utm_campaign, utm_content)
                         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [r.at, r.kind, r.path, r.ref, r.device, r.visitor, r.utm_source, r.utm_medium, r.utm_campaign, r.utm_content]);
        } catch (e) { /* 한 줄 못 옮겼다고 나머지를 포기할 일은 아니다 */ }
      }
      console.log("통계: 메모리에 있던 " + pending.length + "건을 DB로 옮겼다");
    }
    return p;
  });
  return connecting;
}

/* ---------- 들어온 요청에서 필요한 것만 뽑기 ---------- */
const BOT = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|headless|monitor|curl|wget|python-requests|axios|okhttp|phantom|lighthouse|pingdom|uptime/i;

/* 해시에 섞는 값. 따로 정해 두지 않으면 서버가 뜰 때 하나 만든다 —
   서버가 재시작되면 값이 달라져 순방문자가 다시 세어지지만, 그래도
   IP 를 그대로 두는 것보다 낫다 */
const SALT = process.env.STATS_SALT || crypto.randomBytes(16).toString("hex");

function clientIp(req) {
  return (req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
         (req.socket && req.socket.remoteAddress) || "";
}

function today(d) {
  /* 한국 시간 기준 날짜. 서버가 어느 시간대에 있든 소장님이 보는 날짜와 맞춘다 */
  return new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

function visitorId(req, when) {
  const raw = today(when) + "|" + clientIp(req) + "|" + (req.headers["user-agent"] || "") + "|" + SALT;
  return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16);
}

/* 유입 경로 — 도메인만 남기고, 아는 곳은 알아보기 쉬운 이름으로 바꾼다 */
const SOURCES = [
  [/(^|\.)naver\.com$/, "네이버"],
  [/(^|\.)google\./, "구글"],
  [/(^|\.)daum\.net$|(^|\.)kakao\.com$/, "다음·카카오"],
  [/(^|\.)bing\.com$/, "빙"],
  [/(^|\.)instagram\.com$/, "인스타그램"],
  [/(^|\.)facebook\.com$|(^|\.)fb\./, "페이스북"],
  [/(^|\.)linkedin\.com$|lnkd\.in$/, "링크드인"],
  [/(^|\.)youtube\.com$|youtu\.be$/, "유튜브"],
  [/(^|\.)threads\.(net|com)$/, "스레드"],
  [/(^|\.)tistory\.com$/, "티스토리"],
  [/(^|\.)brunch\.co\.kr$/, "브런치"],
];

function refName(ref) {
  if (!ref) return "직접 방문";
  let host;
  try { host = new URL(ref).hostname.toLowerCase().replace(/^www\./, ""); }
  catch { return "직접 방문"; }
  if (/(^|\.)opennegolab\.com$/.test(host)) return "홈페이지에서";   /* 우리 사이트 안에서 옮겨 다닌 것 (홈 → 랜딩 등) */
  for (const [re, name] of SOURCES) if (re.test(host)) return name;
  return host;
}

function deviceOf(ua) {
  if (!ua) return "기타";
  if (/iPad|Tablet/i.test(ua)) return "태블릿";
  if (/Mobi|Android|iPhone/i.test(ua)) return "모바일";
  return "데스크톱";
}

/* ---------- 기록 ---------- */
const seen = new Map();          /* 같은 곳에서 쏟아지는 요청 막기 */
function tooMany(ip) {
  const now = Date.now();
  const list = (seen.get(ip) || []).filter(t => now - t < 60000);
  if (list.length >= 60) { seen.set(ip, list); return true; }
  list.push(now);
  seen.set(ip, list);
  if (seen.size > 5000) seen.clear();
  return false;
}

/* 광고 표시(utm) 다듬기 — 글자 수를 자르고 제어 문자를 뺀다. 없으면 null */
function utmOf(u) {
  const clean = v => {
    const s = String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80);
    return s || null;
  };
  u = u && typeof u === "object" ? u : {};
  return { utm_source: clean(u.source), utm_medium: clean(u.medium), utm_campaign: clean(u.campaign), utm_content: clean(u.content) };
}

async function record(req, body) {
  const ua = req.headers["user-agent"] || "";
  if (BOT.test(ua)) return;                       /* 검색엔진 수집기는 방문자가 아니다 */
  if (isMine(req)) return;                        /* 운영자 본인 기기는 세지 않는다 */
  const kind = String(body.kind || "");
  if (!KINDS.has(kind)) return;
  if (NOT_HOMEPAGE.test(String(body.path || ""))) return;
  if (tooMany(clientIp(req))) return;

  const when = new Date();
  const row = {
    at: when,
    kind,
    path: String(body.path || "/").slice(0, 200),
    ref: refName(String(body.ref || "")),
    device: deviceOf(ua),
    visitor: visitorId(req, when),
    ...utmOf(body.utm),
  };

  const p = await store();
  if (p) {
    try {
      await p.query(
        `INSERT INTO hp_hits (at, kind, path, ref, device, visitor, utm_source, utm_medium, utm_campaign, utm_content)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [row.at, row.kind, row.path, row.ref, row.device, row.visitor, row.utm_source, row.utm_medium, row.utm_campaign, row.utm_content]);
      return;
    } catch (e) {
      console.error("통계 기록 실패:", e && e.message);   /* 기록이 안 돼도 방문자에게는 영향 없다 */
    }
  }
  memory.push(row);
  if (memory.length > MEM_MAX) memory.splice(0, memory.length - MEM_MAX);
}

/* ---------- 집계 ----------
   DB 든 메모리든 원본 줄을 그대로 받아 와서 계산은 한 곳에서 한다.
   집계 SQL 을 따로 쓰면 두 모드의 숫자가 어긋날 수 있다. 규모가 작아서
   30일치를 가져와 세도 부담이 없다 */
async function rowsSince(since) {
  const p = await store();
  if (p) {
    try {
      const r = await p.query(
        `SELECT at, kind, path, ref, device, visitor, utm_source, utm_medium, utm_campaign, utm_content FROM hp_hits
          WHERE at >= $1 AND (path IS NULL OR path !~* $2) ORDER BY at`, [since, NOT_HOMEPAGE_SQL]);
      return { rows: r.rows, mode: "db" };
    } catch (e) {
      console.error("통계 조회 실패:", e && e.message);
      note = "DB에서 읽지 못했습니다 — " + (e && e.message);
    }
  }
  return { rows: memory.filter(r => r.at >= since && !NOT_HOMEPAGE.test(r.path || "")), mode: "memory" };
}

/* 페이지 이름 — 주소를 사람이 알아보는 이름으로. 홈과 시뮬레이터 랜딩이 섞이지 않게 나눠 본다 */
function pageName(path) {
  const p = String(path || "/").replace(/\/index\.html$/i, "/").replace(/\.html$/i, "").replace(/(.)\/$/, "$1").toLowerCase();
  if (p === "/" || p === "") return "홈페이지";
  if (p === "/simulator") return "시뮬레이터 랜딩";
  if (p === "/privacy") return "개인정보처리방침";
  if (p === "/eightblock") return "에잇블록 전략 설계";
  if (p === "/thirdtable") return "써드테이블 소개";
  return "기타 (" + p.slice(0, 40) + ")";
}

function countTop(rows, key, limit) {
  const m = new Map();
  for (const r of rows) m.set(r[key], (m.get(r[key]) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit)
    .map(([name, n]) => ({ name, n }));
}

function summarize(rows, days) {
  const from = today(new Date(Date.now() - (days - 1) * 86400000));
  const inRange = rows.filter(r => today(new Date(r.at)) >= from);
  const views = inRange.filter(r => r.kind === "view");
  return {
    방문자: new Set(views.map(r => r.visitor)).size,
    조회수: views.length,
    문의창: inRange.filter(r => r.kind === "inquiry_open").length,
    문의접수: inRange.filter(r => r.kind === "generate_lead").length,
    시뮬레이터: inRange.filter(r => r.kind === "simulator_click").length,
  };
}

/* 광고별 — utm 이 붙어 들어온 기록만 캠페인(또는 소재)마다 묶어 센다. 최근 30일.
   방문자는 다른 표와 같은 방식(하루마다 바뀌는 구분값)이라 '방문한 날 수'에 가깝다 */
function byAd(rows, withContent) {
  const m = new Map();
  for (const r of rows) {
    if (!r.utm_source) continue;
    const parts = [r.utm_source, r.utm_medium, r.utm_campaign].filter(Boolean);
    let name = parts.join(" / ");
    if (withContent) { if (!r.utm_content) continue; name += " · " + r.utm_content; }
    if (!m.has(name)) m.set(name, { name, who: new Set(), 조회수: 0, 체험클릭: 0, 문의창: 0, 문의접수: 0 });
    const a = m.get(name);
    if (r.kind === "view") { a.조회수++; a.who.add(r.visitor); }
    else if (r.kind === "simulator_click") a.체험클릭++;
    else if (r.kind === "inquiry_open") a.문의창++;
    else if (r.kind === "generate_lead") a.문의접수++;
  }
  return [...m.values()].map(a => ({ name: a.name, 방문자: a.who.size, 조회수: a.조회수, 체험클릭: a.체험클릭, 문의창: a.문의창, 문의접수: a.문의접수 }))
    .sort((x, y) => y.방문자 - x.방문자 || y.체험클릭 - x.체험클릭).slice(0, 15);
}

/* 통계 화면은 홈페이지와 시뮬레이터 랜딩(/simulator)을 탭으로 나눠 본다.
   scope "sim" = 시뮬레이터 랜딩 기록만, 그 밖("home") = 시뮬레이터 랜딩을 뺀 나머지 */
const isSim = r => pageName(r.path) === "시뮬레이터 랜딩";

async function summary(scope) {
  scope = scope === "sim" ? "sim" : "home";
  const since = new Date(Date.now() - 30 * 86400000);
  const { rows: all, mode } = await rowsSince(since);
  const rows = all.filter(r => scope === "sim" ? isSim(r) : !isSim(r));
  const views = rows.filter(r => r.kind === "view");

  /* 최근 30일 일별 — 하루도 빠짐없이 채운다. 방문이 없던 날이 빠지면 그래프가 거짓말을 한다 */
  const byDay = new Map();
  for (const r of views) {
    const d = today(new Date(r.at));
    if (!byDay.has(d)) byDay.set(d, new Set());
    byDay.get(d).add(r.visitor);
  }
  const daily = [];
  for (let i = 29; i >= 0; i--) {
    const d = today(new Date(Date.now() - i * 86400000));
    daily.push({ 날짜: d, 방문자: byDay.has(d) ? byDay.get(d).size : 0 });
  }

  const 어제 = today(new Date(Date.now() - 86400000));
  const 어제행 = rows.filter(r => today(new Date(r.at)) === 어제);

  return {
    범위: scope,
    저장방식: mode,
    저장이유: mode === "db" ? "" : note,
    기준시각: new Date().toISOString(),
    오늘: summarize(rows, 1),
    어제: {
      방문자: new Set(어제행.filter(r => r.kind === "view").map(r => r.visitor)).size,
      조회수: 어제행.filter(r => r.kind === "view").length,
      문의창: 어제행.filter(r => r.kind === "inquiry_open").length,
      문의접수: 어제행.filter(r => r.kind === "generate_lead").length,
      시뮬레이터: 어제행.filter(r => r.kind === "simulator_click").length,
    },
    최근7일: summarize(rows, 7),
    최근30일: summarize(rows, 30),
    일별: daily,
    유입경로: countTop(views, "ref", 10),
    페이지별: countTop(views.map(r => ({ page: pageName(r.path) })), "page", 6),
    기기: countTop(views, "device", 4),
    광고별: byAd(rows, false),
    소재별: byAd(rows, true),
  };
}

/* ---------- 오래된 기록 정리 ---------- */
async function prune() {
  const p = await store();
  if (!p) return;
  try { await p.query(`DELETE FROM hp_hits WHERE at < now() - interval '${KEEP_DAYS} days'`); }
  catch (e) { console.error("통계 정리 실패:", e && e.message); }
}

/* ---------- 통계 화면 접근 ----------
   브라우저 기본 비밀번호 창(Basic 인증) 대신 로그인 화면을 쓴다.
   팝업은 휴대폰에서 불편하고 로그아웃할 방법도 없다.

   로그인하면 서명한 쪽지(쿠키)를 하나 준다. 서버에 아무것도 저장하지 않아서
   재배포해도 로그인이 풀리지 않고, 비밀번호를 바꾸면 서명이 어긋나
   기존 쪽지가 한꺼번에 무효가 된다 */
const COOKIE = "onl_stats";
const DAYS = 30;

function configured() { return !!process.env.STATS_PASSWORD; }

/* 길이가 다르면 timingSafeEqual 이 예외를 던지므로 먼저 확인한다.
   비교 시간으로 값을 짐작하지 못하게 하는 게 목적이다 */
function same(a, b) {
  const A = Buffer.from(String(a)), B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

function sign(exp) {
  return crypto.createHmac("sha256", String(process.env.STATS_PASSWORD))
    .update(String(exp)).digest("hex").slice(0, 32);
}

function newTicket() {
  const exp = Date.now() + DAYS * 86400 * 1000;
  return exp + "." + sign(exp);
}

function validTicket(t) {
  const m = /^(\d{10,16})\.([0-9a-f]{32})$/.exec(String(t || ""));
  if (!m) return false;
  if (Number(m[1]) < Date.now()) return false;          /* 기한이 지났다 */
  return same(m[2], sign(m[1]));
}

function readCookie(req, name) {
  const raw = req.headers.cookie || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function authorized(req) {
  return configured() && validTicket(readCookie(req, COOKIE));
}

/* ---------- 운영자 본인 기기 빼기 ----------
   통계 화면에 로그인한 기기에는 "내 기기" 표시(쿠키)를 남기고, 그 기기에서 온 방문은
   기록하지 않는다. IP 로 거르지 않는 이유 — IP 는 저장하지 않기로 했고, 휴대폰은
   IP 가 자주 바뀐다. 로그아웃해도 표시는 남는다 (로그아웃했다고 다시 세면 안 된다).
   통계 화면의 버튼으로 끄고 켤 수 있다 */
const ME = "onl_me";
const ME_DAYS = 730;

function isMine(req) {
  const v = readCookie(req, ME);
  if (v === "0") return false;                    /* 일부러 꺼 둔 기기 */
  return v === "1" || authorized(req);
}

function meCookie(req, on) {
  const https = (req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https";
  return ME + "=" + (on ? "1" : "0") + "; Path=/; Max-Age=" + ME_DAYS * 86400 +
    "; HttpOnly; SameSite=Lax" + (https ? "; Secure" : "");
}

/* 꺼 두면 로그인해 있어도 센다 — 내 방문으로 기록이 잘 되는지 시험할 때 쓴다 */
function setMine(req, on) { return meCookie(req, on); }

/* 통계 화면을 열 때: 지금 이 기기를 빼고 있는지, 그리고 표시가 아직 없으면 새로 붙일 쿠키.
   이 기능 전에 로그인해 둔 기기도 다음에 화면을 열면 "내 기기"가 된다 */
function mineState(req) {
  const v = readCookie(req, ME);
  return { mine: v !== "0", cookie: v === "1" || v === "0" ? null : meCookie(req, true) };
}

/* 클라우드타입은 앞단에서 HTTPS 를 받아 뒤로는 평문으로 넘긴다.
   그래서 실제 접속이 https 였는지는 이 헤더로 판단한다 */
function cookieHeader(req, value, maxAge) {
  const https = (req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https";
  return COOKIE + "=" + encodeURIComponent(value) +
    "; Path=/; Max-Age=" + maxAge + "; HttpOnly; SameSite=Lax" + (https ? "; Secure" : "");
}

/* 비밀번호를 계속 넣어 보는 걸 막는다 */
const tries = new Map();
function tooManyTries(ip) {
  const now = Date.now();
  const list = (tries.get(ip) || []).filter(t => now - t < 10 * 60 * 1000);
  if (list.length >= 10) { tries.set(ip, list); return true; }
  list.push(now);
  tries.set(ip, list);
  if (tries.size > 2000) tries.clear();
  return false;
}

function login(req, password) {
  if (!configured()) return { ok: false, message: "통계 화면이 아직 설정되지 않았습니다." };
  if (tooManyTries(clientIp(req))) {
    return { ok: false, message: "너무 여러 번 시도했습니다. 10분 뒤에 다시 해주세요." };
  }
  if (!same(String(password || ""), process.env.STATS_PASSWORD)) {
    return { ok: false, message: "비밀번호가 맞지 않습니다." };
  }
  /* 로그인하면 이 기기를 "내 기기"로 표시한다. 일부러 꺼 둔 기기는 그대로 둔다 */
  const cookies = [cookieHeader(req, newTicket(), DAYS * 86400)];
  if (readCookie(req, ME) !== "0") cookies.push(meCookie(req, true));
  return { ok: true, cookie: cookies };
}

function logout(req) { return cookieHeader(req, "", 0); }

module.exports = { record, summary, prune, configured, authorized, login, logout, setMine, mineState };
