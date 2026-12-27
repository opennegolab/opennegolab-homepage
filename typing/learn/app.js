import { selectionCounter } from '/haru/selection-count.js?v=1';
import { screenHistory } from '/haru/navigation.js?v=2';
import { atm, atmProblems, places, shopProblems, shops } from './content.js?v=24';
import { showSpeechHelp, speak, stopSpeech } from './speech.js?v=2';
import { freshQuestion } from '/haru/questions.js?v=2';
import { notes, values as noteValues, total, won } from '/haru/money/currency.js?v=1';
import { showAnswer, clearAnswer, progressBar } from '/haru/practice.js?v=3';

const app = document.querySelector('#app');
const back = document.querySelector('#back');
const home = document.querySelector('#home');
const replay = document.querySelector('#problem-replay');
const voiceStatus = document.querySelector('#voice-status');
const area = {
  '/haru/kiosk': { id: 'kiosk', title: '키오스크', prompt: '가게에서 주문하거나 ATM을 이용해 보세요.' },
  '/haru/burger': { id: 'burger', title: '패스트푸드', prompt: '햄버거, 샌드위치, 피자, 치킨, 사이드, 음료를 주문해 보세요.' }
}[window.location.pathname.replace(/\/$/, '')];
const usesOrderScreen = area?.id === 'kiosk' || area?.id === 'burger';

if (area) {
  document.documentElement.setAttribute('data-haru', '');
  document.querySelector('.haru-return').hidden = false;
}

let state = { view: 'home' };
/* 뒤로가기 — 주문·결제 중에는 한 단계씩 돌아가고, 문제를 다 푼 화면('다 했어요!')에서는
   목록으로 바로 나간다 (운영자 요청): 키오스크는 마트·카페·음식점·ATM 고르기, 패스트푸드는 새 문제 */
const solved = s => s.view === 'shop-done' || (s.view === 'action' && s.id === 'atm' && !atm.steps[s.step]);
const navigation = screenHistory(() => state, screen => {
  if (solved(state)) {
    if (navigation.index > 0) { navigation.toStart(); return; }   /* 맨 처음 기록까지 한 번에 */
    toList();
    return;
  }
  show(screen, false);
});
let nextAfterList = null;
function toList() {
  if (area?.id === 'burger') { openShop('burger', false); return; }
  const again = nextAfterList;
  nextAfterList = null;
  show({ view: 'home' }, false);
  /* '다음 주문'을 눌렀으면 목록을 지나 같은 가게의 새 문제로 (뒤로가기 하면 목록) */
  if (again === 'atm') openAtm();
  else if (again) openShop(again);
}
/* '다 했어요!' 화면의 '다음 주문'(ATM 은 '다음 문제') — 같은 곳에서 새 문제.
   지난 주문의 단계 기록은 지우고 목록 다음에 새 문제를 둔다 */
function nextOrder() {
  nextAfterList = state.id;
  continueSet = true;
  if (navigation.index > 0) navigation.toStart();
  else toList();
}
function nextOrderButton(label, parent = app) {
  const next = button(label, nextOrder, true);
  next.classList.add('next-order');
  parent.append(next);
}
let lastOrderNumber = 100;

/* 하루랑 별 — 같은 곳에서 3번 주문(ATM 은 3문제)을 한 세트로, 세트를 70점 이상으로 끝내면 별 하나 (운영자 요청).
   주문 하나는 100점에서 시작해 틀릴 때마다(다시 해 보라는 안내가 나올 때마다) 10점씩 빠지고, 세 주문의 평균으로 본다 */
const SET = 3;
let kioskSet = { id: null, scores: [] };
let continueSet = false;   /* '다음 주문'으로 왔으면 세트를 이어 간다 */
let orderMisses = 0;
let orderErrors = {};   /* 이 주문에서 틀린 종류 — 학습 기록에 남긴다 (센터 선생님 의견) */
function startOrder(id) {
  if (!continueSet && id !== 'burger') kioskSet = { id, scores: [] };   /* 패스트푸드는 목록 없이 계속 새 문제라 늘 이어 간다 */
  continueSet = false;
  orderMisses = 0;
  orderErrors = {};
}
/* 틀렸을 때의 안내 — 점수에서 10점 뺀다 */
function miss(message, kind = '') {
  orderMisses++;
  if (kind) orderErrors[kind] = (orderErrors[kind] || 0) + 1;
  feedback(message);
}

function show(next, remember = true) {
  if (remember) navigation.push();
  if (remember) lifeSound(state, next);
  state = next;
  render();
  app.querySelector('h1').focus({ preventScroll: true });
  window.scrollTo(0, 0);
  if (state.view === 'problem') readProblem();
  else {
    stopSpeech();
    voiceStatus.hidden = true;
  }
}

/* 생활 소리 — 실제 가게·ATM에서 나는 소리를 들려준다 (운영자 요청, /haru/touch.js 의 HaruSound).
   앞으로 갈 때만 (뒤로가기에는 없음). 맞음·틀림 소리는 넣지 않는다 */
