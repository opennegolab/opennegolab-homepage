// 이미 풀고 있는 문제가 있으면 다음 선택에서 제외합니다.
export function randomQuestion(questions, previous) {
  const choices = questions.filter(question => question !== previous);
  const pool = choices.length ? choices : questions;
  return pool[Math.floor(Math.random() * pool.length)];
}

/* 최근에 낸 문제는 잠시 쉬게 한다 (운영자 요청 — 같은 문제가 자꾸 나오는 느낌이 없게).
   학습마다(key) 최근에 낸 문제 표시(id)를 이 기기에 적어 두고, 그 안에 없는 문제에서 고른다.
   keep: 몇 문제 동안 다시 내지 않을지 (기본은 문제 수의 60%, 많아야 30) — 판을 넘어서도 이어진다 */
const RECENT = 'haru.recent.v1';
function readRecent() {
  try { return JSON.parse(localStorage.getItem(RECENT) || '{}') || {}; } catch { return {}; }
}
export function freshQuestion(key, questions, idOf = question => JSON.stringify(question), keep) {
  if (!questions.length) return undefined;
  const all = readRecent();
  const recent = Array.isArray(all[key]) ? all[key] : [];
  const limit = Math.min(questions.length - 1, keep ?? Math.min(30, Math.floor(questions.length * .6)));
  const resting = new Set(limit > 0 ? recent.slice(-limit) : []);
  let pool = questions.filter(question => !resting.has(idOf(question)));
  if (!pool.length) pool = questions.filter(question => idOf(question) !== recent.at(-1));
  if (!pool.length) pool = questions;
  const picked = pool[Math.floor(Math.random() * pool.length)];
  const id = idOf(picked);
  all[key] = [...recent.filter(x => x !== id), id].slice(-40);
  try { localStorage.setItem(RECENT, JSON.stringify(all)); } catch {}
  return picked;
}
