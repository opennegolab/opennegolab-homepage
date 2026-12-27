/* 수학 › 시계 — 두 가지를 고른다
   - 시계 읽기: 시계를 보고 몇 시인지 (15분 단위, 한 판 10문제)
   - 하루 일과: '몇 시에 무엇을 하나' (센터 선생님 의견 — 시계를 생활 일과와 잇기, 한 판 6문제)
       · 시계를 보고 할 일 고르기 (아래에 하루 일과표)
       · 할 일과 시각을 보고 맞는 시계 고르기
   공통 (센터 선생님 의견, /haru/practice.js)
   - 위에 진행 막대와 '3문제 남았어요'
   - 틀리면 그 보기에 ✕, 정답 보기를 강조해 보여 주고 따라 누르게 한 뒤, 그 문제를 다음 판 앞쪽에 한 번 더 낸다
   - 처음에 바로 맞힌 문제만 점수로 센다. 70% 이상이면 별
   - 한 판마다 학습 기록 (분 종류별·문제 종류별 틀린 수)
   - 보기를 누르면 그 시각을 소리로 읽어 준다 (운영자 요청) */
import { showSpeechHelp, speak, stopSpeech } from '/typing/learn/speech.js?v=2';
import { freshQuestion } from '/haru/questions.js?v=2';
import { progressBar, showAnswer, saveLater, mixLater, tally } from '/haru/practice.js?v=3';

const quiz = document.querySelector('#clock-quiz');
const title = document.querySelector('#clock-title');
const back = document.querySelector('#clock-back');
const voiceStatus = document.querySelector('#voice-status');
const feedbackTime = 1500;   /* 맞힌 뒤 저절로 다음 문제 (비교하기·돈 계산과 같음) */
const LENGTH = { read: 10, routine: 6 };
const NAME = { read: '시계 읽기', routine: '하루 일과' };
let round = null;
let advanceTimer;

/* 15분 단위 — 값 하나가 15분: 0 = 1시, 1 = 1시 15분, 2 = 1시 30분, 3 = 1시 45분, 4 = 2시 … 47 = 12시 45분 */
const times = Array.from({ length: 48 }, (_, index) => index);
const at = (h, m) => (h - 1) * 4 + m / 15;
function hour(value) { return Math.floor(value / 4) + 1; }
function minute(value) { return value % 4 * 15; }
function label(value) { return hour(value) + '시' + (minute(value) ? ' ' + minute(value) + '분' : ''); }
/* 시각을 소리로 — 시는 고유어(한 시·두 시), 분은 한자어(십오 분)로 읽게 글자로 바꿔 준다 */
const HOURS = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열', '열한', '열두'];
const MINUTES = { 15: '십오', 30: '삼십', 45: '사십오' };
function spoken(value) { return HOURS[hour(value)] + ' 시' + (minute(value) ? ' ' + MINUTES[minute(value)] + ' 분' : ''); }
const MINUTE_TAG = ['정각', '15분', '30분', '45분'];
const shuffle = list => list.map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);

/* ---------- 하루 일과 — 시각은 시계(12시간)에서 서로 겹치지 않게. 그림은 선 아이콘 ---------- */
const ICON = {
  sun: '<path d="M4 17h16M7 17a5 5 0 0 1 10 0M12 6v2.5M5.2 9.2l1.7 1.7M18.8 9.2l-1.7 1.7M3 13.5h2M19 13.5h2M8 20.5h8"/>',
  bowl: '<path d="M3.5 11h17a8.5 7 0 0 1-17 0zM9 18.2V20h6v-1.8M14.5 3.5 12 11M17.5 4.5 15 11"/>',
  bag: '<path d="M7 8a5 5 0 0 1 10 0v11a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 19zM10 8V6.8a2 2 0 0 1 4 0V8M9.5 13.5h5v4h-5z"/>',
  plate: '<circle cx="12" cy="13" r="6.5"/><circle cx="12" cy="13" r="3.5"/><path d="M3 4v4.5a1.5 1.5 0 0 0 3 0V4M4.5 9.5V21M20 4c-1.7 0-2.5 2-2.5 4.5S18.5 12 20 12m0-8v17"/>',
  apple: '<path d="M12 7.5c-2-1.5-7-1.5-7 4.5 0 4.5 3 8.5 5 8.5 1 0 1.3-.5 2-.5s1 .5 2 .5c2 0 5-4 5-8.5 0-6-5-6-7-4.5zM12 7.5V4.5M12 5c1-1.5 3-2 4.5-1.5"/>',
  slide: '<path d="M5 21V7h4v14M5 11h4M5 15h4M9 7l3 0 8 12.5V21M9 11.5l9.5 9.5"/>',
  bath: '<path d="M3 12h18v2a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM6 12V5.5A2 2 0 0 1 9.5 4M7 19l-1 2M17 19l1 2M12 6v1.5M14.5 7.5l-.8 1.3M9.5 7.5l.8 1.3"/>',
  moon: '<path d="M14.5 3.5a8.5 8.5 0 1 0 6 13.5A7 7 0 0 1 14.5 3.5zM18.5 3v3M17 4.5h3"/>',
};
const ROUTINE = [
  { name: '일어나기', when: '아침', time: at(7, 0), icon: 'sun' },
  { name: '아침 먹기', when: '아침', time: at(7, 30), icon: 'bowl' },
  { name: '유치원 가기', when: '아침', time: at(8, 30), icon: 'bag' },
  { name: '점심 먹기', when: '낮', time: at(12, 0), icon: 'plate' },
  { name: '간식 먹기', when: '오후', time: at(3, 0), icon: 'apple' },
  { name: '놀이터 가기', when: '오후', time: at(4, 30), icon: 'slide' },
  { name: '목욕하기', when: '저녁', time: at(8, 0), icon: 'bath' },
  { name: '잠자기', when: '밤', time: at(9, 0), icon: 'moon' },
];
function icon(name) {
  const span = node('span', '', 'routine-icon');
  span.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[name] + '</svg>';
  return span;
}