function lifeSound(before, after) {
  const sound = window.HaruSound;
  if (!sound) return;
  if (after.view === 'change' && before.view !== 'change') sound.play('cash');      /* 지폐를 넣었다 */
  else if (after.view === 'receive' && before.view !== 'receive') { sound.play('cash'); sound.play('print', .7); }   /* 지폐(거스름돈)가 오가고 영수증이 나온다 */
  else if (after.view === 'shop-done') sound.play('chime');                         /* 메뉴·음식·물건 받기 — 딩동 */
  else if (after.id === 'atm' && after.view === 'action' && before.view === 'action') {
    if (before.step === 'card') sound.play('card');                                  /* 카드가 들어간다 */
    else if (before.step === 'amount') { sound.play('cash'); sound.play('print', .75); }   /* 현금 넣기·받기 → 입금증(명세표) */
    else if (before.step === 'returnCard') sound.play('card');                       /* 카드가 나온다 */
  }
}
/* 키오스크·ATM 화면의 버튼을 누르면 '삑' (실제 기계처럼). 투입구는 카드·현금 소리가 따로 난다 */
const MACHINE_VIEWS = ['kiosk-order', 'pay-method', 'cash', 'card', 'change'];
app.addEventListener('click', e => {
  const target = e.target.closest('button');
  if (!target || target.disabled || target.closest('.atm-slot') || target.classList.contains('next-order')) return;
  const machine = (usesOrderScreen && shops[state.id] && MACHINE_VIEWS.includes(state.view)) || (state.id === 'atm' && state.view === 'action');
  if (machine) window.HaruSound?.play('beep');
}, true);

function readProblem() {
  voiceStatus.hidden = true;
  const spokenGoal = (state.spokenGoal ?? state.goal).replace(/([1-5])인분/g, (_, count) => ' 일이삼사오'[count] + '인분');
  speak(spokenGoal, () => showSpeechHelp(voiceStatus));
}

function reset() {
  if (area?.id === 'burger') window.location.assign('/haru');
  else show({ view: 'home' });
}

function node(tag, className = '', text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function heading(title, prompt, detail, pose) {
  const header = node('div', 'heading');
  const copy = node('div');
  if (detail) copy.append(node('p', 'context', detail));
  const titleElement = node('h1', '', title);
  titleElement.tabIndex = -1;
  copy.append(titleElement);
  if (prompt) copy.append(node('p', 'prompt', prompt));
  header.append(copy);
  if (area && pose) {
    header.classList.add('haru-heading');
    const mascot = node('img', 'haru-pose');
    mascot.src = '/haru/assets/haru-' + pose + '.webp';
    mascot.alt = '';
    header.append(mascot);
  }
  app.append(header);
  return header;
}

function button(label, callback, primary = false) {
  const element = node('button', primary ? 'primary' : '', label);
  element.type = 'button';
  element.addEventListener('click', callback);
  return element;
}

function photo(id, className = '') {
  const image = node('img', className);
  image.src = '/typing/learn/images/' + id + '.webp';
  image.alt = '';
  image.draggable = false;
  image.loading = 'lazy';
  image.decoding = 'async';
  return image;
}

function card(label, image, callback, caption) {
  const element = button('', callback);
  element.className = 'photo-card';
  const copy = node('span', 'card-copy');
  copy.append(node('strong', '', label));
  if (caption) copy.append(node('small', '', caption));
  element.append(photo(image), copy);
  return element;
}

function group(className, ...children) {
  const element = node('div', className);
  element.append(...children);
  app.append(element);
  return element;
}

function startPlace(id) {
  if (shops[id]) openShop(id);
  else show({ view: 'places', id });
}

function newShopTarget(id) {
  if (Math.random() < 0.2) return null;
  const products = shops[id].groups.flatMap(([, entries]) => entries);
  const namedTargets = shopProblems[id].map(problem => problem.items.map(([name, count]) => ({
    item: products.find(item => item.name === name), count
  })));
  const singleTargets = products.flatMap(item => [1, 2, 3].map(count => [{ item, count }]));
  const pairTargets = products.flatMap((item, index) => products.slice(index + 1).map(other =>
    [{ item, count: 1 }, { item: other, count: 2 }]));
  /* 최근에 낸 주문은 한동안 다시 내지 않는다 (같은 문제가 반복되는 느낌이 없게) */
  return freshQuestion('shop:' + id, [...namedTargets, ...singleTargets, ...pairTargets],
    target => target.map(({ item, count }) => item?.name + '×' + count).join(','));
}

function openShop(id, remember = true) {
  startOrder(id);
  const target = newShopTarget(id);
  const menu = shops[id].submit === '주문하기';
  const freeChoice = menu ? '먹고 싶은 것을 선택해 주세요.' : '사고 싶은 것을 선택해 주세요.';
  const instruction = menu ? ' 주문해 보세요.' : ' 사 보세요.';
  const describe = format => target
    ? target.map(({ item, count }) => format(item, count)).join(', ') + instruction
    : freeChoice;
  const view = usesOrderScreen ? 'kiosk-order' : 'problem';
  show({ view, id, goal: describe(numericQuantity), spokenGoal: describe(wording),
    target, category: 0, cart: [] }, remember);
  if (usesOrderScreen) readProblem();
}

function openAtm() {
  startOrder('atm');
  const target = freshQuestion('atm', atmProblems, x => (x.deposit ? '입금' : '출금') + x.amount, 4);   /* 한 세트(3문제) 안에서 겹치지 않게 */
  const goal = 'ATM에서 ' + won(target.amount) + '을 ' + (target.deposit ? '입금해 보세요.' : '출금해 보세요.');
  show({ view: 'action', id: 'atm', goal, target, step: atm.start, values: {} });
  readProblem();
}

function problemScreen() {
  const activity = shops[state.id];
  heading(activity.name + ' 문제', state.goal, undefined, 'guide');
  app.querySelector('.heading > div')?.prepend(setProgress());
  if (state.target) {
    group('goal-items', ...state.target.map(({ item, count }) => {
      const figure = node('div', 'goal-item');
      figure.append(repeated(item, count), node('strong', '', numericQuantity(item, count)));
      return figure;
    }));
  }
  group('controls', button('문제 풀기', () => show({ ...state, view: 'entrance' }), true),
    button('문제 다시 듣기', readProblem));
}

/* 세트(3번)에서 몇 번째인지 — 주문하는 동안 늘 보이게, 끝을 미리 알 수 있게 (센터 선생님 의견) */
function setProgress() {
  const done = kioskSet.id === state.id ? Math.min(kioskSet.scores.length, SET - 1) : 0;
  const bar = progressBar(done, SET, false, state.id === 'atm' ? {} : { left: n => '주문 ' + n + '번 남았어요', last: '마지막 주문이에요' });
  bar.classList.add('is-compact');
  return bar;
}

function showProblemGoal() {
  const card = node('aside', 'problem-goal');
  card.append(setProgress());
  card.setAttribute('aria-label', '지금 푸는 문제');
  card.append(node('p', '', state.goal));
  app.append(card);
}

function feedback(message) {
  const status = app.querySelector('.problem-feedback');
  status.textContent = message;
}

function feedbackLine(parent = app) {
  const status = node('p', 'problem-feedback');
  status.setAttribute('role', 'status');
  parent.append(status);
}

function submitCart() {
  const { cart, target } = state;
  if (!cart.length) return miss('상품을 하나 이상 골라 주세요.', '물건 고르기');
  if (!target) {
    changeShop('cash', { cash: [] });
    return;
  }
  const extra = cart.find(line => !target.some(goal => goal.item === line.item));
  const missing = target.find(goal => !cart.some(line => line.item === goal.item));
  const different = cart.find(line => target.some(goal => goal.item === line.item && goal.count !== line.count));
  if (extra) {
    const action = usesOrderScreen ? '의 수량을 줄여 빼 보세요.' : ' 옆의 빼기를 눌러 보세요.';
    return miss('문제에 없는 물건이 담겼어요. ' + extra.item.name + action, '물건 고르기');
  }
  if (missing) return miss('아직 담지 않은 물건이 있어요. 문제와 고른 목록을 비교해 보세요.', '물건 고르기');
  if (different) return miss(different.item.name + '의 수량을 문제와 비교해 보세요.', '수량');
  changeShop('cash', { cash: [] });
}

function changeShop(view, patch = {}, remember = true) {
  show({ ...state, ...patch, view }, remember);
}

function numericQuantity(item, count) {
  return item.name + ' ' + count + item.unit;
}

function wording(item, count) {
  if (item.unit === '인분') return numericQuantity(item, count);
  const number = ['', '한', '두', '세', '네', '다섯'][count];
  return item.name + ' ' + number + ' ' + item.unit;
}

function repeated(item, count) {
  const strip = node('span', 'repeated');
  strip.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < count; i++) strip.append(photo(item.image));
  return strip;
}

