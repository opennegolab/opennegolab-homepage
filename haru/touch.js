/* 하루랑 공용 — 누르는 느낌과 생활 소리 (운영자 요청, 2026-12)
   1) 누르는 느낌: 휴대폰 앱처럼 버튼·카드를 누르는 동안 살짝 눌려 들어가고(작아짐), 손을 떼면 돌아온다.
      안드로이드(갤럭시)에서는 아주 짧게 '톡' 진동도 준다 (아이폰은 브라우저가 진동을 막아 모양만).
      스크롤하려고 손가락을 움직이면 눌림을 풀어 '눌린 줄 알았는데 안 눌린' 느낌이 없게 한다.
   2) 생활 소리: HaruSound.play('beep' | 'chime' | 'print' | 'card' | 'cash')
      — 키오스크 버튼 '삑', 메뉴·음식이 나왔을 때 '딩동', 영수증 출력, ATM 카드·현금 소리.
      소리 파일 없이 브라우저가 그때그때 만든다 (Web Audio, 외부 서비스 없음). 작은 소리로.
      맞음·틀림에는 소리를 넣지 않는다 (운영자 요청: 정답 여부는 ✓ / ✕ 표시만) */
(function () {
  if (window.HaruSound) return;

  /* ---------- 누르는 느낌 ---------- */
  const PRESSABLE = 'button, a[href], [role="button"], .photo-card, label.choice';
  const css = document.createElement('style');
  css.textContent =
    'button, a, [role="button"], .photo-card { -webkit-tap-highlight-color: transparent; touch-action: manipulation; }' +
    '.haru-press { transform: scale(.96) !important; filter: brightness(.96); transition: transform .06s ease-out, filter .06s ease-out !important; }' +
    '.haru-pressable-out { transition: transform .16s cubic-bezier(.3,1.6,.5,1), filter .16s ease-out; }' +
    '@media (prefers-reduced-motion: reduce) { .haru-press { transform: none !important; filter: brightness(.92); } }';
  (document.head || document.documentElement).append(css);

  let pressed = null, startX = 0, startY = 0, pressedAt = 0, releaseTimer = 0;
  function release() {
    if (!pressed) return;
    const el = pressed;
    pressed = null;
    /* 아주 짧게 톡 친 것도 눌린 모습이 보이게 잠깐 두었다가 푼다 */
    const wait = Math.max(0, 90 - (Date.now() - pressedAt));
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(() => {
      el.classList.add('haru-pressable-out');
      el.classList.remove('haru-press');
      setTimeout(() => el.classList.remove('haru-pressable-out'), 200);
    }, wait);
  }
  document.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    unlock();
    const el = e.target.closest && e.target.closest(PRESSABLE);
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true' || el.matches('[data-no-press]')) return;
    if (pressed && pressed !== el) { pressed.classList.remove('haru-press'); }
    clearTimeout(releaseTimer);
    pressed = el;
    startX = e.clientX; startY = e.clientY; pressedAt = Date.now();
    el.classList.remove('haru-pressable-out');
    el.classList.add('haru-press');
  }, { passive: true });
  document.addEventListener('pointermove', e => {
    if (pressed && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) release();   /* 스크롤하려는 손가락 */
  }, { passive: true });
  for (const type of ['pointerup', 'pointercancel', 'dragstart']) document.addEventListener(type, release, { passive: true });
  window.addEventListener('blur', release);

  /* 진동 — 실제로 눌렸을 때(click)만, 아주 짧게. 지원하지 않는 기기는 그냥 지나간다 */
  document.addEventListener('click', e => {
    const el = e.target.closest && e.target.closest(PRESSABLE);
    if (!el || el.disabled) return;
    try { if (navigator.vibrate) navigator.vibrate(8); } catch (err) {}
  }, true);

  /* ---------- 생활 소리 ---------- */
  let ctx = null;
  function audio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (err) { return null; }
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  /* 휴대폰 브라우저는 손으로 누른 뒤에만 소리를 낼 수 있다 — 첫 터치에 소리 장치를 깨워 둔다 */
  function unlock() { if (!ctx || ctx.state === 'suspended') audio(); }

  function tone(c, at, freq, length, volume, type = 'sine', bend) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (bend) osc.frequency.exponentialRampToValueAtTime(bend, at + length);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(c.destination);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }
  function noise(c, at, length, volume, filterFreq, q = 1) {
    const size = Math.max(1, Math.floor(c.sampleRate * length));
    const buffer = c.createBuffer(1, size, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buffer;
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = q;
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    src.connect(filter).connect(gain).connect(c.destination);
    src.start(at);
    src.stop(at + length + 0.02);
  }

  const SOUNDS = {
    /* 키오스크·ATM 화면을 누를 때 '삑' */
    beep(c, t) { tone(c, t, 1320, 0.07, 0.08, 'square'); },
    /* 주문한 메뉴가 나왔어요 — '딩동' */
    chime(c, t) { tone(c, t, 988, 0.7, 0.22); tone(c, t, 1976, 0.4, 0.04); tone(c, t + 0.38, 784, 0.9, 0.22); tone(c, t + 0.38, 1568, 0.5, 0.04); },
    /* 영수증이 나와요 — '지지직' 짧게 여러 번 */
    print(c, t) { for (let i = 0; i < 9; i++) noise(c, t + i * 0.075, 0.05, 0.12, 2600, 2); tone(c, t + 0.72, 1500, 0.05, 0.05, 'square'); },
    /* 카드가 들어가고 나와요 — '스르륵 딸깍' */
    card(c, t) { noise(c, t, 0.28, 0.12, 1500, 0.8); tone(c, t + 0.28, 520, 0.05, 0.12, 'triangle'); },
    /* 지폐를 세요 — '촤라락' */
    cash(c, t) { for (let i = 0; i < 14; i++) noise(c, t + i * 0.035, 0.03, 0.1, 3800, 1.5); noise(c, t + 0.52, 0.12, 0.06, 900, 0.7); },
  };

  window.HaruSound = {
    /* delay: 초 — 앞 소리 뒤에 이어서 낼 때 */
    play(name, delay = 0) {
      const make = SOUNDS[name];
      const c = make && audio();
      if (!c) return;
      try { make(c, c.currentTime + 0.01 + delay); } catch (err) {}
    },
  };
})();
