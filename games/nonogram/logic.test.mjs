import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CROSS,
  EMPTY,
  FILL,
  SIZES,
  evaluateLine,
  extractClues,
  extractLineClues,
  generate,
  isSolved,
  progressOf,
  solveBoard,
  solveLine,
} from './logic.js';

test('extractLineClues handles empty, single, and multiple runs', () => {
  assert.deepEqual(extractLineClues([0, 0, 0, 0, 0]), [0]);
  assert.deepEqual(extractLineClues([1, 1, 1, 1, 1]), [5]);
  assert.deepEqual(extractLineClues([1, 0, 1, 1, 0]), [1, 2]);
  assert.deepEqual(extractLineClues([0, 1, -1, 1, 1]), [1, 2]);
});

test('solveLine deduces forced fills, forced empties, and contradictions', () => {
  assert.deepEqual(Array.from(solveLine([0, 0, 0, 0, 0], [3])), [0, 0, 1, 0, 0]);
  assert.deepEqual(Array.from(solveLine([0, 0, 0, 0, 0], [2, 2])), [1, 1, -1, 1, 1]);
  assert.deepEqual(Array.from(solveLine([0, 0, 0, 0, 0], [0])), [-1, -1, -1, -1, -1]);
  assert.deepEqual(Array.from(solveLine([1, 0, 0, 0, 0], [2])), [1, 1, -1, -1, -1]);
  assert.equal(solveLine([1, 1, 1, 0, 0], [2]), null);
  assert.equal(solveLine([-1, -1, -1, 0, 0], [3]), null);
});

test('solveBoard solves uniquely solvable board and rejects ambiguous checkerboard', () => {
  // 2x2 ambiguous checkerboard: rows [1],[1], cols [1],[1]
  assert.equal(solveBoard([[1], [1]], [[1], [1]]), null);

  // 3x3 cross
  const cross = [0, 1, 0, 1, 1, 1, 0, 1, 0];
  const { rows, cols } = extractClues(cross, 3);
  assert.deepEqual(solveBoard(rows, cols), cross);
});

test('same seed and size produces identical puzzle; different seeds differ', () => {
  for (const key of Object.keys(SIZES)) {
    assert.deepEqual(generate(12345, key), generate(12345, key));
    assert.notDeepEqual(generate(1, key).solution, generate(2, key).solution);
  }
});

test('generated 5x5, 10x10, 15x15 puzzles are line-solvable, unique, and fast', () => {
  const stats = {};
  for (const [key, n] of Object.entries(SIZES)) {
    const t0 = performance.now();
    const ratios = [];
    for (let seed = 1; seed <= 30; seed++) {
      const p = generate(seed * 7919 + 17, key);
      assert.equal(p.n, n);
      assert.equal(p.solution.length, n * n);
      assert.equal(p.rowClues.length, n);
      assert.equal(p.colClues.length, n);

      const { rows, cols } = extractClues(p.solution, n);
      assert.deepEqual(p.rowClues, rows);
      assert.deepEqual(p.colClues, cols);

      // 순수 라인 추론만으로 유일하게 풀려야 함
      const solved = solveBoard(p.rowClues, p.colClues);
      assert.deepEqual(solved, p.solution, `size ${key} seed ${seed} must be line-solvable`);

      assert.equal(isSolved(p.solution, p.rowClues, p.colClues), true);
      const broken = p.solution.slice();
      broken[0] = broken[0] ? 0 : 1;
      assert.equal(isSolved(broken, p.rowClues, p.colClues), false);

      ratios.push(p.totalFilled / (n * n));
    }
    const msPerPuzzle = (performance.now() - t0) / 30;
    stats[key] = {
      minRatio: Math.min(...ratios).toFixed(2),
      maxRatio: Math.max(...ratios).toFixed(2),
      msPerPuzzle: msPerPuzzle.toFixed(2),
    };
    assert.ok(msPerPuzzle < 80, `size ${key} generation too slow: ${msPerPuzzle.toFixed(1)}ms`);
  }
  console.log(stats);
});

test('evaluateLine detects done, partial matched clues, and errors', () => {
  assert.deepEqual(evaluateLine([FILL, FILL, CROSS, FILL, CROSS], [2, 1]), {
    done: true, error: false, matched: [true, true],
  });
  // 앞쪽 [2]가 X로 닫혀 확정됨
  assert.deepEqual(evaluateLine([FILL, FILL, CROSS, EMPTY, EMPTY], [2, 1]), {
    done: false, error: false, matched: [true, false],
  });
  // 뒤쪽 [1]이 X로 닫혀 확정됨
  assert.deepEqual(evaluateLine([EMPTY, EMPTY, EMPTY, CROSS, FILL], [2, 1]), {
    done: false, error: false, matched: [false, true],
  });
  // EMPTY에 닿아 아직 확정 안 됨
  assert.deepEqual(evaluateLine([FILL, FILL, EMPTY, EMPTY, EMPTY], [2, 1]), {
    done: false, error: false, matched: [false, false],
  });
  // 힌트 합 초과 → error
  assert.equal(evaluateLine([FILL, FILL, FILL, FILL, EMPTY], [2, 1]).error, true);
  // 빈칸 없이 완료 못함 → error
  assert.equal(evaluateLine([FILL, CROSS, CROSS, CROSS, CROSS], [2]).error, true);
});

test('progressOf tracks accurate progress and penalizes wrong fills', () => {
  const sol = [1, 1, 0, 0];
  assert.equal(progressOf([0, 0, 0, 0], sol, 2), 0);
  assert.equal(progressOf([FILL, 0, 0, 0], sol, 2), 0.5);
  assert.equal(progressOf([FILL, FILL, 0, 0], sol, 2), 1);
  assert.equal(progressOf([FILL, FILL, FILL, 0], sol, 2), 0.5);
  assert.equal(progressOf([0, 0, FILL, FILL], sol, 2), 0);
});