function saveQuantity() {
  const { item, count, cart } = state;
  const updated = cart.filter(line => line.item !== item);
  const position = cart.findIndex(line => line.item === item);
  updated.splice(position < 0 ? updated.length : position, 0, { item, count });
  changeShop('cart', { cart: updated, notice: wording(item, count) + ' 담았어요.' });
}

function orderTotal(cart) {
  return cart.reduce((sum, { item, count }) => sum + item.price * count, 0);
}

function finishPayment(method, tendered, change = 0) {
  changeShop(change ? 'change' : 'receive', {
    payment: { method, tendered, change, orderNumber: ++lastOrderNumber,
      changeChoices: change ? changeChoices(change, tendered - change) : [] }
  });
}

/* 거스름돈 보기 3개 — 정답, 주문 금액(낸 돈과 헷갈림), 천 원 차이. 한 번 정하면 다시 그려도 그대로 */
function changeChoices(change, due) {
  const others = [due, change + 1000, change - 1000, change + 2000]
    .filter((value, index, list) => value > 0 && value !== change && list.indexOf(value) === index);
  const picked = [change, ...others.slice(0, 2)];
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [picked[i], picked[j]] = [picked[j], picked[i]];
  }
  return picked;
}

/* 금액을 지폐 그림으로 (천 원보다 작은 나머지는 글자로) */
function changePictures(amount) {
  const box = node('span', 'change-notes');
  let remaining = amount;
  for (const value of [...noteValues].sort((a, b) => b - a)) {
    while (remaining >= value) {
      box.append(photo(notes[value].image));
      remaining -= value;
    }
  }
  if (remaining) box.append(node('span', 'change-coin', won(remaining)));
  return box;
}

