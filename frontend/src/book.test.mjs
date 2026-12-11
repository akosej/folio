import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spreadPages, spreadForPage, lastSpread } from './book.ts';
import { dragProgress, foldGeometry, shouldTurn } from './curl-geometry.ts';
import { AutoAdvance, intervalSeconds } from './auto-advance.ts';

test('automatic interval accepts whole seconds within timer limits', () => {
  assert.equal(intervalSeconds('10'), 10);
  assert.equal(intervalSeconds(' 1 '), 1);
  assert.equal(intervalSeconds('86400'), 86400);
  for (const value of ['', '0', '-1', '1.5', '1e2', 'NaN', 'Infinity', '86401', '999999999999999']) {
    assert.equal(intervalSeconds(value), null, value);
  }
});

test('automatic advance waits the full interval and never repeats by itself', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let turns = 0;
  const timer = new AutoAdvance(() => { turns++; });
  timer.reset(10);
  t.mock.timers.tick(9999);
  assert.equal(turns, 0);
  t.mock.timers.tick(1);
  assert.equal(turns, 1);
  t.mock.timers.tick(60000);
  assert.equal(turns, 1, 'next turn must be scheduled only after rendering settles');
  timer.reset(null);
});

test('changing interval replaces timeout, and pause cancels it', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let turns = 0;
  const timer = new AutoAdvance(() => { turns++; });
  timer.reset(10);
  t.mock.timers.tick(5000);
  timer.reset(2);
  t.mock.timers.tick(1999);
  assert.equal(turns, 0);
  t.mock.timers.tick(1);
  assert.equal(turns, 1);
  timer.reset(1);
  timer.reset(null);
  t.mock.timers.tick(60000);
  assert.equal(turns, 1, 'pause/end/hidden state must cancel the pending turn');
});

test('drag follows both directions, clamps and returns short gestures', () => {
  assert.equal(dragProgress(600, 300, 300, 1), .5);
  assert.equal(dragProgress(0, 300, 300, -1), .5);
  assert.equal(dragProgress(0, 300, 300, 1), 0);
  assert.equal(dragProgress(600, -1000, 300, 1), 1);
  assert.equal(shouldTurn(.1, 50, false), false);
  assert.equal(shouldTurn(.5, 300, false), true);
  assert.equal(shouldTurn(0, 0, false), true);
  assert.equal(shouldTurn(.8, 400, true), false);
  assert.equal(shouldTurn(0, 0, true), false);
});

test('diagonal fold conserves paper area and reflection is reversible', () => {
  const area = points => Math.abs(points.reduce((sum, a, i) => {
    const b = points[(i + 1) % points.length];
    return sum + a.x * b.y - b.x * a.y;
  }, 0)) / 2;
  for (const corner of [0, 1]) {
    for (const progress of [-1, 0, .01, .15, .35, .5, .75, .99, 1, 2]) {
      for (const lift of [-80, 0, 80]) {
        const fold = foldGeometry(300, 400, progress, corner, lift);
        assert.ok(Math.abs(area(fold.front) + area(fold.folded) - 120000) < .001);
        assert.ok(Math.abs(area(fold.folded.map(fold.reflect)) - area(fold.folded)) < .001);
        for (const point of [...fold.front, ...fold.folded]) {
          const reflected = fold.reflect(point);
          assert.ok(Number.isFinite(reflected.x) && Number.isFinite(reflected.y));
          const restored = fold.reflect(reflected);
          assert.ok(Math.hypot(point.x - restored.x, point.y - restored.y) < .00001);
        }
      }
    }
  }
});

test('fold starts at the outside and finishes at the spine', () => {
  const start = foldGeometry(300, 400, 0, 1);
  const end = foldGeometry(300, 400, 1, 1);
  assert.ok(start.front.length >= 3);
  assert.ok(Math.abs(end.reflect({x:300,y:400}).x + 300) < .02);
  const middle = foldGeometry(300, 400, .4, 1);
  assert.ok(Math.abs(middle.normal.y) > .05, 'crease must be diagonal rather than a rigid hinge');
});

test('cover and even/odd spreads never lose or duplicate a page', () => {
  for (const total of [1, 2, 3, 4, 5, 100, 101]) {
    const visited = [];
    for (let s = 0; s <= lastSpread(total); s++) {
      visited.push(...spreadPages(s, total).filter(n => n !== null));
    }
    assert.deepEqual(visited, Array.from({ length: total }, (_, i) => i + 1));
  }
});
test('cover and final blank page', () => {
  assert.deepEqual(spreadPages(0, 4), [null, 1]);
  assert.deepEqual(spreadPages(2, 4), [4, null]);
  assert.deepEqual(spreadPages(2, 5), [4, 5]);
});
test('page input only accepts whole pages inside the document', () => {
  for (const invalid of ['', '0', '-1', '1.5', '2e0', '3abc', '11', 'Infinity']) {
    assert.equal(spreadForPage(invalid, 10), null, invalid);
  }
  for (let page = 1; page <= 10; page++) {
    const spread = spreadForPage(String(page), 10);
    assert.ok(spreadPages(spread, 10).includes(page));
  }
  assert.equal(spreadForPage(' 2 ', 10), 1);
});
