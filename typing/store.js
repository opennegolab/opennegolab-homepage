/* ============================================================
   타자 연습 — 채점과 문제 불러오기 (브라우저 쪽)

   문제는 서버에 문제집별로 있다 (typing-api.js). 누가 어느 기기로 접속하든 같은 문제가 나온다.
   채점(Levenshtein 편집거리)과 섞기는 여기, 브라우저 안에서 한다.
   ============================================================ */
(function (root) {
  "use strict";


  /* ---------- 글자 다듬기 ----------
     유니코드 정규화(NFC) — 같은 '가'라도 자모를 따로 담아 보내는 기기가 있다.
     앞뒤 공백은 지우고, 연달아 친 공백은 하나로 본다.
     점수에는 띄어쓰기·문장부호(쉼표·마침표·물음표 등)를 넣지 않는다 (운영자 요청) — 아래 ignorable */
  function clean(s) {
    return String(s == null ? "" : s).normalize("NFC")
      .replace(/[​-‍﻿]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }
  const chars = s => Array.from(s);   /* 한글 음절 하나 = 한 글자 */
  /* 채점에서 빼는 글자: 띄어쓰기와 문장부호 */
  const ignorable = c => /[\s\p{P}\p{S}]/u.test(c) && !/[+\-=×÷]/.test(c);
  /* 두 글자 줄의 편집거리 (점수용) */
  function distance(a, b) {
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = row;
    }
    return prev[b.length];
  }

  /* ---------- 채점 ----------
     Levenshtein 편집거리로 점수를 내고, 같은 표를 거꾸로 따라가며
     어느 글자가 틀렸고(sub) 빠졌고(del) 더 들어갔는지(ins) 표시한다 */
  function compare(answer, input) {
    const a = chars(answer), b = chars(input);
    const n = a.length, m = b.length;
    /* 틀린 글자 표시용 정렬 — 띄어쓰기·문장부호를 빼거나 더한 것은 거의 비용 없이 (그래서 글자끼리 줄이 맞는다) */
    const skip = c => ignorable(c) ? 0.01 : 1;
    const step = (x, y) => x === y ? 0 : (ignorable(x) && ignorable(y) ? 0.01 : 1);
    const d = [];
    for (let i = 0; i <= n; i++) { d.push(new Array(m + 1).fill(0)); if (i) d[i][0] = d[i - 1][0] + skip(a[i - 1]); }
    for (let j = 1; j <= m; j++) d[0][j] = d[0][j - 1] + skip(b[j - 1]);
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        d[i][j] = Math.min(d[i - 1][j] + skip(a[i - 1]), d[i][j - 1] + skip(b[j - 1]), d[i - 1][j - 1] + step(a[i - 1], b[j - 1]));
      }
    }
    const near = (x, y) => Math.abs(x - y) < 1e-9;
    const ops = [];
    let i = n, j = m;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && a[i - 1] === b[j - 1] && near(d[i][j], d[i - 1][j - 1])) { ops.push({ t: "eq", a: a[i - 1], u: b[j - 1] }); i--; j--; }
      else if (i > 0 && j > 0 && near(d[i][j], d[i - 1][j - 1] + step(a[i - 1], b[j - 1]))) { ops.push({ t: "sub", a: a[i - 1], u: b[j - 1] }); i--; j--; }
      else if (i > 0 && near(d[i][j], d[i - 1][j] + skip(a[i - 1]))) { ops.push({ t: "del", a: a[i - 1] }); i--; }
      else { ops.push({ t: "ins", u: b[j - 1] }); j--; }
    }
    ops.reverse();
    /* 띄어쓰기·문장부호만 다른 곳은 틀린 표시를 하지 않는다 (quiet) */
    for (const o of ops) {
      if (o.t !== "eq" && [o.a, o.u].filter(c => c !== undefined).every(ignorable)) o.quiet = true;
    }
    /* 점수는 띄어쓰기·문장부호를 뺀 글자끼리 */
    const ca = a.filter(c => !ignorable(c)), cb = b.filter(c => !ignorable(c));
    const dist = distance(ca, cb);
    const len = Math.max(ca.length, cb.length);
    const score = len === 0 ? 100 : Math.round(Math.max(0, 1 - dist / len) * 100);
    return { score, dist, ops };
  }

  function feedback(score) {
    if (score === 100) return "정답이에요! 잘했어요.";
    if (score >= 80) return "거의 맞았어요!";
    if (score >= 50) return "조금 더 연습해 봐요.";
    if (score > 0) return "천천히 다시 해 봐요.";
    return "괜찮아요. 다음 문제에 도전해요.";
  }

  /* 허용 정답 여러 개 중 가장 점수가 높은 것으로 채점한다 */
  function grade(item, rawInput) {
    const input = clean(rawInput);
    const answers = item.mode === "qa" ? item.answers : [item.prompt];   /* 받아쓰기·보고 쓰기는 문장 그대로가 정답 */
    let best = null;
    for (const ans of answers) {
      const r = compare(clean(ans), input);
      if (!best || r.score > best.score || (r.score === best.score && r.dist < best.dist)) best = { ...r, answer: clean(ans) };
    }
    if (!best) best = { score: 0, dist: 0, ops: [], answer: "" };
    return { score: best.score, perfect: best.score === 100, answer: best.answer, input, ops: best.ops, feedback: feedback(best.score) };
  }

  /* 공평하게 섞기 (Fisher–Yates) */
  function randInt(n) {
    const c = root.crypto;
    if (c && c.getRandomValues) {
      const lim = Math.floor(0x100000000 / n) * n, buf = new Uint32Array(1);
      do { c.getRandomValues(buf); } while (buf[0] >= lim);
      return buf[0] % n;
    }
    return Math.floor(Math.random() * n);
  }
  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /* ---------- 저장 (서버) ----------
     문제는 서버(/api/typing/…)에 있다. 누가 어느 기기로 접속하든 같은 문제를 쓴다 */
  async function call(path, body, method) {
    const opt = body === undefined ? {} : { method: method || "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
    let r;
    const publicPractice = root.document?.documentElement.hasAttribute("data-haru");
    if (publicPractice && body !== undefined) throw new Error("공개 문제집은 읽기만 할 수 있어요.");
    /* 한글 공부 화면은 공개 기본 문제집 + 로그인한 보호자의 문제집을 읽는다 (/haru/practice-data) */
    const endpoint = publicPractice ? "/haru/practice-data" : "/api/typing";
    try { r = await fetch(endpoint + path, opt); }
    catch (e) { throw new Error("인터넷 연결을 확인해 주세요."); }
    let data = {};
    try { data = await r.json(); } catch (e) {}
    if (!r.ok || data.ok === false) throw new Error(data.message || "잠시 후 다시 해 주세요.");
    return data;
  }

  const store = {
    async status() { return call("/status"); },
    /* 문제집 — [{ id, name, counts: { dictation, qa } }] */
    async sets() { return (await call("/sets")).sets; },
    async createSet(name) { return (await call("/sets", { name })).set; },
    async renameSet(id, name) { return (await call("/sets/" + id, { name }, "PUT")).set; },
    async removeSet(id) { return (await call("/sets/" + id, {}, "DELETE")).removed; },
    /* 문제 */
    async list(setId, mode) { return (await call("/items?set=" + encodeURIComponent(setId) + "&mode=" + encodeURIComponent(mode))).items; },
    /* 여러 개 등록. 하나라도 잘못되면 아무것도 넣지 않는다 */
    async add(setId, mode, list, skipDuplicates) { return call("/items", { set: setId, mode, items: list, skipDuplicates: skipDuplicates !== false }); },
    async update(id, raw) { return (await call("/items/" + id, { prompt: raw.prompt, answers: raw.answers || [] }, "PUT")).item; },
    async remove(ids) { return (await call("/delete", { ids })).removed; },
    /* 출제 — 섞어서 고른다. ids 를 주면(오답 복습·다시 풀기) 그 문제들만 다시 섞는다 */
    /* mode: 'dictation' 받아쓰기, 'qa' 질문에 답하기, 'copy' 보고 쓰기, 'all' 받아쓰기·질문을 섞어서 */
    async pick(setId, mode, count, ids) {
      const modes = mode === "all" ? ["dictation", "qa"] : [mode];
      let pool = (await Promise.all(modes.map(m => this.list(setId, m)))).flat();
      if (Array.isArray(ids)) { const want = new Set(ids); pool = pool.filter(x => want.has(x.id)); }
      let picked = shuffle(pool);
      const n = count === "all" ? Infinity : Number(count);
      if (Number.isFinite(n) && n > 0 && !Array.isArray(ids)) {
        /* 최근 판에 나온 문제는 뒤로 미뤄, 문제집을 한 바퀴 돈 뒤에야 다시 나오게 한다
           (운영자 요청 — 같은 문제가 반복되는 느낌이 없게. 이 기기 localStorage 'haru.recent.v1') */
        const KEY = "typing:" + setId + ":" + mode;
        let all = {};
        try { all = JSON.parse(localStorage.getItem("haru.recent.v1") || "{}") || {}; } catch (e) {}
        const recent = Array.isArray(all[KEY]) ? all[KEY] : [];
        const order = new Map(recent.map((id, k) => [id, k]));
        const fresh = picked.filter(x => !order.has(x.id));
        const seen = picked.filter(x => order.has(x.id)).sort((a, b) => order.get(a.id) - order.get(b.id));   /* 오래전에 나온 것부터 */
        picked = shuffle([...fresh, ...seen].slice(0, Math.floor(n)));
        const now = picked.map(x => x.id);
        all[KEY] = [...recent.filter(id => !now.includes(id)), ...now].slice(-300);
        try { localStorage.setItem("haru.recent.v1", JSON.stringify(all)); } catch (e) {}
      } else if (Number.isFinite(n) && n > 0) picked = picked.slice(0, Math.floor(n));
      return picked;
    },
  };

  /* 계산 문제인지 — '9 + 6 = ?' 처럼 숫자와 기호로 쓴 질문 (화면 위 표시를 '수학'으로) */
  function isMath(prompt) { return /^\s*\d+\s*[-+×x*÷/]\s*\d+\s*=\s*\?\s*$/.test(prompt || ""); }

  /* ---------- 수학 — 단계에 맞춰 덧셈·뺄셈 문제를 그때그때 만든다 (보호자가 넣을 필요 없음) ----------
     1단계: 한 자리끼리, 받아올림·받아내림 없이      3 + 4, 8 - 5   (답 0~9)
     2단계: 받아올림·받아내림                        7 + 6, 13 - 5
     3단계: 두 자리와 한 자리 (반쯤은 받아올림·받아내림) 47 + 8, 52 - 7, 34 + 5 */
  const between = (a, b) => a + randInt(b - a + 1);
  function mathOne(level) {
    const plus = randInt(2) === 0;
    if (level === 1) {
      if (plus) { const a = between(1, 8); return [a, "+", between(1, 9 - a)]; }
      const a = between(2, 9); return [a, "-", between(1, a)];
    }
    if (level === 2) {
      if (plus) { const a = between(2, 9); return [a, "+", between(10 - a, 9)]; }   /* 합이 10 이상 */
      const b = between(2, 9); return [10 + randInt(b), "-", b];                  /* 십몇 - 한 자리, 일의 자리가 모자람 */
    }
    const carry = randInt(2) === 0;
    if (plus) {
      if (carry) { const u = between(1, 9); return [between(1, 8) * 10 + u, "+", between(10 - u, 9)]; }
      const u = between(0, 8); return [between(1, 9) * 10 + u, "+", between(1, 9 - u)];
    }
    if (carry) { const u = between(0, 8); return [between(2, 9) * 10 + u, "-", between(u + 1, 9)]; }
    const u = between(1, 9); return [between(1, 9) * 10 + u, "-", between(1, u)];
  }
  /* count: 10·20, 'all' 이면 30문제. 같은 문제는 되도록 겹치지 않게 */
  function makeMath(level, count) {
    const n = count === "all" ? 30 : Math.max(1, Math.floor(Number(count)) || 10);
    /* 한 판 안에서 겹치지 않게, 그리고 지난 판들에 나온 문제(최근 40개)도 되도록 피한다
       (운영자 요청 — 같은 문제가 반복되는 느낌이 없게. 기록은 이 기기 localStorage 'haru.recent.v1') */
    const KEY = "calc:math" + level;
    let all = {};
    try { all = JSON.parse(localStorage.getItem("haru.recent.v1") || "{}") || {}; } catch (e) {}
    const recent = new Set(Array.isArray(all[KEY]) ? all[KEY] : []);
    const seen = new Set(), out = [];
    for (let tries = 0; out.length < n && tries < 3000; tries++) {
      const [a, op, b] = mathOne(level);
      const prompt = a + " " + op + " " + b + " = ?";
      if (seen.has(prompt) && tries < 2000) continue;
      if (recent.has(prompt) && tries < 600) continue;
      seen.add(prompt);
      out.push({ id: out.length + 1, mode: "qa", prompt, answers: [String(op === "+" ? a + b : a - b)] });
    }
    const now = out.map(x => x.prompt);
    all[KEY] = [...[...recent].filter(p => !now.includes(p)), ...now].slice(-40);
    try { localStorage.setItem("haru.recent.v1", JSON.stringify(all)); } catch (e) {}
    return out;
  }

  const api = { clean, compare, grade, feedback, shuffle, isMath, makeMath, store };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TypingStore = api;
})(typeof window !== "undefined" ? window : globalThis);
