import {
  CROSS,
  EMPTY,
  FILL,
  SIZES,
  evaluateLine,
  generate,
  isSolved,
  progressOf,
} from './logic.js';
import { createDuel } from '../shared/duel.js';

const $ = (id) => document.getElementById(id);
const el = {
  game: $('game'),
  wrap: $('board-wrap'),
  puzzle: $('puzzle'),
  corner: $('corner'),
  colClues: $('col-clues'),
  rowClues: $('row-clues'),
  board: $('board'),
  myPct: $('my-pct'),
  clockText: $('clock-text'),
  oppPanel: $('opp-panel'),
  oppBar: $('opp-bar'),
  oppPct: $('opp-pct'),
  btnFill: $('btn-fill'),
  btnCross: $('btn-cross'),
  btnUndo: $('btn-undo'),
};

const state = {
  phase: 'idle', // 'idle' | 'countdown' | 'play' | 'over'
  n: 10,
  sizeKey: '10',
  solution: [],
  rowClues: [],
  colClues: [],
  totalFilled: 0,
  board: [],
  tool: FILL, // FILL | CROSS
  undoStack: [],
  startAt: 0,
  ms: 0,
  solved: false,
  isNewBest: false,
  bestMs: null,
  clock: 0,
  lastSentPct: -1,
  lastSendAt: 0,
  hoverR: -1,
  hoverC: -1,
  opp: newOpp(false),
};

let cellEls = [];
let rowClueEls = [];
let colClueEls = [];
let rowNumEls = [];
let colNumEls = [];

function newOpp(gone) {
  return { pct: 0, finished: false, solved: false, ms: 0, gone };
}