function kioskOrder(shop) {
  heading(shop.name, '상품을 누르면 주문 목록에 담겨요.');
  const menu = node('section', 'kiosk-products');
  menu.setAttribute('aria-label', '상품');
  const basket = node('aside', 'kiosk-basket');
  basket.setAttribute('aria-label', '담은 상품');
  basket.tabIndex = -1;
  const rows = node('ul', 'kiosk-lines');
  const resetOrder = button('다시 선택', () => {
    state = { ...state, cart: [] };
    feedback('');
    for (const updateCount of productCounters.values()) updateCount(0);
    drawBasket();
    jump.focus({ preventScroll: true });
  });
  resetOrder.classList.add('kiosk-basket-reset');
  basket.append(rows);
  feedbackLine(basket);
  const checkout = button('주문하기', submitCart, true);
  checkout.classList.add('kiosk-checkout');
  basket.append(checkout);

  const categories = node('div', 'categories kiosk-categories');
  const products = node('div', 'grid items');
  const productCounters = new Map();
  if (shop.groups.length > 1) {
    categories.classList.toggle('kiosk-categories-wide', shop.groups.length > 3);
    shop.groups.forEach(([label], category) => {
      const tab = button(label, () => {
        state = { ...state, category };
        drawProducts();
      });
      categories.append(tab);
    });
    menu.append(categories);
  }
  menu.append(products);
  const jump = button('', () => {
    basket.focus({ preventScroll: true });
    basket.scrollIntoView({ block: 'nearest' });
  });
  jump.classList.add('kiosk-order-jump');
  jump.setAttribute('aria-live', 'polite');
  const orderBar = node('div', 'kiosk-order-bar');
  orderBar.append(jump, resetOrder);
  group('kiosk-layout', orderBar, menu, basket);

  function adjust(item, delta, focusControl = false) {
    const cart = [...state.cart];
    const position = cart.findIndex(line => line.item === item);
    const count = (cart[position]?.count || 0) + delta;
    if (count > (item.maxQuantity ?? shop.maxQuantity ?? 5)) {
      feedback('한 번에 최대 ' + (item.maxQuantity ?? shop.maxQuantity ?? 5) + item.unit + ' 담을 수 있어요.');
      return;
    }
    if (position < 0) cart.push({ item, count });
    else if (count === 0) cart.splice(position, 1);
    else cart[position] = { item, count };
    state = { ...state, cart };
    feedback('');
    productCounters.get(item)?.(count);
    drawBasket(focusControl ? { item, delta } : undefined);
  }

  function drawProducts() {
    [...categories.children].forEach((tab, index) =>
      tab.setAttribute('aria-pressed', String(index === state.category)));
    productCounters.clear();
    products.replaceChildren(...shop.groups[state.category][1].map(item => {
      const product = card(item.name, item.image, () => adjust(item, 1), won(item.price));
      const update = selectionCounter(product, item.name + ' ' + won(item.price), item.unit);
      productCounters.set(item, update);
      update(state.cart.find(line => line.item === item)?.count ?? 0);
      return product;
    }));
  }

  function drawBasket(focusControl) {
    rows.replaceChildren();
    if (!state.cart.length) rows.append(node('li', 'kiosk-empty', '담은 상품이 없어요.'));
    let focused;
    for (const { item, count } of state.cart) {
      const row = node('li', 'kiosk-line');
      const copy = node('div', 'kiosk-line-copy');
      copy.append(node('strong', '', item.name), node('span', '', won(item.price * count)));
      const controls = node('div', 'kiosk-stepper');
      const decrease = button('−', () => adjust(item, -1, true));
      const increase = button('+', () => adjust(item, 1, true));
      decrease.setAttribute('aria-label', item.name + ' 수량 줄이기');
      increase.setAttribute('aria-label', item.name + ' 수량 늘리기');
      controls.append(decrease, node('span', '', count + ' ' + item.unit), increase);
      row.append(photo(item.image), copy, controls);
      rows.append(row);
      if (focusControl?.item === item) focused = focusControl.delta < 0 ? decrease : increase;
    }
    jump.textContent = '주문 금액 · ' + won(orderTotal(state.cart));
    checkout.disabled = resetOrder.disabled = state.cart.length === 0;
    if (focusControl) (focused || rows.querySelector('button') || products.querySelector('button'))?.focus();
  }

  drawProducts();
  drawBasket();
}

function kioskTicket(cart, payment) {
  const ticket = node('section', 'kiosk-ticket');
  ticket.setAttribute('aria-labelledby', 'kiosk-ticket-title');
  const title = node('h2', '', '연습용 영수증');
  title.id = 'kiosk-ticket-title';
  const number = node('p', 'kiosk-order-number', '주문 번호 ' + payment.orderNumber);
  const list = node('ul', 'kiosk-ticket-items');
  for (const { item, count } of cart) {
    const row = node('li');
    row.append(node('span', '', wording(item, count)), node('strong', '', won(item.price * count)));
    list.append(row);
  }
  ticket.append(title, number, list, node('p', 'kiosk-total', '현금 결제 ' + won(orderTotal(cart))),
    node('p', '', '받은 돈 ' + won(payment.tendered) + ' · 거스름돈 ' + won(payment.change)));
  app.append(ticket);
}

