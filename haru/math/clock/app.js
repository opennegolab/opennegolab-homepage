import { screenHistory } from '/haru/navigation.js?v=1';
import { randomQuestion } from '/haru/questions.js?v=1';
import { showSpeechHelp, speak, stopSpeech } from '/typing/learn/speech.js?v=2';

const quiz = document.querySelector('#clock-quiz');
const title = document.querySelector('#clock-title');
const back = document.querySelector('#clock-back');
const voiceStatus = document.querySelector('#voice-status');
const prompt = '시계는 몇 시를 가리키나요?';
const roundLength = 10;
const feedbackTime = 1800;
const times = Array.from({ length: 24 }, (_, index) => index);
const credited = new WeakSet();
let state = newRound();
let advanceTimer;

const navigation = screenHistory(() => state, previous => {
  state = previous;
  draw(true);
});
back.addEventListener('click', () => navigation.back());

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
  const time = randomQuestion(times.filter(value => !used.includes(value) &&
    (previous === undefined || value % 2 !== previous % 2)));
  const neighbor = (time + (Math.random() < .5 ? 2 : 22)) % 24;
  const pool = [time, time ^ 1, neighbor];
  const choices = [];
  while (pool.length) choices.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return { time, choices, selected: null, feedback: '' };
}

function newRound() {
  return { id: {}, used: [], score: 0, question: questionFor([]) };
}

function hour(value) { return Math.floor(value / 2) + 1; }
function label(value) { return hour(value) + '시' + (value % 2 ? ' 30분' : ''); }

function dial(value) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const short = hour(value);
  const half = value % 2 === 1;
  svg.setAttribute('viewBox', '0 0 240 240');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', (half ? '짧은 바늘은 ' + short + '와 ' + (short % 12 + 1) +
    ' 사이, 긴 바늘은 6을 가리켜요.' : '짧은 바늘은 ' + short + ', 긴 바늘은 12를 가리켜요.'));
  let face = '<circle cx="120" cy="120" r="111" class="clock-rim"/>';
  for (let number = 1; number <= 12; number++) {
    const angle = number * Math.PI / 6;
    const x = 120 + Math.sin(angle) * 83;
    const y = 120 - Math.cos(angle) * 83;
    face += `<text x="${x}" y="${y}">${number}</text>`;
  }
  svg.innerHTML = face + `<line x1="120" y1="120" x2="120" y2="69" transform="rotate(${short * 30 + (half ? 15 : 0)} 120 120)" class="hour-hand"/>
    <line x1="120" y1="120" x2="120" y2="46" transform="rotate(${half ? 180 : 0} 120 120)" class="minute-hand"/>
    <circle cx="120" cy="120" r="5" class="clock-pin"/>`;
  return svg;
}

function advance() {
  const { question, used } = state;
  state = { ...state, question: { ...question, advanced: true } };
  navigation.push();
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
  back.hidden = !navigation.hasPrevious;
  const { question } = state;
  if (!question) {
    quiz.append(node('h2', '다 했어요!'), node('p', roundLength + '문제 중 ' + state.score + '문제를 한 번에 맞혔어요.'),
      button('다시 연습하기', () => {
        navigation.push();
        state = newRound();
        draw(true);
      }, 'primary'));
  } else {
    const progress = node('p', (state.used.length + 1) + ' / ' + roundLength + ' 문제', 'clock-progress');
    const options = node('div', '', 'clock-options');
    const status = node('p', question.feedback, 'problem-feedback');
    status.setAttribute('role', 'status');
    for (const value of question.choices) {
      const option = button(label(value), () => {
        if (state.question.selected !== null) return;
        const correct = value === question.time;
        const feedback = correct ? '맞아요. ' + label(value) + '이에요.' :
          '정답은 ' + label(question.time) + '예요. 긴 바늘을 확인해 보세요.';
        state = { ...state, score: state.score + Number(correct),
          question: { ...question, selected: value, feedback } };
        for (const [index, choice] of [...options.children].entries()) {
          styleAnswer(choice, question.choices[index], state.question);
        }
        status.textContent = feedback;
        advanceTimer = setTimeout(advance, feedbackTime);
      });
      styleAnswer(option, value, question);
      options.append(option);
    }
    quiz.append(progress, node('p', prompt, 'clock-prompt'), dial(question.time), options,
      status, node('div', '', 'controls'));
    quiz.lastElementChild.append(button('문제 듣기', () => {
      voiceStatus.hidden = true;
      speak(prompt, () => showSpeechHelp(voiceStatus));
    }));
    if (question.advanced) {
      quiz.lastElementChild.append(button(state.used.length + 1 === roundLength ? '결과 보기' : '다음 문제',
        () => history.forward(), 'primary'));
    } else if (question.selected !== null) {
      advanceTimer = setTimeout(advance, feedbackTime);
    }
  }
  if (focus) title.focus({ preventScroll: true });
}

function styleAnswer(option, value, question) {
  const answered = question.selected !== null;
  option.disabled = answered;
  option.classList.toggle('clock-correct', answered && value === question.time);
  option.classList.toggle('clock-wrong', value === question.selected && value !== question.time);
}

draw();
