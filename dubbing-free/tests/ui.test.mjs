import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const js = await readFile(new URL('../app.js', import.meta.url), 'utf8');

test('every DOM id queried by the app exists in the page', () => {
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
  const queried = new Set([...js.matchAll(/\$\('([^']+)'\)/g)].map(match => match[1]));
  const missing = [...queried].filter(id => !ids.has(id));
  assert.deepEqual(missing, []);
});

test('page references the local stylesheet and module entrypoint', () => {
  assert.match(html, /href="styles\.css"/);
  assert.match(html, /src="app\.js"/);
});

test('video processing stays in the browser and has no Supabase or API secret', () => {
  assert.doesNotMatch(js, /SUPABASE|OPENAI_API_KEY|service_role/i);
  assert.match(js, /URL\.createObjectURL\(file\)/);
  assert.match(js, /speechSynthesis/);
});