function paymentScreen(shop) {
  const { view, cart, payment } = state;
  const due = orderTotal(cart);
  /* 거스름돈 받기 — 얼마를 받아야 하는지 아이가 골라 본다 (운영자 요청: 거스름돈 받기도 학습).
     맞으면 ✓ 뒤 저절로 받기, 틀리면 ✕ + 안내(감점) 후 다시 고르기 */
  if (view === 'change') {
    heading('거스름돈 받기', '거스름돈은 얼마일까요?', shop.name);
    const sum = node('div', 'pay-cash-summary');
    sum.append(node('span', '', '주문 금액 ' + won(due)), node('span', '', '낸 돈 ' + won(payment.tendered)));
    app.append(sum);
    const choices = payment.changeChoices?.length ? payment.changeChoices : changeChoices(payment.change, due);
    const grid = group('grid change-choices', ...choices.map(amount => {
      const option = button('', () => {
        if (grid.classList.contains('is-done') || option.classList.contains('wrong')) return;
        if (amount === payment.change) {
          option.classList.add('right');
          grid.classList.add('is-done');
          feedback('');
          setTimeout(() => { if (state.view === 'change') changeShop('receive'); }, 500);   /* ✓ 만 잠깐 보이고 바로 받기 (1.2초는 느리다는 운영자 의견) */
        } else {
          option.classList.add('wrong');
          miss('낸 돈에서 주문 금액을 빼 보세요.', '거스름돈');
          /* 남은 보기에서 아무거나 누르지 않게 — 정답을 강조해 보여 주고 따라 누르게 한다 (센터 선생님 의견) */
          showAnswer(grid.children[choices.indexOf(payment.change)], [...grid.children]);
        }
      });
      option.classList.add('change-choice');
      option.append(changePictures(amount), node('strong', '', won(amount)));
      return option;
    }));
    feedbackLine();
    return;
  }

  if (!Array.isArray(state.cash)) state = { ...state, cash: [] };
  const prompt = '낼 금액은 ' + won(due) + '이에요. 낼 지폐를 골라 보세요.';
  heading('현금으로 결제', prompt, shop.name);
  const paidLabel = node('p', 'pay-total');
  paidLabel.setAttribute('aria-live', 'polite');
  const counters = new Map();
  const choices = group('grid actions pay-notes', ...noteValues.map(value => {
    const label = won(value) + ' 담기';
    const choice = card(label, notes[value].image, () => {
      if (state.cash.length >= 20) {
        feedback('‘다시 선택’을 눌러 다시 골라 보세요.');
        return;
      }
      state = { ...state, cash: [...state.cash, value] };
      app.querySelector('.problem-feedback').textContent = '';
      updateCash();
    });
    counters.set(value, selectionCounter(choice, label, '장'));
    return choice;
  }));
  feedbackLine();
  const resetCash = button('다시 선택', () => {
    state = { ...state, cash: [] };
    feedback('');
    updateCash();
    choices.querySelector('button').focus();
  });
  const selection = node('div', 'cash-selection');
  selection.append(paidLabel, resetCash);
  choices.before(selection);
  const submitCash = button('결제하기', () => {
    const tendered = total(state.cash);
    if (tendered < due) {
      miss(won(due - tendered) + '이 더 필요해요. 지폐를 더 담아 보세요.', '돈 내기');
      return;
    }
    const change = tendered - due;
    finishPayment('현금', tendered, change);
  }, true);
  submitCash.classList.add('payment-end-action');
  app.append(submitCash);

  function updateCash() {
    for (const [value, updateCount] of counters) {
      updateCount(state.cash.filter(note => note === value).length);
    }
    paidLabel.textContent = '담은 금액 ' + won(total(state.cash));
    resetCash.disabled = state.cash.length === 0;
  }
  updateCash();
}

function receipt(cart, editable) {
  const rows = cart.map(({ item, count }) => {
    const row = node('li', 'receipt-row');
    const label = wording(item, count);
    row.append(repeated(item, count), node('span', 'receipt-label', label), node('span', 'receipt-price', won(item.price * count)));
    if (editable) {
      const edit = button('수량 바꾸기', () => changeShop('quantity', { item, count }));
      edit.setAttribute('aria-label', item.name + ' 수량 바꾸기');
      const remove = button('빼기', () => {
        const updated = cart.filter(line => line.item !== item);
        changeShop('cart', { cart: updated, notice: item.name + ' 빼기를 마쳤어요.' }, false);
      });
      remove.setAttribute('aria-label', item.name + ' 빼기');
      row.append(edit, remove);
    }
    return row;
  });
  const list = node('ul', 'receipt');
  list.append(...rows);
  app.append(list);
  if (cart.length) app.append(node('p', 'pay-total', '합계 ' + won(orderTotal(cart))));
}

function showPickup(cart, menu) {
  const list = node('ul', 'goods-pickup');
  list.setAttribute('aria-label', menu ? '받은 메뉴' : '받은 상품');
  const wholeProduce = { 'fruit-10': 'whole-kiwi', 'vegetable-5': 'whole-napa-cabbage' };
  for (const { item, count } of cart) {
    const line = node('li', 'goods-pickup-line');
    const pictures = node('div', 'goods-pickup-photos');
    const image = wholeProduce[item.image] ?? item.image;
    for (let index = 0; index < count; index++) pictures.append(photo('pickup/' + image));
    line.append(pictures, node('p', '', wording(item, count)));
    list.append(line);
  }
  app.append(list);
}

