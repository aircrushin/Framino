import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cueFrameSpan, cueLayout, cueNodes, cuePlain, timedText } from './captions.mjs';

test('words with no times timed across their cue by their length: a Chinese character each, a word each, spaces kept', () => {
  const zh = timedText('你好，世界', 1, 3);
  assert.equal(cuePlain(zh), '你好，世界');
  const times = (text) => cueNodes(text).filter((n) => n.type === 'text' && n.t != null).map((n) => n.t);
  assert.deepEqual(times(zh), [1, 1.475, 1.95, 2.425], 'a punctuation mark goes with the character before it');
  const en = timedText('Hello there & you', 0, 2);
  assert.equal(cuePlain(en), 'Hello there & you');
  const t = times(en);
  assert.equal(t.length, 4);
  assert.equal(t[0], 0);
  assert.ok(t.every((x, i) => i === 0 || x > t[i - 1]), 'in order');
  assert.ok(t[3] < 1.9, 'the last before the cue ends');
  assert.equal(timedText('', 0, 1), '');
});

test('a cue leaves its region for a line, a size or a direction of its own, not for the default ones (#892)', () => {
  const mode = (settings) => cueLayout(settings, new Set(['low'])).mode;
  for (const settings of ['', 'size:100%', 'line:auto', 'line:auto size:100% position:30% align:start']) {
    assert.equal(mode(`region:low ${settings}`), 'region', settings);
  }
  assert.equal(mode('region:low size:80%'), 'auto');
  assert.equal(mode('region:low line:10%'), 'placed');
  assert.notEqual(mode('region:low vertical:rl'), 'region');
  assert.equal(mode('region:other size:100%'), 'auto', 'a region the file does not have');
  const layout = cueLayout('region:low size:100% position:30%,line-left align:start', new Set(['low']));
  assert.deepEqual({ mode: layout.mode, left: layout.left, width: layout.width }, { mode: 'region', left: 30, width: 70 });
  assert.deepEqual(cueFrameSpan(layout, { left: 25, width: 50 }), { left: 40, width: 35 });
});
