// 스피드 노노그램 생성/풀이/판정 (DOM 없음, node 테스트 가능)
import { mulberry32 } from '../shared/rng.js';

export const EMPTY = 0;
export const FILL = 1;
export const CROSS = -1;

export const SIZES = { '5': 5, '10': 10, '15': 15 };

// 한 줄(1이면 채움, 그 외는 빈칸)에서 힌트 배열 추출. 채움이 없으면 [0].
export function extractLineClues(line) {
  const out = [];
  let run = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === FILL) {
      run++;
    } else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out.length ? out : [0];
}

export function extractClues(grid, n) {
  const rows = [];
  const cols = [];
  const buf = new Int8Array(n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) buf[c] = grid[r * n + c];
    rows.push(extractLineClues(buf));
  }
  for (let c = 0; c < n; c++) {
    for (let r = 0; r < n; r++) buf[r] = grid[r * n + c];
    cols.push(extractLineClues(buf));
  }
  return { rows, cols };
}

// O(N * k) prefix/suffix DP로 한 줄에서 논리적으로 확정되는 칸을 구한다.
// line[i]: 0(미정) | 1(채움) | -1(빈칸/X). 모순이면 null 반환.
export function solveLine(line, clues) {
  const n = line.length;
  const blocks = clues.length === 1 && clues[0] === 0 ? [] : clues;
  const k = blocks.length;

  if (k === 0) {
    for (let i = 0; i < n; i++) if (line[i] === FILL) return null;
    return new Int8Array(n).fill(CROSS);
  }

  const fillPref = new Int16Array(n + 1);
  const crossPref = new Int16Array(n + 1);
  for (let i = 0; i < n; i++) {
    fillPref[i + 1] = fillPref[i] + (line[i] === FILL ? 1 : 0);
    crossPref[i + 1] = crossPref[i] + (line[i] === CROSS ? 1 : 0);
  }

  // pref[j * (n + 1) + i]: 앞의 j개 블록을 0..i-1에 유효하게 배치 가능
  const stride = n + 1;
  const pref = new Uint8Array((k + 1) * stride);
  for (let i = 0; i <= n; i++) {
    if (fillPref[i] === 0) pref[i] = 1;
  }
  for (let j = 1; j <= k; j++) {
    const L = blocks[j - 1];
    const row = j * stride;
    const prevRow = (j - 1) * stride;
    for (let i = 1; i <= n; i++) {
      let ok = 0;
      if (line[i - 1] !== FILL && pref[row + i - 1]) ok = 1;
      if (!ok && i >= L) {
        const p = i - L;
        if (crossPref[i] - crossPref[p] === 0) {
          if (j === 1) {
            if (fillPref[p] === 0) ok = 1;
          } else if (p >= 1 && line[p - 1] !== FILL && pref[prevRow + p - 1]) {
            ok = 1;
          }
        }
      }
      pref[row + i] = ok;
    }
  }

  if (!pref[k * stride + n]) return null;

  // suff[j * (n + 1) + i]: 뒤의 블록들(j..k-1)을 i..n-1에 유효하게 배치 가능
  const suff = new Uint8Array((k + 1) * stride);
  for (let i = 0; i <= n; i++) {
    if (fillPref[n] - fillPref[i] === 0) suff[k * stride + i] = 1;
  }
  for (let j = k - 1; j >= 0; j--) {
    const L = blocks[j];
    const row = j * stride;
    const nextRow = (j + 1) * stride;
    for (let i = n - 1; i >= 0; i--) {
      let ok = 0;
      if (line[i] !== FILL && suff[row + i + 1]) ok = 1;
      if (!ok && i + L <= n) {
        const end = i + L;
        if (crossPref[end] - crossPref[i] === 0) {
          if (j === k - 1) {
            if (fillPref[n] - fillPref[end] === 0) ok = 1;
          } else if (end < n && line[end] !== FILL && suff[nextRow + end + 1]) {
            ok = 1;
          }
        }
      }
      suff[row + i] = ok;
    }
  }

  // 각 칸이 채워질 수 있는지(차분 배열) / 비워질 수 있는지 판정
  const diff = new Int32Array(n + 1);
  for (let j = 0; j < k; j++) {
    const L = blocks[j];
    const row = j * stride;
    const nextRow = (j + 1) * stride;
    for (let p = 0; p + L <= n; p++) {
      const end = p + L;
      if (crossPref[end] - crossPref[p] !== 0) continue;
      const leftOk = j === 0
        ? fillPref[p] === 0
        : (p >= 1 && line[p - 1] !== FILL && pref[row + p - 1] === 1);
      if (!leftOk) continue;
      const rightOk = j === k - 1
        ? fillPref[n] - fillPref[end] === 0
        : (end < n && line[end] !== FILL && suff[nextRow + end + 1] === 1);
      if (!rightOk) continue;
      diff[p]++;
      diff[end]--;
    }
  }

  const out = new Int8Array(n);
  let cover = 0;
  for (let i = 0; i < n; i++) {
    cover += diff[i];
    const canFill = cover > 0;
    let canEmpty = false;
    if (line[i] !== FILL) {
      for (let j = 0; j <= k; j++) {
        if (pref[j * stride + i] && suff[j * stride + i + 1]) {
          canEmpty = true;
          break;
        }
      }
    }
    if (!canFill && !canEmpty) return null;
    if (canFill && !canEmpty) out[i] = FILL;
    else if (!canFill && canEmpty) out[i] = CROSS;
    else out[i] = EMPTY;
  }
  return out;
}

