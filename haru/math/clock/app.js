import { randomQuestion } from '/haru/questions.js?v=1';
import { showSpeechHelp, speak, stopSpeech } from '/typing/learn/speech.js?v=2';

const quiz = document.querySelector('#clock-quiz');
const title = document.querySelector('#clock-title');
const back = document.querySelector('#clock-back');
const voiceStatus = document.querySelector('#voice-status');
const prompt = '시계는 몇 시를 가리키나요?';
const roundLength = 10;
const feedbackTime = 1500;   /* 맞힌 뒤 저절로 다음 문제 (비교하기·돈 계산과 같음) */
/* 15분 단위 (운영자 요청) — 값 하나가 15분: 0 = 1시, 1 = 1시 15분, 2 = 1시 30분, 3 = 1시 45분, 4 = 2시 … 47 = 12시 45분 */
const times = Array.from({ length: 48 }, (_, index) => index);
const credited = new WeakSet();
let state = newRound();
let advanceTimer;

/* 뒤로가기는 문제마다 기록하지 않는다 — 몇 번째 문제에서든 뒤로가기를 누르면 수학 메뉴로 (운영자 요청, 비교하기·돈 계산과 같음) */
back.addEventListener('click', () => location.assign('/haru/math'));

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

function questionFor(used) {
  const previous = used.at(-1);
  /* 바로 앞 문제와 분이 겹치지 않게 (정각·15분·30분·45분이 고루 나오게) */
  const time = randomQuestion(times.filter(value => !used.includes(value) &&
    (previous === undefined || value % 4 !== previous % 4)));
  /* 보기: 정답 · 같은 시의 헷갈리는 분(15↔45, 정각↔30) · 한 시간 차이 (45분은 짧은 바늘이 다음 숫자 가까이라 다음 시로 읽기 쉬움) */
  const otherMinute = time - time % 4 + (time % 4 + 2) % 4;
  const neighbor = (time + (time % 4 === 3 || Math.random() < .5 ? 4 : 44)) % 48;
  const pool = [time, otherMinute, neighbor];
  const choices = [];
  while (pool.length) choices.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return { time, choices, wrong: [], solved: false };
}

function newRound() {
  return { id: {}, used: [], score: 0, question: questionFor([]) };
}

function hour(value) { return Math.floor(value / 4) + 1; }
function minute(value) { return value % 4 * 15; }
function label(value) { return hour(value) + '시' + (minute(value) ? ' ' + minute(value) + '분' : ''); }
/* 고른 보기를 소리로 — 시는 고유어(한 시·두 시), 분은 한자어(십오 분)로 읽게 글자로 바꿔 준다 */
const HOURS = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열', '열한', '열두'];
const MINUTES = { 15: '십오', 30: '삼십', 45: '사십오' };
function spoken(value) { return HOURS[hour(value)] + ' 시' + (minute(value) ? ' ' + MINUTES[minute(value)] + ' 분' : ''); }

function dial(value) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const short = hour(value);
  const minutes = minute(value);
  svg.setAttribute('viewBox', '0 0 240 240');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', (minutes ? '짧은 바늘은 ' + short + '와 ' + (short % 12 + 1) + ' 사이, ' :
    '짧은 바늘은 ' + short + ', ') + '긴 바늘은 ' + ['12를', '3을', '6을', '9를'][minutes / 15] + ' 가리켜요.');
  let face = '<circle cx="120" cy="120" r="111" class="clock-rim"/>';
  for (let number = 1; number <= 12; number++) {
    const angle = number * Math.PI / 6;
    const x = 120 + Math.sin(angle) * 83;
    const y = 120 - Math.cos(angle) * 83;
    face += `<text x="${x}" y="${y}">${number}</text>`;
  }
  svg.innerHTML = face + `<line x1="120" y1="120" x2="120" y2="69" transform="rotate(${short * 30 + minutes / 2} 120 120)" class="hour-hand"/>
    <line x1="120" y1="120" x2="120" y2="46" transform="rotate(${minutes * 6} 120 120)" class="minute-hand"/>
    <circle cx="120" cy="120" r="5" class="clock-pin"/>`;
  return svg;
}

function advance() {
  const { question, used } = state;
  const timesSeen = [...used, question.time];
  state = { ...state, used: timesSeen,
    question: timesSeen.length < roundLength ? questionFor(timesSeen) : null };
  if (!state.question && state.score * 100 >= 70 * roundLength && !credited.has(state.id)) {
    credited.add(state.id);
    window.HaruRewards?.award('math');
  }
  draw(true);
}

function draw(focus = false) {
  clearTimeout(advanceTimer);
  stopSpeech();
  voiceStatus.hidden = true;
  quiz.replaceChildren();
  const { question } = state;
  if (!question) {
    quiz.append(node('h2', '다 했어요!'), node('p', roundLength + '문제 중 ' + state.score + '문제를 한 번에 맞혔어요.'),
      button('다시 연습하기', () => {
        state = newRound();
        draw(true);
      }, 'primary'));
  } else {
    const progress = node('p', (state.used.length + 1) + ' / ' + roundLength + ' 문제', 'clock-progress');
    const options = node('div', '', 'clock-options');
    /* 정답 여부만 표시 (운영자 요청) — 맞으면 ✓ 뒤 저절로 다음 문제, 틀리면 그 보기에 ✕ 하고 다시 고르기. 문장 없음.
       '한 번에 맞힌 문제'는 처음 고른 것이 맞았을 때만 센다 */
    const status = node('p', '', 'visually-hidden');
    status.setAttribute('role', 'status');
    for (const value of question.choices) {
      const option = button(label(value), () => {
        speak(spoken(value), () => showSpeechHelp(voiceStatus));   /* 고른 시각을 읽어 준다 (운영자 요청) */
        const current = state.question;
        if (current.solved || current.wrong.includes(value)) return;
        const correct = value === current.time;
        state = { ...state, score: state.score + Number(correct && !current.wrong.length),
          question: correct ? { ...current, solved: true } : { ...current, wrong: [...current.wrong, value] } };
        for (const [index, choice] of [...options.children].entries()) {
          styleAnswer(choice, current.choices[index], state.question);
        }
        status.textContent = correct ? '정답' : '오답';
        if (correct) { options.after(nextBar()); advanceTimer = setTimeout(advance, feedbackTime); }
      });
      styleAnswer(option, value, question);
      options.append(option);
    }
    /* '문제 듣기' 버튼은 없앰 (운영자 요청) */
    quiz.append(progress, node('p', prompt, 'clock-prompt'), dial(question.time), options, status);
    if (question.solved) {
      options.after(nextBar());
      advanceTimer = setTimeout(advance, feedbackTime);
    }
  }
  if (focus) title.focus({ preventScroll: true });
}

/* 맞힌 뒤 저절로 다음 문제로 넘어가기까지 차오르는 막대 (비교하기·돈 계산과 같음) */
function nextBar() {
  const bar = node('span', '', 'auto-next');
  bar.style.setProperty('--t', feedbackTime + 'ms');
  bar.setAttribute('aria-hidden', 'true');
  bar.append(node('i'));
  return bar;
}

function styleAnswer(option, value, question) {
  const wrong = question.wrong.includes(value);
  option.disabled = question.solved || wrong;
  option.classList.toggle('clock-correct', question.solved && value === question.time);
  option.classList.toggle('clock-wrong', wrong);
}

draw();
