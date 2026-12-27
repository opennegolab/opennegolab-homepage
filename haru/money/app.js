import { selectionCounter } from '/haru/selection-count.js?v=1';
import { screenHistory } from '/haru/navigation.js?v=1';
import { showSpeechHelp, speak, stopSpeech } from '/typing/learn/speech.js?v=2';

import { freshQuestion } from '/haru/questions.js?v=2';
import { progressBar, showAnswer, saveLater, tally } from '/haru/practice.js?v=3';
import { notes, values, won, total } from './currency.js?v=1';

/* 금액 비교 — 지폐 1~3장 묶음 둘을 그때그때 고른다 (예전에는 5문제뿐이라 한 판 10문제에서 자꾸 같은 문제가 나왔다).
   묶음은 큰 지폐부터, 두 쪽 금액은 서로 다르게 */
const groups = [];
for (const a of [10000, 5000, 1000]) {
  groups.push([a]);
  for (const b of [10000, 5000, 1000]) {
    if (b > a) continue;
    groups.push([a, b]);
    for (const c of [10000, 5000, 1000]) if (c <= b) groups.push([a, b, c]);
  }
}
const comparisons = groups.flatMap((left, i) => groups.slice(i + 1)
  .filter(right => total(left) !== total(right))
  .flatMap(right => [true, false].map(larger => ({ left, right, larger }))));
/* 금액 만들기 — 2,000원부터 20,000원까지 천 원 단위 (예전에는 5가지뿐) */
const targets = Array.from({ length: 19 }, (_, n) => (n + 2) * 1000);
/* 거스름돈 — 낸 돈과 물건값의 짝 (낸 돈 5,000원 4가지 + 10,000원 9가지) */
const changePairs = [5000, 10000].flatMap(paid => Array.from({ length: paid / 1000 - 1 }, (_, n) => ({ paid, price: (n + 1) * 1000 })));
const sections = {
  learn: ['지폐 알아보기', '지폐 금액 듣기', 1000],
  compare: ['금액 비교하기', '큰 금액과 작은 금액', 10000],
  build: ['금액 만들기', '지폐로 금액 맞추기', 5000],
  change: ['거스름돈 계산', '얼마를 돌려받을까요?', 10000]
};

/* 거스름돈 문제 — 물건값과 낸 돈을 그때그때 정한다 (천 원 단위, 거스름돈은 지폐로 보여 줄 수 있게) */
/* 물건 이름과 사진 — 새 사진 4장은 haru/money/assets, 나머지는 키오스크 사진을 같이 쓴다 (PR #48) */
const goodsImage = {
  '공책': '/typing/learn/images/stationery-3.webp',
  '연필 세트': '/haru/money/assets/pencil-set.webp',
  '우유': '/haru/money/assets/milk.webp',
  '빵': '/haru/money/assets/bread.webp',
  '과자': '/typing/learn/images/cafe-10.webp',
  '주스': '/typing/learn/images/cafe-2.webp',
  '아이스크림': '/typing/learn/images/cafe-8.webp',
  '색연필': '/typing/learn/images/stationery-4.webp',
  '김밥': '/typing/learn/images/food-10.webp',
  '장난감 자동차': '/haru/money/assets/toy-car.webp'
};
const goods = Object.keys(goodsImage);
function changeQuestion() {
  const { paid, price } = freshQuestion('money:change', changePairs, x => x.paid + '-' + x.price, 10);
  const item = goods[Math.floor(Math.random() * goods.length)];
  return { item, price, paid };
}
/* 거스름돈을 지폐로 — 큰 지폐부터 */
function breakdown(amount) {
  const out = [];
  for (const value of [...values].sort((a, b) => b - a)) while (amount >= value) { out.push(value); amount -= value; }
  return out;
}
/* 보기 3개 — 정답, 천 원 차이, 물건값(자주 하는 실수) 가운데서 */
function changeChoices({ price, paid }) {
  const answer = paid - price;
  const wrong = [answer - 1000, answer + 1000, price, answer + 2000]
    .filter((v, i, list) => v > 0 && v < paid && v !== answer && list.indexOf(v) === i);
  const picked = wrong.sort(() => Math.random() - .5).slice(0, 2);
  return [answer, ...picked].sort(() => Math.random() - .5);
}