// 순수 라인 추론(추측 0번)만으로 보드를 푼다.
// 모든 칸이 확정되면 0/1 배열(유일해) 반환, 못 풀거나 모순이면 null.
export function solveBoard(rowClues, colClues) {
  const n = rowClues.length;
  const grid = new Int8Array(n * n);
  const dirtyRow = new Uint8Array(n).fill(1);
  const dirtyCol = new Uint8Array(n).fill(1);
  const line = new Int8Array(n);
  let changed = true;

  while (changed) {
    changed = false;
    for (let r = 0; r < n; r++) {
      if (!dirtyRow[r]) continue;
      dirtyRow[r] = 0;
      for (let c = 0; c < n; c++) line[c] = grid[r * n + c];
      const next = solveLine(line, rowClues[r]);
      if (!next) return null;
      for (let c = 0; c < n; c++) {
        if (next[c] !== grid[r * n + c]) {
          grid[r * n + c] = next[c];
          dirtyCol[c] = 1;
          changed = true;
        }
      }
    }
    for (let c = 0; c < n; c++) {
      if (!dirtyCol[c]) continue;
      dirtyCol[c] = 0;
      for (let r = 0; r < n; r++) line[r] = grid[r * n + c];
      const next = solveLine(line, colClues[c]);
      if (!next) return null;
      for (let r = 0; r < n; r++) {
        if (next[r] !== grid[r * n + c]) {
          grid[r * n + c] = next[r];
          dirtyRow[r] = 1;
          changed = true;
        }
      }
    }
  }

  const sol = new Array(n * n);
  for (let i = 0; i < n * n; i++) {
    if (grid[i] === EMPTY) return null;
    sol[i] = grid[i] === FILL ? 1 : 0;
  }
  return sol;
}

