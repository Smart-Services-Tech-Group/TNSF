import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDeadline, normalizeSessionDateTime } from '../src/dateInput.js';

test('date-only deadlines use the end of that day in India time', () => {
  assert.equal(normalizeDeadline('2027-07-10'), '2027-07-10T18:29:59.999Z');
  assert.equal(normalizeDeadline('2027-07-10T15:30:00+05:30'), '2027-07-10T10:00:00.000Z');
  assert.equal(normalizeDeadline('2027-07-10T10:00:00Z'), '2027-07-10T10:00:00.000Z');
  assert.equal(normalizeDeadline('2027-07-10T15:30'), '2027-07-10T10:00:00.000Z');
});

test('local live session times are India time converted to UTC', () => {
  assert.equal(normalizeSessionDateTime('2027-07-10T15:30'), '2027-07-10T10:00:00.000Z');
  assert.equal(normalizeSessionDateTime('2027-07-10T15:30:45'), '2027-07-10T10:00:45.000Z');
  assert.equal(normalizeSessionDateTime('2027-07-10T10:00:00Z'), '2027-07-10T10:00:00.000Z');
  assert.equal(normalizeSessionDateTime('2027-07-10'), null);
});

test('invalid dates and times are rejected instead of rolling over', () => {
  for (const value of ['2027-02-30', '2027-13-01', '2027-07-10T24:00', '2027-07-10T15:60', 'not-a-date', '', null, 20270710]) {
    assert.equal(normalizeDeadline(value), null, `deadline ${value}`);
  }
  for (const value of ['2027-02-30T15:30', '2027-07-10T25:00', '2027-07-10T15:60:00', '2027-07-10', '2027-07-10T15:30+25:00', '']) {
    assert.equal(normalizeSessionDateTime(value), null, `session ${value}`);
  }
});