function shopScreen(shop) {
  const { view, category, cart, item, count, notice } = state;
  const kiosk = usesOrderScreen;
  const menu = shop.submit === '주문하기';
  if (view === 'kiosk-order') {
    kioskOrder(shop);
    return;
  }
  if (view === 'entrance') {
    const prompt = shop.name + '에 왔어요.';
    const label = menu ? '메뉴판 보기' : '진열대 보기';
    heading(shop.name, prompt);
    group('single', card(label, shop.image, () => changeShop('items')));
    return;
  }
  if (view === 'items') {
    heading(shop.name, shop.prompt);
    if (shop.groups.length > 1) {
      const categories = shop.groups.map(([name], index) => {
        const tab = button(name, () => changeShop('items', { category: index }, false));
        tab.setAttribute('aria-pressed', index === category);
        return tab;
      });
      group('categories', ...categories);
    }
    group('grid items', ...shop.groups[category][1].map(product => {
      const count = cart.find(line => line.item === product)?.count ?? 0;
      const choice = card(product.name, product.image, () => {
        changeShop('quantity', { item: product, count: count || 1 });
      }, won(product.price));
      selectionCounter(choice, product.name + ' ' + won(product.price), product.unit)(count);
      return choice;
    }));
    if (cart.length) group('controls', button(shop.container + ' 보기', () => changeShop('cart', { notice: '' })));
    return;
  }
  if (view === 'quantity') {
    const prompt = '몇 ' + item.unit + (menu ? ' 주문할까요?' : ' 살까요?');
    heading(item.name, prompt, shop.name);
    const numbers = Array.from({ length: item.maxQuantity ?? shop.maxQuantity ?? 5 }, (_, index) => {
      const quantity = index + 1;
      const choice = button(String(quantity), () => changeShop('confirm', { count: quantity }));
      choice.setAttribute('aria-label', wording(item, quantity));
      choice.append(repeated(item, quantity));
      return choice;
    });
    group('quantities', ...numbers);
    return;
  }
  if (view === 'confirm') {
    const label = wording(item, count);
    heading(label, label + ' 주세요.', shop.name);
    group('quantity-photo', repeated(item, count));
    group('controls', card(shop.add, shop.containerImage, saveQuantity));
    return;
  }
  if (view === 'cart') {
    const prompt = cart.length ? shop.confirm : '아직 고른 것이 없어요.';
    heading(shop.container, notice || prompt, shop.name);
    receipt(cart, true);
    feedbackLine();
    const actions = [button(shop.more, () => changeShop('items', { notice: '' })), button(shop.submit, submitCart, true)];
    group('controls', ...actions);
    return;
  }
  /* 결제는 현금만. 예전 기록에 남은 'pay-method'·'card' 화면도 현금 결제로 연다 */
  if (['pay-method', 'cash', 'card', 'change'].includes(view)) {
    paymentScreen(shop);
    return;
  }
  if (view === 'receive') {
    const { payment } = state;
    const text = '현금으로 ' + won(orderTotal(cart)) + '을 결제했어요.';
    heading('결제했어요', text, shop.name);
    if (kiosk) kioskTicket(cart, payment);
    else receipt(cart, false);
    const receive = button(shop.receive, () => changeShop('shop-done'), true);
    receive.classList.add('payment-end-action');
    app.append(receive);
    return;
  }
  heading('다 했어요!', shop.done, shop.name, 'cheer');
  rewardOnce();
  nextOrderButton('다음 주문');
  showPickup(cart, menu);
}

/* 하루랑 보상 — 주문 하나를 끝낼 때마다 세트에 점수를 적고, 세 번째에 70점 이상이면 별 하나.
   같은 완료 화면이 다시 그려져도 한 번만 센다 (결과는 state.set 에 남겨 다시 그릴 때 같은 문장) */
function rewardOnce(parent = app) {
  if (!state.set) {
    if (kioskSet.id !== state.id) kioskSet = { id: state.id, scores: [] };
    kioskSet.scores.push(Math.max(0, 100 - orderMisses * 10));
    /* 학습 기록 — 주문(ATM 은 문제) 하나마다: 실수 없이 끝냈나, 무엇을 틀렸나 */
    window.HaruRewards?.record?.({ place: state.id, total: 1, first: orderMisses ? 0 : 1, errors: orderErrors });
    const done = kioskSet.scores.length;
    const result = { done, star: null };
    if (done >= SET) {
      const average = kioskSet.scores.reduce((a, b) => a + b, 0) / done;
      result.star = average >= (window.HaruRewards?.PASS ?? 70);
      if (result.star) window.HaruRewards?.award(state.id);
      kioskSet = { id: state.id, scores: [] };
    }
    state.set = result;
  }
  const { done, star } = state.set;
  const word = state.id === 'atm' ? '문제' : '주문';
  const text = star === null ? word + ' ' + done + ' / ' + SET + ' · ' + SET + '번 하면 별을 받아요'
    : star ? SET + '번 모두 했어요! 별을 받았어요'
    : SET + '번 모두 했어요! 실수를 줄이면 별을 받아요';
  parent.append(node('p', 'set-progress' + (star ? ' is-star' : ''), text));
}

