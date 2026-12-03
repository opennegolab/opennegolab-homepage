/* 하루랑 학습 공용 — 진행 막대, 틀렸을 때 정답 보여 주기, 다시 내기, 기록 모으기
   (아이 센터 선생님 의견, 2026-12)
   1) 진행 예고: 한 판에서 몇 문제가 남았는지 막대와 '3문제 남았어요' 로 늘 보여 준다
      — 끝을 예측할 수 있으면 버거움·이탈이 준다
   2) 오류 교정: 틀리면 남은 보기에서 아무거나 다시 누르게 하지 않는다.
      정답을 강조해 보여 주고(다른 보기는 잠금) 아이가 그 정답을 따라 누르게 한 뒤,
      같은 문제를 조금 뒤에 한 번 더 낸다 ('아무거나 누르다 보면 맞는다'를 배우지 않게)
   3) 기록: 문제 유형별로 나온 수·처음에 틀린 수를 모아 한 판 끝에 HaruRewards.record() 로 남긴다
   쓰는 곳: 비교하기, 돈 계산, 시계 읽기·하루 일과 (ES 모듈). 모양은 /haru/practice.css */

/* 진행 막대 — done: 이미 끝낸 문제 수, total: 이 판의 문제 수(다시 내는 문제 포함) */
export function progressBar(done, total, retry = false, words = {}) {
  const box = document.createElement('div');
  box.className = 'haru-progress';
  const left = total - done;
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', total + '문제 중 ' + (done + 1) + '번째');
  const bar = document.createElement('ol');
  bar.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < total; i++) {
    const step = document.createElement('li');
    if (i < done) step.className = 'is-done';
    else if (i === done) step.className = 'is-now';
    bar.append(step);
  }
  const text = document.createElement('p');
  text.textContent = left <= 1 ? (words.last || '마지막 문제예요') : (words.left ? words.left(left) : left + '문제 남았어요');
  if (retry) {
    const tag = document.createElement('span');
    tag.className = 'haru-retry-tag';
    tag.textContent = '한 번 더';
    text.append(tag);
  }
  box.append(bar, text);
  return box;
}

/* 틀렸을 때 — 고른 보기는 ✕, 정답 보기는 강조(따라 누르기), 다른 보기는 잠근다 */
export function showAnswer(answer, options) {
  for (const option of options) {
    if (option === answer) continue;
    option.disabled = true;
    option.classList.add('not-answer');
  }
  answer.disabled = false;
  answer.classList.add('show-answer');
  if (!answer.querySelector('.answer-tag')) {
    const tag = document.createElement('span');
    tag.className = 'answer-tag';
    tag.setAttribute('aria-hidden', 'true');
    tag.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V10m0-.5a1.5 1.5 0 0 1 3 0V11m0-.5a1.5 1.5 0 0 1 3 0v4.5a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.7L4.3 15a1.5 1.5 0 0 1 2.4-1.8L9 15.5"/></svg>정답';
    answer.append(tag);
  }
  answer.setAttribute('aria-label', (answer.getAttribute('aria-label') || answer.textContent) + ' — 정답이에요. 눌러 보세요');
}
export function clearAnswer(options) {
  for (const option of options) {
    option.classList.remove('show-answer', 'not-answer');
    option.querySelector('.answer-tag')?.remove();
  }
}

/* 틀린 문제를 조금 뒤에 한 번 더 — 사이에 다른 문제 두 개를 두고(남은 문제가 적으면 맨 끝에).
   다시 낸 문제는 점수에 넣지 않고, 또 틀려도 더 다시 내지 않는다 */
export function requeue(list, index, item) {
  if (item.retry) return false;
  const copy = { ...item, retry: true };
  list.splice(Math.min(list.length, index + 3), 0, copy);
  return true;
}

/* 기록 모으기 — tally.see('15분', 처음에 틀렸나), tally.error('긴 바늘 헷갈림') → tally.record({...}) */
export function tally() {
  const tags = {}, errors = {};
  return {
    see(tag, wrong) { if (!tag) return; const t = tags[tag] || (tags[tag] = [0, 0]); t[0]++; if (wrong) t[1]++; },
    error(name) { if (name) errors[name] = (errors[name] || 0) + 1; },
    save(rec) { window.HaruRewards?.record?.({ ...rec, tags, errors }); },
  };
}
