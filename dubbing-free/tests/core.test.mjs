import test from 'node:test';
import assert from 'node:assert/strict';
import { cuesToSrt, findCueIndex, parseAsrResult, srtTimestamp, toIraqiArabic } from '../core.mjs';

test('converts common Arabic phrases to basic Iraqi wording', () => {
  assert.equal(toIraqiArabic('ماذا تفعل الآن؟'), 'شنو دا تسوي هسه؟');
  assert.equal(toIraqiArabic('أنا لا أعرف ماذا حدث'), 'أني لا أعرف شنو حدث');
  assert.equal(toIraqiArabic('هذا المكان جميل'), 'هذا المكان جميل');
});

test('formats subtitle timestamps including milliseconds', () => {
  assert.equal(srtTimestamp(3661.234), '01:01:01,234');
  assert.equal(srtTimestamp(-2), '00:00:00,000');
});

test('exports edited cue text as SRT', () => {
  const output = cuesToSrt([{ start: 1, end: 2.5, turkish: 'Merhaba', arabic: 'هلا' }]);
  assert.equal(output, '1\n00:00:01,000 --> 00:00:02,500\nهلا');
});

test('normalizes timestamped ASR chunks with a segment offset', () => {
  const cues = parseAsrResult({ chunks: [
    { text: ' İlk satır ', timestamp: [0, 1.4] },
    { text: 'İkinci satır', timestamp: [1.6, 3.2] },
  ] }, 45);
  assert.deepEqual(cues.map(cue => [cue.start, cue.end, cue.turkish]), [
    [45, 46.4, 'İlk satır'], [46.6, 48.2, 'İkinci satır'],
  ]);
});

test('finds the active subtitle at a video time', () => {
  const cues = [{ start: 1, end: 2 }, { start: 2.2, end: 3.4 }];
  assert.equal(findCueIndex(cues, 1.5), 0);
  assert.equal(findCueIndex(cues, 2.1), -1);
  assert.equal(findCueIndex(cues, 3.1), 1);
});