/* 시각 보기 3개: 정답 · 같은 시의 헷갈리는 분(15↔45, 정각↔30) · 한 시간 차이
   (45분은 짧은 바늘이 다음 숫자 가까이라 다음 시로 읽기 쉬움) */
function timeChoices(time) {
  const otherMinute = time - time % 4 + (time % 4 + 2) % 4;
  const neighbor = (time + (time % 4 === 3 || Math.random() < .5 ? 4 : 44)) % 48;
  return { choices: shuffle([time, otherMinute, neighbor]), otherMinute, neighbor };
}
function readQuestion(used) {
  const previous = used.at(-1);
  /* 바로 앞 문제와 분이 겹치지 않게 (정각·15분·30분·45분이 고루 나오게) */
  const pool = times.filter(value => !used.includes(value) && (previous === undefined || value % 4 !== previous % 4));
  /* 최근 판에 나온 시각은 한동안 쉬게 한다 (같은 문제가 반복되는 느낌이 없게) */
  const time = freshQuestion('clock:read', pool.length ? pool : times, String, 24);
  return { type: 'read', time, ...timeChoices(time) };
}
function routineQuestions() {
  return shuffle(ROUTINE).slice(0, LENGTH.routine).map((act, n) => {
    if (n % 2 === 0) {
      /* 시계를 보고 할 일 고르기 — 다른 보기 둘은 시각이 가까운 일과에서 */
      const others = shuffle(ROUTINE.filter(x => x !== act)).sort((a, b) => Math.abs(a.time - act.time) - Math.abs(b.time - act.time)).slice(0, 3);
      return { type: 'what', act, time: act.time, choices: shuffle([act, ...shuffle(others).slice(0, 2)]) };
    }
    return { type: 'when', act, time: act.time, ...timeChoices(act.time) };
  });
}

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}
function button(label, callback, className) {
  const control = node('button', label, className);
  control.type = 'button';
  control.addEventListener('click', callback);
  return control;
}

function dial(value, small = false) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const short = hour(value);
  const minutes = minute(value);
  svg.setAttribute('viewBox', '0 0 240 240');
  svg.setAttribute('role', 'img');
  svg.classList.add('clock-dial');
  svg.setAttribute('aria-label', (minutes ? '짧은 바늘은 ' + short + '와 ' + (short % 12 + 1) + ' 사이, ' :
    '짧은 바늘은 ' + short + ', ') + '긴 바늘은 ' + ['12를', '3을', '6을', '9를'][minutes / 15] + ' 가리켜요.');
  let face = '<circle cx="120" cy="120" r="111" class="clock-rim"/>';
  for (let number = 1; number <= 12; number++) {
    const angle = number * Math.PI / 6;
    const x = 120 + Math.sin(angle) * (small ? 80 : 83);
    const y = 120 - Math.cos(angle) * (small ? 80 : 83);
    face += `<text x="${x}" y="${y}"${small ? ' class="is-small"' : ''}>${number}</text>`;
  }
  svg.innerHTML = face + `<line x1="120" y1="120" x2="120" y2="69" transform="rotate(${short * 30 + minutes / 2} 120 120)" class="hour-hand"/>
    <line x1="120" y1="120" x2="120" y2="46" transform="rotate(${minutes * 6} 120 120)" class="minute-hand"/>
    <circle cx="120" cy="120" r="5" class="clock-pin"/>`;
  return svg;
}