const app = document.querySelector('#money-app');
const back = document.querySelector('#money-back');
const voiceStatus = document.querySelector('#voice-status');
let page = 'home';
let question;
let wallet = [];
/* 금액 비교하기·금액 만들기·거스름돈 계산은 한 판 10문제 (운영자 요청). 지폐 알아보기는 판 없음 */
const ROUND = 10;
const QUIZ = ['compare', 'build', 'change'];
let round = null;          /* { section, i, firstTry, missed, retry, times, extra: 지난 판에 틀린 문제 [{ at, question, times }], tally } */
/* '문제 다시 듣기'는 위쪽 줄 오른쪽에 (키오스크와 같은 자리). 문제 화면에서만 보인다 */
const replay = document.querySelector('#problem-replay');
let replayText = '';
function setReplay(text) { replayText = text || ''; replay.hidden = !replayText; }
replay.addEventListener('click', () => announce(replayText));

const navigation = screenHistory(
  () => ({ page, question, wallet, round: round && { ...round }, contents: [...app.childNodes] }),
  screen => {
    stopAuto();
    ({ page, question, wallet } = screen);
    round = screen.round && { ...screen.round };
    app.replaceChildren(...screen.contents);
    app.querySelectorAll('.auto-next').forEach(bar => bar.remove());   /* 돌아온 화면에서는 저절로 넘어가지 않는다 */
    stopSpeech();
    voiceStatus.hidden = true;
    setReplay(['compare', 'change', 'build'].includes(page) ? app.querySelector('.prompt')?.textContent : '');
    app.querySelector('h1').focus();
  }
);

function element(tag, text = '', className = '') {
  const result = document.createElement(tag);
  result.textContent = text;
  if (className) result.className = className;
  return result;
}

function button(text, action, className = '') {
  const result = element('button', text, className);
  result.type = 'button';
  result.addEventListener('click', action);
  return result;
}

function picture(value) {
  const image = element('img');
  image.alt = '';
  image.src = '/typing/learn/images/' + notes[value].image + '.webp';
  return image;
}

function announce(message) {
  voiceStatus.hidden = true;
  speak(message, () => showSpeechHelp(voiceStatus));
}

function heading(title, prompt) {
  const header = element('header', '', 'heading haru-heading');
  const copy = element('div');
  const name = element('h1', title);
  name.tabIndex = -1;
  copy.append(name, element('p', prompt, 'prompt'));
  const mascot = element('img', '', 'haru-pose');
  mascot.alt = '';
  mascot.src = '/haru/assets/haru-guide.webp';
  header.append(copy, mascot);
  app.append(header);
}

function open(next) {
  navigation.push();
  startRound(next);
}
/* 새 판 시작 — '한 번 더 하기'도 여기로 (뒤로가기 기록은 남기지 않는다: 뒤로가기는 언제나 돈 계산 처음 화면으로) */
function startRound(section) {
  page = section;
  round = QUIZ.includes(section) ? { section, i: 0, firstTry: 0, missed: false, retry: false, times: 0, extra: [], tally: tally() } : null;
  /* 지난 판에 틀린 문제를 2·4·6번째 자리에 (센터 선생님 의견 — 오류 교정. 판의 문제 수는 그대로 10문제) */
  if (round) {
    const saved = window.HaruRewards?.takeRetry?.('money:' + section, 3) || [];
    round.extra = saved.map((entry, n) => ({ at: 1 + n * 2, question: entry.item, times: entry.times }));
  }
  question = firstQuestion(section);
  draw(true);
}
/* 최근에 낸 문제는 한동안 다시 내지 않는다 (freshQuestion — 판을 넘어서도) */
function firstQuestion(section) {
  if (section === 'compare') {
    /* 한 장끼리 · 한 장과 여러 장 · 여러 장끼리가 고루 나오게 종류를 먼저 고른다 */
    const sort = Math.floor(Math.random() * 3);
    const pool = comparisons.filter(x => (x.left.length === 1) + (x.right.length === 1) === 2 - sort);
    const q = freshQuestion('money:compare', pool, x => x.left.join('+') + '|' + x.right.join('+') + '|' + x.larger);
    return Math.random() < .5 ? q : { ...q, left: q.right, right: q.left };   /* 왼쪽·오른쪽은 그때그때 */
  }
  return section === 'build' ? freshQuestion('money:build', targets, String, 12)
    : section === 'change' ? changeQuestion() : undefined;
}
/* 맞힌 뒤: 마지막 문제면 '다 했어요', 아니면 다음 문제 (지난 판에 틀린 문제를 넣기로 한 자리면 그 문제) */
function advanceRound() {
  if (round.i + 1 >= ROUND) { page = 'done'; draw(true); return; }
  round.i++;
  round.missed = false;
  const again = round.extra.find(x => x.at === round.i);
  round.retry = !!again;
  round.times = again ? again.times : 0;
  question = again ? again.question : firstQuestion(round.section);
  draw(true);
}
/* 맞혔을 때 */
function solvedNow(tag) {
  if (!round.missed) round.firstTry++;
  round.tally.see(tag, round.missed);
}
/* 처음 틀렸을 때 — 이 문제를 다음 판 앞쪽에 한 번 더 낸다 (센터 선생님 의견 — 오류 교정).
   이 판 안에서 다시 내지 않는다 — '남은 문제'가 늘어나지 않게 (운영자 결정) */
