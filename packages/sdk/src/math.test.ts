import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverMissing, creditLine, splitPot, upfrontBps } from './math.ts';

const C = 50_000_000n;
const cfg = { feeBps: 100, creditRatioBps: 5_000, defaultPenaltyBps: 20_000, creditCap: 500_000_000n };

test('first-timer: everything still owed is held back', () => {
  const p = splitPot({ pot: 8n * C, size: 8, round: 0, contribution: C, availableCredit: 0n, vouchFree: 0n, feeBps: 100 });
  assert.equal(p.holdback, 7n * C);
  assert.equal(p.fee, 4_000_000n);
  assert.equal(p.upfront, 8n * C - 4_000_000n - 7n * C);
});

test('one finished circle moves pot up front (same numbers as the program tests)', () => {
  const line = creditLine(8n * C, 0n, cfg);
  assert.equal(line, 4n * C);
  const p = splitPot({ pot: 8n * C, size: 8, round: 0, contribution: C, availableCredit: line, vouchFree: 0n, feeBps: 100 });
  assert.equal(p.holdback, 3n * C);
});

test('vouches stack after credit', () => {
  const p = splitPot({ pot: 8n * C, size: 8, round: 0, contribution: C, availableCredit: 2n * C, vouchFree: 3n * C, feeBps: 0 });
  assert.deepEqual([p.fromCredit, p.fromVouch, p.holdback, p.upfront], [2n * C, 3n * C, 2n * C, 6n * C]);
});

test('defaults cost twice, cap before penalty', () => {
  assert.equal(creditLine(10n * C, C, { ...cfg, creditCap: 10n ** 18n }), 3n * C);
  assert.equal(creditLine(100n * C, C, { ...cfg, creditCap: 10n * C }), 8n * C);
});

test('cover order', () => {
  assert.deepEqual(coverMissing(C, C / 2n, C / 4n, C / 8n), { fromHoldback: C / 2n, fromVouch: C / 4n, fromReserve: C / 8n, shortfall: C / 8n });
  assert.equal(upfrontBps(50n, 100n), 5_000);
});

test('demo journey: $19 -> $69 -> $99 on a 5 x $20 circle', () => {
  const c = 20_000_000n;
  const shares = [0n, 5n * c, 10n * c].map((paid) => {
    const line = creditLine(paid, 0n, cfg);
    return splitPot({ pot: 5n * c, size: 5, round: 0, contribution: c, availableCredit: line, vouchFree: 0n, feeBps: 100 }).upfront;
  });
  assert.deepEqual(shares, [19_000_000n, 69_000_000n, 99_000_000n]);
});