/* ---------- 화면 ---------- */
/* 뒤로가기: 한 판은 기록 하나 — 문제마다 남기지 않는다. 한 판 안에서 뒤로가기를 누르면 시계 고르는 화면으로,
   고르는 화면에서는 수학 메뉴로 (비교하기·돈 계산과 같음) */
window.addEventListener('popstate', () => { if (round) drawMenu(); });
back.addEventListener('click', () => { if (round) history.back(); else location.assign('/haru/math'); });

function drawMenu() {
  clearTimeout(advanceTimer);
  stopSpeech();
  round = null;
  back.hidden = true;
  title.textContent = '시계';
  quiz.replaceChildren();
  const menu = node('div', '', 'clock-menu');
  const read = button('', () => start('read'), 'clock-card');
  const readArt = node('span', '', 'clock-card-art');
  readArt.append(dial(at(3, 30), true));
  read.append(readArt, node('strong', '시계 읽기'), node('small', '몇 시 몇 분일까요?'));
  const routine = button('', () => start('routine'), 'clock-card');
  const routineArt = node('span', '', 'clock-card-art routine-art');
  for (const name of ['sun', 'bag', 'moon']) routineArt.append(icon(name));
  routine.append(routineArt, node('strong', '하루 일과'), node('small', '몇 시에 무엇을 할까요?'));
  menu.append(read, routine);
  quiz.append(menu);
}

function start(mode) {
  if (!round) history.pushState({ clockRound: true }, '');
  let list;
  if (mode === 'read') {
    list = [];
    const used = [];
    for (let n = 0; n < LENGTH.read; n++) { const q = readQuestion(used); used.push(q.time); list.push(q); }
  } else list = routineQuestions();
  /* 지난 판에 틀린 문제를 2·4·6번째 자리에 — 같은 시각·같은 일과가 이미 있으면 넣지 않는다 */
  mixLater(list, 'clock:' + mode, mode === 'read' ? 3 : 2, item => {
    const act = item.act && ROUTINE.find(x => x.name === item.act.name);
    if (item.act && !act) return null;
    if (list.some(x => x.time === item.time)) return null;
    return again({ ...item, act, choices: item.type === 'what' ? item.choices.map(c => ROUTINE.find(x => x.name === c.name)).filter(Boolean) : item.choices });
  });
  round = { mode, list, i: 0, score: 0, tally: tally() };
  back.hidden = false;
  title.textContent = NAME[mode];
  draw(true);
}