function missedNow(error) {
  if (round.missed) return;
  round.missed = true;
  round.tally.error(error);
  /* 다시 낼 때 금액 비교는 왼쪽·오른쪽을 바꾼다 (자리를 외워서 맞히지 않게. 거스름돈 보기는 늘 새로 섞임) */
  const again = round.section === 'compare' ? { ...question, left: question.right, right: question.left } : question;
  saveLater('money:' + round.section, again, round.times);
}

/* 맞힌 뒤 잠시 기다렸다가 저절로 다음 문제로 ('다음 문제' 버튼 없이).
   칭찬 말이 끝날 만큼 기다리고, 그동안 막대가 차오른다 */
const AUTO_MS = 1500;   /* 말 없이 ✓ 표시만 보여 주므로 짧게 */
let autoTimer = 0;
function stopAuto() { clearTimeout(autoTimer); }
function autoNext(go, place) {
  stopAuto();
  const bar = element('span', '', 'auto-next');
  bar.style.setProperty('--t', AUTO_MS + 'ms');
  bar.setAttribute('aria-hidden', 'true');
  bar.append(element('i'));
  place.after(bar);
  autoTimer = setTimeout(() => { if (place.isConnected) go(); }, AUTO_MS);   /* 그사이 화면을 나갔으면 넘기지 않는다 */
}

/* 정답 여부 표시 — 맞으면 초록 ✓, 틀리면 빨간 ✕와 흔들림 (문장·음성 없이) */
function markRight(target) {
  stopSpeech();
  target.classList.remove('wrong');
  target.classList.add('right');
}
function markWrong(target) {
  stopSpeech();
  target.classList.remove('wrong'); void target.offsetWidth; target.classList.add('wrong');
  if (target.blur) target.blur();
}

function draw(focus = false) {
  stopAuto();
  setReplay('');
  app.replaceChildren();
  back.hidden = false;
  if (page === 'home') {
    heading('돈 계산', '돈을 읽고, 비교하고, 계산해 볼까요?');
    const menu = element('div', '', 'grid money-menu money-home');
    for (const [key, [title, text, value]] of Object.entries(sections)) {
      const card = button('', () => open(key), 'photo-card');
      const copy = element('span', '', 'card-copy');
      copy.append(element('strong', title), element('small', text));
      card.append(picture(value), copy);
      menu.append(card);
    }
    app.append(menu);
  } else if (page === 'done') { showDone(); return; }
  else if (page === 'learn') showNotes();
  else if (page === 'compare') showComparison();
  else if (page === 'change') showChange();
  else showWallet();
  /* 몇 번째 문제인지 — 제목 위에 '3 / 10' */
  if (round && QUIZ.includes(page)) app.querySelector('.heading div').prepend(progressBar(round.i, ROUND, round.retry));
  if (focus) {
    stopSpeech();
    voiceStatus.hidden = true;
    app.querySelector('h1').focus();
    if (question !== undefined) announce(app.querySelector('.prompt').textContent);
  }
}

function messageLine() {
  const line = element('p', '', 'problem-feedback');
  line.setAttribute('role', 'status');
  return line;
}

