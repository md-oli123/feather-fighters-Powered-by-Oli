import test from 'node:test';
import assert from 'node:assert/strict';
import { thisWeekend, normalizeMobile, splitFee, ledger } from '../logic.js';

test('weekend selection', () => {
  const weekend = ['2027-01-01', '2027-01-02']; // Friday, Saturday
  assert.deepEqual(thisWeekend('2026-12-29'), weekend); // Tuesday
  assert.deepEqual(thisWeekend('2027-01-01'), weekend);
  assert.deepEqual(thisWeekend('2027-01-02'), weekend);
  assert.deepEqual(thisWeekend('2027-01-03'), ['2027-01-08', '2027-01-09']);
});

test('mobile numbers', () => {
  for (const input of ['0501234567', '501234567', '+966 50 123 4567', '00966501234567']) {
    assert.equal(normalizeMobile(input), '966501234567');
  }
  assert.equal(normalizeMobile('123'), null);
  assert.equal(normalizeMobile('05abc'), null);
});

test('shares always add up to the court fee', () => {
  const shares = [...splitFee(2, ['a', 'b', 'c']).values()];
  assert.deepEqual(shares, [3334, 3333, 3333]);
  assert.equal(splitFee(2, []).size, 0);
});

test('only past days a player voted yes for are charged', () => {
  const data = {
    players: [{ id: 'a' }, { id: 'b' }],
    sessions: [{ date: '2027-01-01', hours: 2 }, { date: '2027-01-02', hours: 3 }],
    votes: [
      { playerId: 'a', date: '2027-01-01', playing: true },
      { playerId: 'b', date: '2027-01-01', playing: true },
      { playerId: 'a', date: '2027-01-02', playing: true },
      { playerId: 'b', date: '2027-01-02', playing: false },
    ],
    payments: [{ playerId: 'a', amount: 100 }],
  };
  const onSaturday = ledger(data, '2027-01-02');
  assert.equal(onSaturday.get('a').due, 5000); // Saturday not passed yet

  const after = ledger(data, '2027-01-03');
  assert.equal(after.get('a').due, 20000);
  assert.equal(after.get('a').balance, -10000);
  assert.equal(after.get('b').due, 5000);
});
