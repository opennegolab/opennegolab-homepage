/* 에잇블록 전략 설계(/eightblock)의 여덟 블록 문장 — 시뮬레이터에 보관된 최신 공개 문장을 1분마다 읽어 온다.
   읽지 못하거나, 내용이 이상하거나, 페이지에 든 문장(EMBEDDED)보다 오래된 버전이면 null → 페이지에 든 문장을 그대로 쓴다.
   페이지의 문장을 새 버전으로 고칠 때 EMBEDDED도 함께 올린다. */
const crypto = require("crypto");
const URL_ = process.env.LOGIC_URL || "https://ai.opennegolab.com/api/logic/public";
const EMBEDDED = 3;
let blocks = null, tag = "", failed = false;

const split = t => String(t || "").trim().split(/\n\s*\n(?=Block \d\.)/).map(s => s.trim());
function parse(d) {
  if (!d || !Number.isInteger(d.version) || typeof d.public !== "string") throw new Error("모양이 다름");
  const hash = crypto.createHash("sha256").update(JSON.stringify({ public: d.public }), "utf8").digest("hex").slice(0, 16);
  const b = split(d.public);
  if (hash !== d.hash || b.length !== 8 || !b.every((s, i) => s.startsWith(`Block ${i + 1}.`) && s.length > 40)) throw new Error("내용이 온전하지 않음");
  return d.version > EMBEDDED ? b : null;
}
async function refresh() {
  try {
    const r = await fetch(URL_, { headers: tag ? { "if-none-match": tag } : {}, redirect: "error", signal: AbortSignal.timeout(4000) });
    if (r.status !== 304) {
      if (!r.ok) throw new Error("응답 " + r.status);
      blocks = parse(await r.json());
      tag = r.headers.get("etag") || "";
    }
    failed = false;
  } catch (e) {
    if (!failed) console.warn("[eightblock] 문장을 읽지 못해 쓰던 문장을 계속 씁니다:", e.message);
    failed = true;
  }
}
refresh();
setInterval(refresh, 60000).unref();
module.exports = { now: () => blocks };