function noteCard(value, action, prefix = '') {
  const card = button('', action, 'photo-card money-note');
  const copy = element('span', prefix + won(value), 'card-copy');
  card.append(picture(value), copy);
  return card;
}

function showNotes() {
  heading(sections.learn[0], '사진을 눌러 얼마인지 들어 보세요.');
  const grid = element('div', '', 'grid money-menu');
  const status = messageLine();
  for (const value of values) {
    grid.append(noteCard(value, () => {
      status.textContent = won(value) + ' 지폐 한 장이에요.';
      announce(notes[value].spoken + '.');
    }));
  }
  app.append(grid, status);
}

/* 다음 문제는 기록을 남기지 않는다 — 몇 번째 문제에서든 뒤로가기(이전 단계)를 누르면 돈 계산 고르는 화면으로 (운영자 요청) */
function showDone() {
  const title = sections[round.section][0];
  heading(title, ROUND + '문제를 모두 풀었어요!');
  /* 별은 처음에 바로 맞힌 문제가 70% 이상일 때만 (운영자 요청) */
  const star = window.HaruRewards ? HaruRewards.passed(round.firstTry, ROUND) : false;
  const need = window.HaruRewards ? HaruRewards.needed(ROUND) : ROUND;
  const box = element('div', '', 'money-done');
  box.append(element('strong', '처음에 바로 맞힌 문제 ' + round.firstTry + '개'),
    element('span', round.firstTry === ROUND ? '모두 한 번에 맞혔어요. 정말 멋져요!'
      : star ? '끝까지 잘했어요!' : need + '개 이상 맞히면 별을 받아요. 다시 해 봐요!'));
  const controls = element('div', '', 'controls');
  controls.append(button('한 번 더 하기', () => startRound(round.section), 'primary'), button('다른 것 고르기', () => navigation.back()));
  app.append(box, controls);
  app.querySelector('h1').focus();
  announce('다 했어요! 처음에 바로 맞힌 문제는 ' + round.firstTry + '개예요.');
  /* 하루랑 별 — 10문제 한 판을 70점 이상(7개)으로 끝내면 하나 */
  if (star) window.HaruRewards.award('money');
  round.tally.save({ place: 'money', title: '돈 계산 · ' + title, total: ROUND, first: round.firstTry });
}

function showComparison() {
  const { left, right, larger } = question;
  const sums = [total(left), total(right)];
  const correct = Number(larger ? sums[1] > sums[0] : sums[1] < sums[0]);
  const prompt = larger ? '어느 쪽의 금액이 더 큰가요?' : '어느 쪽의 금액이 더 작은가요?';
  heading(sections.compare[0], prompt);
  const status = messageLine();
  const choices = element('div', '', 'grid money-compare');
  /* 정답 여부만 표시 — 문장·음성 없이 ✓ / ✕ (운영자 요청) */
  const tag = left.length === 1 && right.length === 1 ? '한 장끼리 비교' : '여러 장 비교';
  function check(choice, option) {
    if (choice === correct) {
      markRight(option);
      solvedNow(tag);
      for (const control of choices.querySelectorAll('button')) control.disabled = true;
      autoNext(advanceRound, status);
    } else {
      markWrong(option);
      /* 틀리면 정답을 강조해 보여 주고 따라 누르게 한다 (남은 보기에서 아무거나 누르지 않게) */
      missedNow((left.length !== right.length) ? '지폐 장 수에 헷갈림' : '');
      showAnswer(choices.children[correct], [...choices.children]);
    }
  }
  for (const [side, notesToShow] of [left, right].entries()) {
    const option = button('', () => check(side, option), 'photo-card money-option');
    const photos = element('span', '', 'money-pictures');
    for (const value of notesToShow) photos.append(picture(value));
    option.append(photos, element('span', won(sums[side]), 'card-copy'));
    choices.append(option);
  }
  app.append(choices, status);
  setReplay(prompt);
}

