import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareCheck, contentKey } from '../src/submissionCheck.js';

test('a blocked term rejects the original submission', () => {
  assert.match(prepareCheck({ title: 'Soil', body: 'Sample shit text' }, ['body']).error, /body/);
});
test('archive matches ignore punctuation and case and preserve Tamil words', () => {
  const check = prepareCheck({ body: 'அறிவியல் பாடம் இன்று மிகவும் அருமை' }, ['body']);
  assert.equal(check.matches('மாணவர்கள்: அறிவியல் பாடம் இன்று மிகவும் அருமை!'), true);
  assert.equal(check.matches('இன்று மழை வந்தது'), false);
  assert.equal(contentKey('Test, Example'), contentKey('test example'));
});
test('checks short complete fields and keeps field boundaries intact', () => {
  const check = prepareCheck({ title: 'Amber sample', body: 'classroom soil observation' }, ['title','body']);
  assert.equal(check.matches('Classroom soil observation!'), true);
  assert.equal(check.matches('An amber sample classroom soil observation worksheet'), false);
});
test('unit symbols L and W are accepted in manuscript text', () => {
  const check = prepareCheck({ title: 'Lab report', body: 'The vessel holds 2 L of water and the lamp draws 60 W of power.' }, ['body']);
  assert.equal(check.error, undefined);
});