function draw(focus = false) {
  clearTimeout(advanceTimer);
  stopSpeech();
  voiceStatus.hidden = true;
  quiz.replaceChildren();
  const q = round.list[round.i];
  if (!q) { drawDone(); if (focus) title.focus({ preventScroll: true }); return; }
  const state = { wrong: false, solved: false };
  const options = node('div', '', 'clock-options' + (q.type === 'what' ? ' routine-options' : q.type === 'when' ? ' dial-options' : ''));
  const status = node('p', '', 'visually-hidden');
  status.setAttribute('role', 'status');

  const isRight = choice => q.type === 'what' ? choice === q.act : choice === q.time;
  q.choices.forEach(choice => {
    const option = button('', () => {
      if (q.type !== 'what') speak(spoken(choice), () => showSpeechHelp(voiceStatus));   /* 고른 시각을 읽어 준다 */
      else speak(choice.name, () => showSpeechHelp(voiceStatus));
      if (state.solved || option.classList.contains('clock-wrong')) return;
      if (isRight(choice)) {
        state.solved = true;
        if (!state.wrong) round.score++;
        round.tally.see(q.type === 'read' ? MINUTE_TAG[minute(q.time) / 15] : q.type === 'what' ? '시계 보고 할 일 고르기' : '할 일 보고 시계 고르기', state.wrong);
        option.classList.add('clock-correct');
        for (const b of options.children) b.disabled = true;
        status.textContent = '정답';
        options.after(nextBar());
        advanceTimer = setTimeout(() => { round.i++; draw(true); }, feedbackTime);
        return;
      }
      /* 틀렸을 때 — ✕, 정답 보기를 강조해 보여 주고 따라 누르게 한다. 그 문제는 다음 판에 한 번 더 */
      option.classList.add('clock-wrong');
      status.textContent = '오답. 정답을 눌러 보세요';
      if (!state.wrong && q.type !== 'what') {
        round.tally.error(choice === q.otherMinute ? '긴 바늘(분) 헷갈림' : choice === q.neighbor ? '짧은 바늘(시) 헷갈림' : '');
      }
      if (!state.wrong) saveLater('clock:' + round.mode, q, q.times);
      state.wrong = true;
      const answer = [...options.children][q.choices.findIndex(isRight)];
      showAnswer(answer, [...options.children]);
      option.disabled = true;
    }, q.type === 'read' ? 'answer-above' : '');
    if (q.type === 'what') {
      option.append(icon(choice.icon), node('span', choice.name, 'routine-name'));
      option.setAttribute('aria-label', choice.name);
    } else if (q.type === 'when') {
      option.append(dial(choice, true));
      option.setAttribute('aria-label', label(choice));
    } else option.textContent = label(choice);
    options.append(option);
  });

  const head = progressBar(round.i, round.list.length, q.retry);
  if (q.type === 'read') {
    quiz.append(head, node('p', '시계는 몇 시를 가리키나요?', 'clock-prompt'), dial(q.time), options, status);
  } else if (q.type === 'what') {
    quiz.append(head, node('p', '이 시각에 무엇을 할까요?', 'clock-prompt'), dial(q.time), options, schedule(), status);
  } else {
    const task = node('div', '', 'routine-task');
    task.append(icon(q.act.icon), node('strong', q.act.name), node('span', q.act.when + ' ' + label(q.time)));
    quiz.append(head, node('p', q.act.name + '는 ' + label(q.time) + (minute(q.time) ? '이에요' : '예요') + '. 어느 시계일까요?', 'clock-prompt'), task, options, status);
  }
  if (focus) title.focus({ preventScroll: true });
}

/* 다음 판에 다시 낼 때는 보기 자리를 섞는다 (자리를 외워서 맞히지 않게) */
function again(q) { return { ...q, choices: shuffle(q.choices) }; }

/* 하루 일과표 — 시계를 보고 할 일을 찾을 때 아래에 늘 보인다 (시각 순서대로) */
function schedule() {
  const box = node('section', '', 'routine-schedule');
  box.setAttribute('aria-label', '하루 일과표');
  box.append(node('h2', '하루 일과표'));
  const list = node('ol');
  for (const act of [...ROUTINE]) {
    const row = node('li');
    row.append(icon(act.icon), node('span', act.name, 'routine-name'), node('b', act.when + ' ' + label(act.time)));
    list.append(row);
  }
  box.append(list);
  return box;
}

function drawDone() {
  const total = LENGTH[round.mode];
  const pass = window.HaruRewards ? HaruRewards.passed(round.score, total) : round.score * 10 >= total * 7;
  const need = window.HaruRewards ? HaruRewards.needed(total) : Math.ceil(total * .7);
  const box = node('div', '', 'clock-done');
  box.append(node('h2', '다 했어요!'), node('strong', '처음에 바로 맞힌 문제 ' + round.score + '개'),
    node('span', round.score === total ? '모두 한 번에 맞혔어요. 정말 멋져요!' : pass ? '끝까지 잘했어요!' : need + '개 이상 맞히면 별을 받아요. 다시 해 봐요!'));
  const controls = node('div', '', 'controls');
  const mode = round.mode;
  controls.append(button('한 번 더 하기', () => start(mode), 'primary'), button('다른 것 고르기', () => history.back()));
  quiz.append(box, controls);
  if (!round.saved) {
    round.saved = true;
    if (pass) window.HaruRewards?.award('math');
    round.tally.save({ place: mode === 'read' ? 'clock' : 'routine', title: NAME[mode], total, first: round.score });
  }
}

/* 맞힌 뒤 저절로 다음 문제로 넘어가기까지 차오르는 막대 (비교하기·돈 계산과 같음) */
function nextBar() {
  const bar = node('span', '', 'auto-next');
  bar.style.setProperty('--t', feedbackTime + 'ms');
  bar.setAttribute('aria-hidden', 'true');
  bar.append(node('i'));
  return bar;
}

/* 수학 메뉴의 주소 ?mode=routine 으로 바로 하루 일과를 열 수도 있다 */
const direct = new URLSearchParams(location.search).get('mode');
drawMenu();
if (direct === 'read' || direct === 'routine') start(direct);
window.__clock = { get round() { return round; }, ROUTINE, label };