function showChange() {
  const { item, price, paid } = question;
  const answer = paid - price;
  const prompt = item + ' ' + won(price) + '짜리를 사고 ' + won(paid) + '을 냈어요. 거스름돈은 얼마일까요?';
  heading(sections.change[0], prompt);
  const scene = element('div', '', 'change-scene');
  const tag = element('div', '', 'change-tag');
  /* 산 물건 — 이름 위에 사진을 작게 (사진이 없으면 이름만) */
  const goodsPhoto = document.createElement('img');
  goodsPhoto.className = 'change-goods';
  goodsPhoto.src = goodsImage[item];
  goodsPhoto.alt = '';
  goodsPhoto.decoding = 'async';
  goodsPhoto.addEventListener('error', () => goodsPhoto.remove());
  tag.append(element('small', '산 물건'), goodsPhoto, element('strong', item), element('b', won(price)));
  const pay = element('div', '', 'change-paid');
  pay.append(element('small', '낸 돈'), picture(paid), element('b', won(paid)));
  scene.append(tag, element('span', '−', 'change-minus'), pay);
  const status = messageLine();
  const choices = element('div', '', 'grid money-change');
  for (const amount of changeChoices(question)) {
    const option = button('', () => {
      if (amount === answer) {
        markRight(option);
        solvedNow('낸 돈 ' + won(paid));
        for (const control of choices.querySelectorAll('button')) control.disabled = true;
        autoNext(advanceRound, status);
      } else {
        markWrong(option);
        missedNow(amount === price ? '물건값을 고름' : Math.abs(amount - answer) === 1000 ? '천 원 차이' : '다른 금액');
        showAnswer(choices.querySelector('[data-amount="' + answer + '"]'), [...choices.children]);
      }
    }, 'photo-card money-option');
    option.dataset.amount = amount;
    const photos = element('span', '', 'money-pictures');
    for (const value of breakdown(amount)) photos.append(picture(value));
    option.append(photos, element('span', won(amount), 'card-copy'));
    choices.append(option);
  }
  app.append(scene, choices, status);
  setReplay(prompt);
}

function showWallet() {
  wallet = [];
  const target = question;
  const prompt = won(target) + '을 만들어 보세요.';
  heading(sections.build[0], prompt);
  const choices = element('div', '', 'grid money-menu');
  const sumLabel = element('p', '', 'money-total');
  sumLabel.setAttribute('aria-live', 'polite');
  const status = messageLine();
  const reset = button('다시 선택', () => {
    wallet = [];
    status.textContent = '';
    update();
    choices.querySelector('button').focus();
  });
  const check = button('금액 확인', () => {
    const sum = total(wallet);
    if (sum === target) {
      markRight(selection);
      solvedNow(won(target) + ' 만들기');
      model?.remove();
      for (const control of [...choices.querySelectorAll('button'), reset, check]) control.disabled = true;
      autoNext(advanceRound, status);
    } else {
      markWrong(selection);
      missedNow(sum > target ? '너무 많이 담음' : '모자라게 담음');
      /* 틀리면 담을 지폐를 보여 주고(본보기) 처음부터 따라 담게 한다 (센터 선생님 의견 — 오류 교정) */
      if (!model) {
        model = element('div', '', 'money-model');
        const notesRow = element('span', '', 'money-pictures');
        for (const value of breakdown(target)) notesRow.append(picture(value));
        model.append(element('strong', '이렇게 담아요'), notesRow);
        selection.before(model);
      }
      setTimeout(() => { if (!selection.isConnected) return; wallet = []; update(); }, 700);
    }
  }, 'primary');
  let model = null;
  const counters = new Map();
  function update() {
    for (const [value, updateCount] of counters) {
      updateCount(wallet.filter(note => note === value).length);
    }
    sumLabel.textContent = '담은 금액 ' + won(total(wallet));
    selection.classList.remove('wrong');   /* 다시 담기 시작하면 ✕ 를 지운다 */
    reset.disabled = wallet.length === 0;
  }
  for (const value of values) {
    const choice = noteCard(value, () => {
      if (wallet.length >= 15) {
        status.textContent = '‘다시 선택’을 눌러 다시 골라 보세요.';
        return;
      }
      wallet.push(value);
      status.textContent = '';
      update();
    }, '담기 · ');
    counters.set(value, selectionCounter(choice, '담기 · ' + won(value), '장'));
    choices.append(choice);
  }
  const controls = element('div', '', 'controls');
  controls.append(check);
  setReplay(prompt);
  const selection = element('div', '', 'cash-selection');
  selection.append(sumLabel, reset);
  app.append(selection, choices, status, controls);
  update();
}

back.addEventListener('click', () => navigation.back());
draw();