// 덩어리감 있는 후보 보드 생성 (작은 사이즈는 랜덤+획, 큰 사이즈는 도형/획+대칭 조합)
function makeCandidate(rand, n, densityBoost = 0) {
  const g = new Uint8Array(n * n);
  if (n <= 5) {
    const p = Math.min(0.72, 0.56 + densityBoost);
    for (let i = 0; i < n * n; i++) g[i] = rand() < p ? 1 : 0;
    return g;
  }

  // 도형/획 기반 생성 → 실제 피크로스처럼 덩어리감이 생기고 10×10·15×15도 논리적으로 잘 풀린다
  const symmetric = rand() < 0.45;
  const shapes = n === 10 ? 7 + Math.floor(rand() * 5) : 13 + Math.floor(rand() * 7);
  const stamp = (r, c, val) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    g[r * n + c] = val;
    if (symmetric) g[r * n + (n - 1 - c)] = val;
  };

  for (let s = 0; s < shapes; s++) {
    const kind = rand();
    const val = s >= 3 && rand() < 0.24 ? 0 : 1; // 가끔 구멍을 파서 단조로움 방지
    if (kind < 0.5) {
      // 직사각형 블록
      const h = 1 + Math.floor(rand() * Math.ceil(n * 0.34));
      const w = 1 + Math.floor(rand() * Math.ceil(n * 0.34));
      const r0 = Math.floor(rand() * (n - h + 1));
      const c0 = Math.floor(rand() * (n - w + 1));
      for (let r = r0; r < r0 + h; r++) {
        for (let c = c0; c < c0 + w; c++) stamp(r, c, val);
      }
    } else if (kind < 0.82) {
      // 가로 또는 세로 획
      const horiz = rand() < 0.5;
      const len = 2 + Math.floor(rand() * Math.ceil(n * 0.55));
      if (horiz) {
        const r = Math.floor(rand() * n);
        const c0 = Math.floor(rand() * Math.max(1, n - len + 1));
        for (let c = c0; c < Math.min(n, c0 + len); c++) stamp(r, c, val);
      } else {
        const c = Math.floor(rand() * n);
        const r0 = Math.floor(rand() * Math.max(1, n - len + 1));
        for (let r = r0; r < Math.min(n, r0 + len); r++) stamp(r, c, val);
      }
    } else {
      // 대각선 또는 L자 획
      const r0 = Math.floor(rand() * n);
      const c0 = Math.floor(rand() * n);
      const dr = rand() < 0.5 ? 1 : -1;
      const dc = rand() < 0.5 ? 1 : -1;
      const len = 3 + Math.floor(rand() * Math.ceil(n * 0.4));
      for (let t = 0; t < len; t++) {
        stamp(r0 + dr * t, c0 + dc * t, val);
        if (t + 1 < len) stamp(r0 + dr * t, c0 + dc * (t + 1), val);
      }
    }
  }

  // 약간의 랜덤 보정(밀도 맞추기)
  let filled = 0;
  for (let i = 0; i < n * n; i++) filled += g[i];
  const targetMin = Math.floor(n * n * Math.min(0.72, 0.52 + densityBoost));
  const targetMax = Math.ceil(n * n * Math.min(0.80, 0.69 + densityBoost));
  if (filled < targetMin) {
    const need = targetMin - filled;
    for (let k = 0; k < need; k++) {
      const r = Math.floor(rand() * n);
      const c = Math.floor(rand() * n);
      stamp(r, c, 1);
    }
  } else if (filled > targetMax) {
    const drop = filled - targetMax;
    for (let k = 0; k < drop; k++) {
      const r = Math.floor(rand() * n);
      const c = Math.floor(rand() * n);
      stamp(r, c, 0);
    }
  }
  return g;
}

function qualityOk(grid, n, relaxed = false) {
  let filled = 0;
  let fullRows = 0;
  let fullCols = 0;
  for (let r = 0; r < n; r++) {
    let rc = 0;
    for (let c = 0; c < n; c++) rc += grid[r * n + c];
    if (rc === 0) return false;
    if (rc === n) fullRows++;
    filled += rc;
  }
  for (let c = 0; c < n; c++) {
    let cc = 0;
    for (let r = 0; r < n; r++) cc += grid[r * n + c];
    if (cc === 0) return false;
    if (cc === n) fullCols++;
  }
  const ratio = filled / (n * n);
  const minR = relaxed ? 0.36 : 0.44;
  const maxR = relaxed ? 0.82 : 0.74;
  if (ratio < minR || ratio > maxR) return false;
  const maxFull = relaxed ? Math.ceil(n * 0.4) : Math.max(1, Math.floor(n * 0.2));
  if (fullRows > maxFull || fullCols > maxFull) return false;
  return true;
}

// 시드가 같으면 완전히 같은 퍼즐 (두 플레이어가 같은 판을 받는다)
// → { n, solution: (0|1)[], rowClues: number[][], colClues: number[][], totalFilled: number }
export function generate(seed, sizeKey = '10') {
  const n = SIZES[String(sizeKey)] ?? 10;
  const rand = mulberry32(seed ^ (n * 0x9e3779b9));

  for (let attempt = 0; attempt < 240; attempt++) {
    const relaxed = attempt >= 80;
    const boost = attempt >= 140 ? 0.1 : attempt >= 80 ? 0.05 : 0;
    const cand = makeCandidate(rand, n, boost);
    if (!qualityOk(cand, n, relaxed)) continue;
    const { rows, cols } = extractClues(cand, n);
    const solved = solveBoard(rows, cols);
    if (!solved) continue;
    let totalFilled = 0;
    for (let i = 0; i < solved.length; i++) totalFilled += solved[i];
    return { n, solution: solved, rowClues: rows, colClues: cols, totalFilled };
  }

  // 극히 드문 폴백: 확실히 유일하게 풀리는 계단형 보드 (시드에 따라 회전/반전)
  const fallback = new Array(n * n).fill(0);
  const flipH = rand() < 0.5;
  const flipV = rand() < 0.5;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const rr = flipV ? n - 1 - r : r;
      const cc = flipH ? n - 1 - c : c;
      if (cc <= rr || (rr === 0 && cc === n - 1)) fallback[r * n + c] = 1;
    }
  }
  const { rows, cols } = extractClues(fallback, n);
  const totalFilled = fallback.reduce((a, b) => a + b, 0);
  return { n, solution: fallback, rowClues: rows, colClues: cols, totalFilled };
}