function formatTime(ms) {
  const tenths = Math.floor(Math.max(0, ms) / 100);
  const sec = Math.floor(tenths / 10);
  const d = tenths % 10;
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}.${d}`;
}

function bestKey(n) {
  return `jn-nonogram-best-${n}`;
}

function loadBest(n) {
  try {
    const raw = localStorage.getItem(bestKey(n));
    const v = raw ? Number(raw) : NaN;
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

function saveBest(n, ms) {
  try {
    localStorage.setItem(bestKey(n), String(ms));
  } catch {
    // 스토리지 제한 환경 무시
  }
}

// 로비 미니 5×5 하트 노노그램 미리보기
const MINI_HEART = [
  0, 1, 0, 1, 0,
  1, 1, 1, 1, 1,
  1, 1, 1, 1, 1,
  0, 1, 1, 1, 0,
  0, 0, 1, 0, 0,
];
const miniRule = `
  <div class="rule" role="img" aria-label="숫자 힌트에 맞춰 칸을 채우는 노노그램">
    <div class="mini-nono">
      <div></div>
      <div class="mini-cols">${[2, 4, 4, 4, 2].map((v) => `<span>${v}</span>`).join('')}</div>
      <div class="mini-rows">${[[1, 1], [5], [5], [3], [1]].map((r) => `<span>${r.join(' ')}</span>`).join('')}</div>
      <div class="mini-grid">${MINI_HEART.map((v, i) => `<i class="${v ? 'f' : (i === 0 || i === 2 || i === 4 ? 'x' : '')}"></i>`).join('')}</div>
    </div>
  </div>`;

const duel = createDuel({
  gameId: 'nonogram',
  rule: miniRule,
  chips: [
    { icon: 'clock', text: '스피드 레이스', label: '시간 빨리 클리어하면 승리' },
    { icon: 'check', text: '5·10·15', label: '세 가지 크기 선택' },
  ],
  levels: [
    ['5', 'lv1', '5×5'],
    ['10', 'lv2', '10×10'],
    ['15', 'lv3', '15×15'],
  ],
  levelsLabel: '보드 크기',
  defaultLevel: '10',
  onStart: ({ seed, level, mode }) => newGame(seed, level, mode),
  onMessage(msg) {
    const opp = state.opp;
    if (msg.t === 'progress') {
      opp.pct = Math.max(0, Math.min(100, Math.round(msg.pct || 0)));
      renderOpp();
    } else if (msg.t === 'end') {
      Object.assign(opp, { finished: true, solved: !!msg.solved, ms: msg.ms || 0, pct: msg.pct ?? 100 });
      renderOpp();
      if (state.phase === 'play' && opp.solved) {
        stop();
        duel.toast('상대 클리어!');
        renderResult();
      } else if (state.phase === 'over') {
        renderResult();
      }
    }
  },
  onPeerGone() {
    state.opp.gone = true;
    if (state.phase === 'over') renderResult();
  },
  onLeave() {
    clearInterval(state.clock);
    state.phase = 'idle';
    drag = null;
  },
});

// ---------- 보드 DOM 생성 & 동적 레이아웃 ----------
function buildBoardDOM() {
  const n = state.n;
  el.puzzle.classList.remove('solved');
  el.puzzle.style.setProperty('--n', String(n));
  el.corner.textContent = `${n}×${n}`;

  el.colClues.innerHTML = '';
  el.rowClues.innerHTML = '';
  el.board.innerHTML = '';

  colClueEls = [];
  colNumEls = [];
  for (let c = 0; c < n; c++) {
    const col = document.createElement('div');
    col.className = 'col-clue';
    if (n > 5 && (c + 1) % 5 === 0 && c < n - 1) col.classList.add('br5');
    const spans = [];
    for (const num of state.colClues[c]) {
      const sp = document.createElement('span');
      sp.className = 'clue-num';
      sp.textContent = num;
      col.append(sp);
      spans.push(sp);
    }
    el.colClues.append(col);
    colClueEls.push(col);
    colNumEls.push(spans);
  }

  rowClueEls = [];
  rowNumEls = [];
  for (let r = 0; r < n; r++) {
    const row = document.createElement('div');
    row.className = 'row-clue';
    if (n > 5 && (r + 1) % 5 === 0 && r < n - 1) row.classList.add('bb5');
    const spans = [];
    for (const num of state.rowClues[r]) {
      const sp = document.createElement('span');
      sp.className = 'clue-num';
      sp.textContent = num;
      row.append(sp);
      spans.push(sp);
    }
    el.rowClues.append(row);
    rowClueEls.push(row);
    rowNumEls.push(spans);
  }

  cellEls = [];
  for (let i = 0; i < n * n; i++) {
    const r = Math.floor(i / n);
    const c = i % n;
    const cell = document.createElement('div');
    cell.className = 'cell';
    if (n > 5 && (c + 1) % 5 === 0 && c < n - 1) cell.classList.add('br5');
    if (n > 5 && (r + 1) % 5 === 0 && r < n - 1) cell.classList.add('bb5');
    if (c === n - 1) cell.classList.add('last-col');
    if (r === n - 1) cell.classList.add('last-row');
    cell.dataset.r = r;
    cell.dataset.c = c;
    el.board.append(cell);
    cellEls.push(cell);
  }
}

function applyCellSize(cellPx) {
  const n = state.n;
  const clueFont = Math.max(9, Math.min(17, Math.round(cellPx * (n === 15 ? 0.48 : 0.44))));
  el.puzzle.style.setProperty('--cell', `${cellPx}px`);
  el.puzzle.style.setProperty('--clue-font', `${clueFont}px`);
}

function layout() {
  if (el.game.hidden || !state.n) return;
  const n = state.n;
  const availW = Math.max(200, el.wrap.clientWidth - 20);
  const availH = Math.max(200, el.wrap.clientHeight - 10);
  const maxRowLen = Math.max(...state.rowClues.map((c) => c.length));
  const maxColLen = Math.max(...state.colClues.map((c) => c.length));

  const maxCell = n === 5 ? 64 : n === 10 ? 44 : 34;
  const minCell = n === 15 ? 14 : 20;

  const estW = (availW - 14) / (n + Math.max(1.6, maxRowLen * 0.62 + 0.5));
  const estH = (availH - 14) / (n + Math.max(1.6, maxColLen * 0.62 + 0.5));
  let cell = Math.floor(Math.max(minCell, Math.min(maxCell, estW, estH)));
  applyCellSize(cell);

  // 실제 렌더된 퍼즐이 뷰포트를 살짝 넘으면 1px씩 줄여 완벽히 맞춘다
  let guard = 24;
  while (guard-- > 0 && cell > minCell && (el.puzzle.offsetWidth > availW || el.puzzle.offsetHeight > availH)) {
    cell -= 1;
    applyCellSize(cell);
  }
}

window.addEventListener('resize', layout);
window.visualViewport?.addEventListener('resize', layout);

// ---------- 렌더링 ----------
function syncCell(i) {
  const v = state.board[i];
  const cell = cellEls[i];
  cell.classList.toggle('fill', v === FILL);
  cell.classList.toggle('cross', v === CROSS);
}

function syncRowClue(r) {
  const n = state.n;
  const line = new Int8Array(n);
  for (let c = 0; c < n; c++) line[c] = state.board[r * n + c];
  const ev = evaluateLine(line, state.rowClues[r]);
  rowClueEls[r].classList.toggle('done', ev.done);
  rowClueEls[r].classList.toggle('error', ev.error);
  const spans = rowNumEls[r];
  for (let k = 0; k < spans.length; k++) {
    spans[k].classList.toggle('matched', ev.matched[k]);
  }
}

function syncColClue(c) {
  const n = state.n;
  const line = new Int8Array(n);
  for (let r = 0; r < n; r++) line[r] = state.board[r * n + c];
  const ev = evaluateLine(line, state.colClues[c]);
  colClueEls[c].classList.toggle('done', ev.done);
  colClueEls[c].classList.toggle('error', ev.error);
  const spans = colNumEls[c];
  for (let k = 0; k < spans.length; k++) {
    spans[k].classList.toggle('matched', ev.matched[k]);
  }
}

function syncAllClues() {
  for (let r = 0; r < state.n; r++) syncRowClue(r);
  for (let c = 0; c < state.n; c++) syncColClue(c);
}

function setHighlight(r, c) {
  if (state.hoverR === r && state.hoverC === c) return;
  const n = state.n;
  if (state.hoverR >= 0) {
    rowClueEls[state.hoverR]?.classList.remove('active');
    for (let j = 0; j < n; j++) cellEls[state.hoverR * n + j]?.classList.remove('hl', 'hl-cur');
  }
  if (state.hoverC >= 0) {
    colClueEls[state.hoverC]?.classList.remove('active');
    for (let i = 0; i < n; i++) cellEls[i * n + state.hoverC]?.classList.remove('hl', 'hl-cur');
  }
  state.hoverR = r;
  state.hoverC = c;
  if (r >= 0 && c >= 0) {
    rowClueEls[r]?.classList.add('active');
    colClueEls[c]?.classList.add('active');
    for (let j = 0; j < n; j++) cellEls[r * n + j]?.classList.add('hl');
    for (let i = 0; i < n; i++) cellEls[i * n + c]?.classList.add('hl');
    cellEls[r * n + c]?.classList.add('hl-cur');
  }
}

function updateProgress(forceSend = false) {
  const pct = Math.round(progressOf(state.board, state.solution, state.totalFilled) * 100);
  el.myPct.textContent = `${pct}%`;
  if (duel.mode === 'pvp' && state.phase === 'play') {
    const now = performance.now();
    if (forceSend || (pct !== state.lastSentPct && now - state.lastSendAt >= 120)) {
      state.lastSentPct = pct;
      state.lastSendAt = now;
      duel.send({ t: 'progress', pct });
    }
  }
}

function renderOpp() {
  const pct = state.opp.pct;
  el.oppBar.style.width = `${pct}%`;
  el.oppPct.textContent = `${pct}%`;
}

function syncTools() {
  el.btnFill.setAttribute('aria-pressed', String(state.tool === FILL));
  el.btnCross.setAttribute('aria-pressed', String(state.tool === CROSS));
  el.btnUndo.disabled = state.undoStack.length === 0 || state.phase !== 'play';
}

// ---------- 셀 편집 & 드래그 (축 잠금 + 보간 + 스마트 페인트) ----------
let drag = null;

function pointToCell(clientX, clientY) {
  const rect = el.board.getBoundingClientRect();
  const n = state.n;
  const col = Math.floor(((clientX - rect.left) / rect.width) * n);
  const row = Math.floor(((clientY - rect.top) / rect.height) * n);
  return {
    r: Math.max(0, Math.min(n - 1, row)),
    c: Math.max(0, Math.min(n - 1, col)),
  };
}

function applyAt(r, c, d) {
  const idx = r * state.n + c;
  const cur = state.board[idx];
  let next = cur;
  if (d.action === 'fill') {
    if (cur === EMPTY) next = FILL;
  } else if (d.action === 'cross') {
    if (cur === EMPTY) next = CROSS;
  } else if (d.action === 'erase') {
    if (cur === d.eraseTarget) next = EMPTY;
  }
  if (next === cur) return false;
  if (!d.stroke.has(idx)) d.stroke.set(idx, cur);
  state.board[idx] = next;
  syncCell(idx);
  syncRowClue(r);
  syncColClue(c);
  return true;
}

function checkSolved() {
  if (state.phase !== 'play') return false;
  if (!isSolved(state.board, state.rowClues, state.colClues)) return false;
  finish();
  return true;
}

el.board.addEventListener('contextmenu', (e) => e.preventDefault());

el.board.addEventListener('pointerdown', (e) => {
  if (state.phase !== 'play') return;
  if (e.button !== 0 && e.button !== 2) return;
  e.preventDefault();
  el.board.setPointerCapture(e.pointerId);

  const { r, c } = pointToCell(e.clientX, e.clientY);
  const idx = r * state.n + c;
  const cur = state.board[idx];
  const tool = e.button === 2 ? (state.tool === FILL ? CROSS : FILL) : state.tool;

  let action;
  let eraseTarget = EMPTY;
  if (cur === EMPTY) {
    action = tool === FILL ? 'fill' : 'cross';
  } else {
    action = 'erase';
    eraseTarget = cur;
  }

  drag = {
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    startR: r,
    startC: c,
    lastR: r,
    lastC: c,
    axis: null,
    action,
    eraseTarget,
    stroke: new Map(),
  };

  setHighlight(r, c);
  if (applyAt(r, c, drag)) {
    updateProgress();
    if (checkSolved()) {
      drag = null;
      return;
    }
  }
});

el.board.addEventListener('pointermove', (e) => {
  if (state.phase !== 'play') return;
  const { r: rawR, c: rawC } = pointToCell(e.clientX, e.clientY);

  if (!drag) {
    if (e.pointerType === 'mouse') setHighlight(rawR, rawC);
    return;
  }
  if (e.pointerId !== drag.pointerId) return;

  // 첫 이동에서 가로/세로 축 잠금 → 15×15에서도 직선 드래그가 빗나가지 않음
  if (drag.axis === null && (rawR !== drag.startR || rawC !== drag.startC)) {
    drag.axis = Math.abs(e.clientX - drag.startX) >= Math.abs(e.clientY - drag.startY) ? 'row' : 'col';
  }

  const targetR = drag.axis === 'row' ? drag.startR : drag.axis === 'col' ? rawR : drag.startR;
  const targetC = drag.axis === 'col' ? drag.startC : drag.axis === 'row' ? rawC : drag.startC;

  setHighlight(targetR, targetC);

  if (targetR === drag.lastR && targetC === drag.lastC) return;

  let changed = false;
  if (drag.axis === 'row') {
    const step = targetC > drag.lastC ? 1 : -1;
    for (let c = drag.lastC + step; c !== targetC + step; c += step) {
      if (applyAt(targetR, c, drag)) changed = true;
    }
  } else if (drag.axis === 'col') {
    const step = targetR > drag.lastR ? 1 : -1;
    for (let r = drag.lastR + step; r !== targetR + step; r += step) {
      if (applyAt(r, targetC, drag)) changed = true;
    }
  }
  drag.lastR = targetR;
  drag.lastC = targetC;

  if (changed) {
    updateProgress();
    if (checkSolved()) {
      drag = null;
    }
  }
});

function endDrag(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  if (drag.stroke.size > 0) {
    state.undoStack.push(drag.stroke);
    if (state.undoStack.length > 100) state.undoStack.shift();
    syncTools();
  }
  drag = null;
  if (e.pointerType !== 'mouse') setHighlight(-1, -1);
}

el.board.addEventListener('pointerup', endDrag);
el.board.addEventListener('pointercancel', endDrag);
el.board.addEventListener('pointerleave', () => {
  if (!drag) setHighlight(-1, -1);
});

// ---------- 도구 버튼 & 키보드 ----------
function setTool(tool) {
  state.tool = tool;
  syncTools();
}

function undo() {
  if (state.phase !== 'play' || state.undoStack.length === 0) return;
  const stroke = state.undoStack.pop();
  const touchedRows = new Set();
  const touchedCols = new Set();
  for (const [idx, prev] of stroke) {
    state.board[idx] = prev;
    syncCell(idx);
    touchedRows.add(Math.floor(idx / state.n));
    touchedCols.add(idx % state.n);
  }
  touchedRows.forEach(syncRowClue);
  touchedCols.forEach(syncColClue);
  syncTools();
  updateProgress();
}

el.btnFill.addEventListener('pointerdown', (e) => { e.preventDefault(); setTool(FILL); });
el.btnCross.addEventListener('pointerdown', (e) => { e.preventDefault(); setTool(CROSS); });
el.btnUndo.addEventListener('pointerdown', (e) => { e.preventDefault(); undo(); });

document.addEventListener('keydown', (e) => {
  if (state.phase !== 'play') return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === ' ' || e.key.toLowerCase() === 'x') {
    e.preventDefault();
    setTool(state.tool === FILL ? CROSS : FILL);
  } else if (e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
  }
});

// ---------- 게임 진행 ----------
function newGame(seed, sizeKey, mode) {
  clearInterval(state.clock);
  drag = null;
  const key = SIZES[sizeKey] ? sizeKey : '10';
  const p = generate(seed, key);

  Object.assign(state, {
    n: p.n,
    sizeKey: key,
    solution: p.solution,
    rowClues: p.rowClues,
    colClues: p.colClues,
    totalFilled: p.totalFilled,
    board: new Array(p.n * p.n).fill(EMPTY),
    tool: FILL,
    undoStack: [],
    ms: 0,
    solved: false,
    isNewBest: false,
    bestMs: loadBest(p.n),
    lastSentPct: -1,
    lastSendAt: 0,
    hoverR: -1,
    hoverC: -1,
    opp: newOpp(duel.oppGone),
  });

  el.myPct.textContent = '0%';
  el.clockText.textContent = '0:00.0';
  el.oppPanel.hidden = mode !== 'pvp';
  renderOpp();
  buildBoardDOM();
  syncAllClues();
  syncTools();
  layout();

  if (mode === 'pvp') {
    state.phase = 'countdown';
    duel.countdown(play);
  } else {
    play();
  }
}

function play() {
  state.phase = 'play';
  state.startAt = performance.now();
  syncTools();
  state.clock = setInterval(() => {
    el.clockText.textContent = formatTime(performance.now() - state.startAt);
  }, 50);
}

function stop() {
  state.phase = 'over';
  state.ms = Math.round(performance.now() - state.startAt);
  clearInterval(state.clock);
  el.clockText.textContent = formatTime(state.ms);
  setHighlight(-1, -1);
  syncTools();
}

function finish() {
  stop();
  state.solved = true;
  el.myPct.textContent = '100%';
  el.puzzle.classList.add('solved');

  if (duel.mode !== 'pvp') {
    if (state.bestMs === null || state.ms < state.bestMs) {
      state.bestMs = state.ms;
      state.isNewBest = true;
      saveBest(state.n, state.ms);
    }
  } else {
    duel.send({ t: 'end', solved: true, ms: state.ms, pct: 100 });
  }

  // 완성된 그림을 잠깐 감상한 뒤 결과 카드 표시
  setTimeout(() => {
    if (state.phase === 'over') renderResult();
  }, 550);
}

// 1 = 내 승, -1 = 내 패, 0 = 무승부
function decide(me, opp) {
  if (me.solved && opp.solved) return me.ms === opp.ms ? 0 : me.ms < opp.ms ? 1 : -1;
  if (me.solved) return 1;
  if (opp.solved) return -1;
  if (opp.gone) return 1;
  return 0;
}

function renderArtHtml() {
  const cells = state.solution.map((v) => `<i class="${v ? 'on' : ''}"></i>`).join('');
  return `<div class="result-art" style="--art-n:${state.n}" aria-label="완성된 그림">${cells}</div>`;
}

function renderResult() {
  const myPct = state.solved ? 100 : Math.round(progressOf(state.board, state.solution, state.totalFilled) * 100);
  const myValue = state.solved ? formatTime(state.ms) : `${myPct}%`;
  const sizeLabel = `${state.n}×${state.n}`;

  if (duel.mode !== 'pvp') {
    const bestHtml = state.isNewBest
      ? `<div class="best-tag">신기록!</div>`
      : state.bestMs !== null
        ? `<div class="best-tag">최고 ${formatTime(state.bestMs)}</div>`
        : '';
    duel.showResult({
      icon: 'star',
      tone: 'gold',
      title: '클리어!',
      extra: `${renderArtHtml()}${bestHtml ? `<div>${bestHtml}</div>` : ''}`,
      scores: [{ side: 'me', icon: 'clock', label: sizeLabel, value: myValue, win: true }],
    });
    return;
  }

  const opp = state.opp;
  const me = { solved: state.solved, ms: state.ms };
  const cmp = decide(me, opp);
  const result = cmp > 0
    ? { icon: 'trophy', tone: 'gold', title: '승리' }
    : cmp < 0
      ? { icon: 'sad', tone: 'lose', title: '패배' }
      : { icon: 'even', tone: 'even', title: '무승부' };

  duel.showResult({
    ...result,
    extra: renderArtHtml(),
    scores: [
      { side: 'me', label: '나', value: myValue, sub: sizeLabel, win: cmp >= 0 },
      {
        side: 'opp',
        label: '상대',
        value: opp.solved ? formatTime(opp.ms) : `${opp.pct}%`,
        sub: sizeLabel,
        win: cmp <= 0,
      },
    ],
  });
}