function atmScreen(step, scene, choose) {
  const cardAction = step === 'card' || step === 'returnCard';
  /* 금액 화면(입금·출금 모두): 금액을 고른 뒤 같은 화면 아래의 현금 투입·수령구를 누른다 */
  const depositPick = step === 'amount';
  const cashAction = depositPick;
  let picked = null;
  const title = node('h1', 'atm-screen-title', 'ATM');
  title.tabIndex = -1;
  app.append(title);
  /* 할 일 — 어느 단계에서든 위에 늘 보이게 (금액을 잊지 않게). 다시 듣기도 여기 */
  const task = node('div', 'atm-task');
  const replayProblem = button('다시 듣기', readProblem);
  replayProblem.classList.add('atm-task-replay');
  task.append(node('p', 'atm-screen-goal', state.goal), replayProblem);
  if (scene) task.prepend(setProgress());
  /* 기계 몸통 — 위는 화면, 아래는 카드 투입구·현금 투입·수령구 */
  const machine = node('section', 'atm-machine');
  machine.setAttribute('aria-label', 'ATM');
  const panel = node('div', 'atm-display' + (scene ? '' : ' is-done'));
  panel.setAttribute('aria-label', 'ATM 거래 화면');
  machine.append(panel);

  if (!scene) {
    panel.append(node('span', 'atm-done-mark', '✓'), node('p', 'atm-screen-message', atm.done));
    rewardOnce(panel);
    nextOrderButton('다음 문제', panel);
    app.append(task, machine);
    return;
  }
  /* 처음 화면은 안내 없이 '어서 오세요' — 무엇을 먼저 할지는 아이가 고른다 */
  panel.append(node('p', 'atm-screen-message', scene.prompt || (step === atm.start ? '어서 오세요' : '')));
  if (step === atm.start) panel.append(node('p', 'atm-welcome-date', atmDate()));
  /* 거래 완료 — 입금증(출금은 거래 명세표)처럼 거래 내용을 보여 준다 */
  if (step === 'returnCard') panel.append(atmReceipt(state.values));
  if (!cardAction && (!cashAction || depositPick)) {
    const buttons = node('div', step === 'choice' ? 'atm-screen-buttons atm-service-menu' : 'atm-screen-buttons');
    /* 거래 종류·금액에서 틀리면 남은 버튼을 아무거나 누르지 않게 — 정답 버튼을 강조하고 나머지는 잠근다 (센터 선생님 의견) */
    const isRight = o => step === 'choice' ? !!o.values && o.values.deposit === state.target.deposit
      : step === 'amount' ? o.values?.amount === state.target.amount : false;
    const showRight = () => {
      const index = scene.options.findIndex(isRight);
      if (index >= 0) showAnswer(buttons.children[index], [...buttons.children]);
    };
    for (const option of scene.options) {
      const image = option.image ?? notes[option.values?.amount]?.image;
      const action = () => {
        if (!depositPick) {
          const before = state;
          choose(option);
          if (state === before) showRight();   /* 틀렸으면(화면 그대로) 정답 보기를 강조해 따라 누르게 */
          return;
        }
        if (option.values.amount !== state.target.amount) { miss('문제에 나온 금액을 다시 확인하고 골라 보세요.', 'ATM 금액'); showRight(); return; }
        /* 맞는 금액 — 고른 표시만 하고, 현금 투입구를 누르면 다음으로 */
        picked = option;
        clearAnswer([...buttons.children]);
        for (const other of buttons.children) other.disabled = false;
        feedback('');
        for (const other of buttons.children) {
          other.classList.toggle('is-picked', other === control);
          other.setAttribute('aria-pressed', String(other === control));
        }
      };
      const control = image ? card(option.label, image, action) : button(option.label, action);
      if (depositPick) control.setAttribute('aria-pressed', 'false');
      control.classList.add('atm-screen-action');
      buttons.append(control);
    }
    panel.append(buttons);
  }

  function slot(title, image, active) {
    const option = scene.options[0];
    const control = card(title, image, () => {
      if (active && depositPick) {
        if (picked) choose(picked);
        else miss('넣을 금액을 먼저 골라 주세요.', 'ATM 순서');
      } else if (active) choose(option);
      else {
        const hints = {
          card: 'ATM은 먼저 내 계좌를 확인해야 해요.',
          amount: state.values?.deposit ? '돈은 어디에 넣을까요?' : '돈은 어디에서 받을까요?',
          returnCard: '거래가 끝났어요. 아직 챙기지 않은 것이 있는지 살펴보세요.',
        };
        miss(hints[step] ?? '거래 화면에서 할 일을 먼저 확인해 보세요.', 'ATM 순서');
      }
    });
    control.classList.add('atm-slot');
    return control;
  }

  feedbackLine(panel);
  const slots = node('div', 'atm-slots');
  slots.append(
    ...atmSlots(step, state.target?.deposit).map(([title, image, active]) => slot(title, image, active)));
  machine.append(slots);
  /* 이용 순서 안내는 첫 화면('어서 오세요')에서만 (운영자 요청) */
  if (step === atm.start) app.append(task, atmGuide(state.target?.deposit), machine);
  else app.append(task, machine);
}

/* ATM 이용 순서 — 화면 밖(할 일 줄 아래)에 두는 안내문 (운영자 요청: 화면 안에 두면 버튼으로 알고 누른다).
   작은 동그란 사진을 화살표로 잇는다. 3번은 문제에 따라 돈 넣기 / 돈 받기 */
function atmGuide(deposit) {
  const guide = node('aside', 'atm-guide');
  guide.setAttribute('aria-label', 'ATM 이용 순서');
  const steps = node('ol', 'atm-steps');
  for (const [label, image] of [
    ['카드 넣기', 'bank-9'],
    ['거래 선택', 'atm-menu-balance'],
    [deposit ? '돈 넣기' : '돈 받기', deposit ? 'bank-10' : 'bank-11'],
    ['카드 받기', 'bank-12']
  ]) {
    const item = node('li');
    item.append(photo(image), node('span', '', label));
    steps.append(item);
  }
  guide.append(node('p', 'atm-guide-title', '이용 순서'), steps);
  return guide;
}