function sameClues(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// 보드의 모든 행과 열이 힌트와 정확히 일치하면 클리어
export function isSolved(board, rowClues, colClues) {
  const n = rowClues.length;
  const buf = new Int8Array(n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) buf[c] = board[r * n + c] === FILL ? FILL : EMPTY;
    if (!sameClues(extractLineClues(buf), rowClues[r])) return false;
  }
  for (let c = 0; c < n; c++) {
    for (let r = 0; r < n; r++) buf[r] = board[r * n + c] === FILL ? FILL : EMPTY;
    if (!sameClues(extractLineClues(buf), colClues[c])) return false;
  }
  return true;
}

// UI 표시용 한 줄 힌트 상태 평가 (정답 누설 없이 현재 줄 상태만 검사)
// → { done: bool, error: bool, matched: bool[] }
export function evaluateLine(line, clues) {
  const n = line.length;
  const runs = extractLineClues(line);
  const done = sameClues(runs, clues);
  const matched = new Array(clues.length).fill(done);
  if (done) return { done: true, error: false, matched };

  const isZero = clues.length === 1 && clues[0] === 0;
  let filled = 0;
  let hasEmpty = false;
  for (let i = 0; i < n; i++) {
    if (line[i] === FILL) filled++;
    else if (line[i] === EMPTY) hasEmpty = true;
  }

  const clueSum = isZero ? 0 : clues.reduce((a, b) => a + b, 0);
  const maxClue = isZero ? 0 : Math.max(...clues);
  const maxRun = runs[0] === 0 ? 0 : Math.max(...runs);
  const error = filled > clueSum || maxRun > maxClue || !hasEmpty;

  if (!isZero && !error) {
    // 앞쪽에서 EMPTY를 만나기 전에 닫힌 런들을 순서대로 매칭
    let leftMatched = 0;
    let i = 0;
    while (i < n && leftMatched < clues.length) {
      while (i < n && line[i] === CROSS) i++;
      if (i >= n || line[i] === EMPTY) break;
      let run = 0;
      while (i < n && line[i] === FILL) { run++; i++; }
      // 런이 EMPTY에 바로 닿아 있으면 아직 늘어날 수 있으므로 미확정
      if (i < n && line[i] === EMPTY) break;
      if (run === clues[leftMatched]) {
        matched[leftMatched] = true;
        leftMatched++;
      } else {
        break;
      }
    }
    // 뒤쪽에서도 동일하게 매칭 (앞쪽과 겹치지 않는 범위)
    let rightIdx = clues.length - 1;
    let j = n - 1;
    while (j >= 0 && rightIdx >= leftMatched) {
      while (j >= 0 && line[j] === CROSS) j--;
      if (j < 0 || line[j] === EMPTY) break;
      let run = 0;
      while (j >= 0 && line[j] === FILL) { run++; j--; }
      if (j >= 0 && line[j] === EMPTY) break;
      if (run === clues[rightIdx]) {
        matched[rightIdx] = true;
        rightIdx--;
      } else {
        break;
      }
    }
  }

  return { done: false, error, matched };
}

// 진행률 (0..1): 정확히 채운 칸 - 잘못 채운 칸을 0..totalFilled로 클램프
export function progressOf(board, solution, totalFilled) {
  if (!totalFilled) return 1;
  let score = 0;
  for (let i = 0; i < board.length; i++) {
    if (board[i] === FILL) score += solution[i] === 1 ? 1 : -1;
  }
  return Math.max(0, Math.min(1, score / totalFilled));
}