/* 투입구 두 칸의 이름·사진을 지금 할 일의 때에 맞춘다 (운영자 요청: 카드를 넣을 때와 뺄 때가 다르다)
   카드: 처음엔 '카드 넣기'(넣는 사진), 거래 중엔 '카드 투입구'(카드는 기계 안), 거래가 끝나면 '카드 받기'(빼는 사진)
   현금: 금액 화면에서 입금은 '현금 넣기'(넣는 사진), 출금은 '현금 받기'(나오는 사진), 그 밖엔 '현금 투입·수령구' */
function atmSlots(step, deposit) {
  const card = step === 'card' ? ['카드 넣기', 'bank-9', true]
    : step === 'returnCard' ? ['카드 받기', 'bank-12', true]
    : ['카드 투입구', 'bank-9', false];
  const cashImage = deposit ? 'bank-10' : 'bank-11';
  const cash = step === 'amount' ? [deposit ? '현금 넣기' : '현금 받기', cashImage, true]
    : ['현금 투입·수령구', cashImage, false];
  return [card, cash];
}

/* '어서 오세요' 화면의 날짜·시각 */
function atmDate() {
  const now = new Date();
  const two = n => String(n).padStart(2, '0');
  return now.getFullYear() + '년 ' + (now.getMonth() + 1) + '월 ' + now.getDate() + '일 (' + '일월화수목금토'[now.getDay()] + ') ' + two(now.getHours()) + ':' + two(now.getMinutes());
}

function atmReceipt({ deposit, amount }) {
  const paper = node('div', 'atm-receipt');
  paper.setAttribute('aria-label', deposit ? '입금증' : '거래 명세표');
  const now = new Date();
  const two = n => String(n).padStart(2, '0');
  const when = now.getFullYear() + '.' + two(now.getMonth() + 1) + '.' + two(now.getDate()) + ' ' + two(now.getHours()) + ':' + two(now.getMinutes());
  paper.append(node('strong', 'atm-receipt-title', deposit ? '입금증' : '거래 명세표'));
  const rows = node('dl', 'atm-receipt-rows');
  for (const [label, value, strong] of [
    ['거래 일시', when],
    ['거래 종류', deposit ? '현금 입금' : '현금 출금'],
    [deposit ? '입금 금액' : '출금 금액', amount.toLocaleString('ko-KR') + '원', true],
    ['처리 결과', '정상 처리']
  ]) {
    const row = node('div', strong ? 'is-amount' : '');
    row.append(node('dt', '', label), node('dd', '', value));
    rows.append(row);
  }
  paper.append(rows, node('small', '', '이용해 주셔서 감사합니다.'));
  return paper;
}

function atmActivityScreen() {
  const { step, values } = state;
  const nextStep = atm.steps[step];
  if (!nextStep) {
    atmScreen(step, null);
    return;
  }

  const scene = typeof nextStep === 'function' ? nextStep(values) : nextStep;
  atmScreen(step, scene, option => {
    if (step === 'choice' && option.values?.deposit !== state.target.deposit) {
      miss(option.values ? '돈을 넣는 일인지, 꺼내는 일인지 생각해 보세요.' :
        '돈이 오가는 거래를 골라 보세요.', 'ATM 거래 종류');
      return;
    }
    if (step === 'amount' && option.values.amount !== state.target.amount) {
      miss('문제에 나온 금액을 다시 확인하고 골라 보세요.', 'ATM 금액');
      return;
    }
    show({ ...state, step: option.next, values: { ...values, ...option.values } });
  });
}

function render() {
  app.replaceChildren();
  const { id, view } = state;
  app.classList.toggle('kiosk-session', usesOrderScreen && Boolean(shops[id]));
  app.classList.toggle('kiosk-order-screen', view === 'kiosk-order');
  const showGoal = view === 'kiosk-order';
  back.hidden = !navigation.hasPrevious && !area;
  home.hidden = view === 'home';
  replay.hidden = !showGoal;
  home.parentElement.hidden = home.hidden;
  if (view === 'home') {
    if (area) {
      heading(area.title, area.prompt, undefined, 'guide');
      if (area.id === 'kiosk') {
        const stores = places.filter(([key]) => key === 'mart' || Object.hasOwn(shops, key));
        group('grid places kiosk-menu',
          ...stores.map(([key, name, desc, image]) => card(name, image, () => startPlace(key), desc)),
          card('ATM', atm.image, () => openAtm(), '입금과 출금 연습'));
      }
      return;
    }
    heading('생활학습', '어디에 가 볼까요?');
    group('grid places', ...places.map(([key, name, desc, image]) =>
      card(name, image, () => startPlace(key), desc)));
    return;
  }
  if (view === 'places') {
    heading('마트', '어느 가게에 갈까요?');
    group('grid places', ...['fruit', 'vegetable'].map(key =>
      card(shops[key].name, shops[key].image, () => openShop(key))));
    return;
  }
  if (view === 'problem') {
    problemScreen();
    return;
  }
  if (showGoal) showProblemGoal();
  if (view === 'action') atmActivityScreen();
  else shopScreen(shops[id]);
}

back.addEventListener('click', () => navigation.back());
home.addEventListener('click', reset);
replay.addEventListener('click', readProblem);
if (area?.id === 'burger') openShop('burger', false);
else render();
