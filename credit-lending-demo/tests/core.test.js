import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeScore, tierForScore, termsForTier, proveThreshold, AttestationRegistry,
  borrowRateApr, supplyRateApr, LendingMarket, seedMarket, PERSONAS,
} from '../src/core.js';

test('Ada scores tier A, Bola C, Chidi E, new wallet Unrated', () => {
  assert.equal(computeScore(PERSONAS.ada.histories).tier, 'A');
  assert.equal(computeScore(PERSONAS.bola.histories).tier, 'C');
  assert.equal(computeScore(PERSONAS.chidi.histories).tier, 'E');
  assert.equal(computeScore(PERSONAS.newbie.histories).score, null);
  assert.equal(computeScore(PERSONAS.newbie.histories).tier, 'Unrated');
});

test('score is bounded 300-850', () => {
  for (const p of Object.values(PERSONAS)) {
    const { score } = computeScore(p.histories);
    if (score != null) assert.ok(score >= 300 && score <= 850);
  }
});

test('liquidations and defaults heavily penalize', () => {
  const clean = [{ protocolId: 'x', loansTaken: 10, loansRepaidOnTime: 10, latePayments: 0, liquidations: 0, defaults: 0, borrowedVolumeUsd: 20000, suppliedVolumeUsd: 5000, firstSeenDaysAgo: 600, activeMonths: 18 }];
  const dirty = [{ ...clean[0], loansRepaidOnTime: 6, liquidations: 2, defaults: 1, latePayments: 2 }];
  assert.ok(computeScore(clean).score - computeScore(dirty).score > 200);
});

test('tier boundaries', () => {
  assert.equal(tierForScore(750), 'A'); assert.equal(tierForScore(749), 'B');
  assert.equal(tierForScore(680), 'B'); assert.equal(tierForScore(600), 'C');
  assert.equal(tierForScore(500), 'D'); assert.equal(tierForScore(499), 'E');
});

test('better tier = higher LTV bonus, bigger discount, bigger credit line', () => {
  assert.ok(termsForTier('A').ltvBonus > termsForTier('C').ltvBonus);
  assert.ok(termsForTier('A').rateDiscount > termsForTier('B').rateDiscount);
  assert.ok(termsForTier('A').creditLineUsd > termsForTier('C').creditLineUsd);
  assert.equal(termsForTier('E').creditLineUsd, 0);
  assert.equal(termsForTier('Unrated').creditLineUsd, 0);
});

test('selective disclosure reveals verdict only, not score', () => {
  const att = proveThreshold({ score: 848, threshold: 700, secret: 's1', epoch: '2026-12', verifier: 'lending-pool' });
  assert.equal(att.eligible, true);
  assert.equal(att.tier, 'A');
  assert.ok(!JSON.stringify(att).includes('848'));
  const no = proveThreshold({ score: 365, threshold: 700, secret: 's2', epoch: '2026-12', verifier: 'lending-pool' });
  assert.equal(no.eligible, false);
});

test('nullifier replay is rejected; different verifier/epoch differs', () => {
  const reg = new AttestationRegistry();
  const a = proveThreshold({ score: 800, threshold: 700, secret: 's', epoch: 'e1', verifier: 'v1' });
  reg.submit(a);
  assert.throws(() => reg.submit(a), /replay/);
  const b = proveThreshold({ score: 800, threshold: 700, secret: 's', epoch: 'e1', verifier: 'v2' });
  assert.notEqual(a.nullifier, b.nullifier);
  reg.submit(b);
});

test('interest curve: kink model rises with utilization', () => {
  assert.ok(borrowRateApr(0) < borrowRateApr(0.5));
  assert.ok(borrowRateApr(0.5) < borrowRateApr(0.8));
  assert.ok(borrowRateApr(0.95) > borrowRateApr(0.8) + 0.2);
  assert.ok(supplyRateApr(0.5) < borrowRateApr(0.5));
});

test('supply / borrow / repay / withdraw happy path', () => {
  const m = seedMarket();
  m.position('ada', 'A');
  m.supply('ada', 'NIGHT', 2000); // $1700 collateral
  m.borrow('ada', 'tUSD', 1000);
  assert.equal(m.debtUsd('ada'), 1000);
  m.repay('ada', 'tUSD', 400);
  assert.equal(m.debtUsd('ada'), 600);
  m.withdraw('ada', 'NIGHT', 500);
  assert.equal(m.position('ada').supplied.NIGHT, 1500);
});

test('tier A borrows more than tier E on identical collateral (credit line + LTV)', () => {
  const m = seedMarket();
  m.position('a-user', 'A'); m.supply('a-user', 'NIGHT', 1000);
  m.position('e-user', 'E'); m.supply('e-user', 'NIGHT', 1000);
  assert.ok(m.borrowCapacityUsd('a-user') > m.borrowCapacityUsd('e-user') + 500);
});

test('undercollateralized credit line: tier A can borrow with zero collateral, capped', () => {
  const m = seedMarket();
  m.position('ada', 'A');
  m.borrow('ada', 'tUSD', 500); // exactly the A credit line
  assert.throws(() => m.borrow('ada', 'tUSD', 1), /capacity/);
  m.position('newbie', 'Unrated');
  assert.throws(() => m.borrow('newbie', 'tUSD', 10), /capacity/);
});

test('borrow beyond capacity and beyond pool liquidity rejected', () => {
  const m = seedMarket();
  m.position('bola', 'C'); m.supply('bola', 'NIGHT', 100);
  assert.throws(() => m.borrow('bola', 'tUSD', 10000), /liquidity|capacity/);
  assert.throws(() => m.borrow('bola', 'DUST', 10), /not borrowable/);
});

test('withdraw that would endanger position is reverted', () => {
  const m = seedMarket();
  m.position('bola', 'C'); m.supply('bola', 'NIGHT', 1000); m.borrow('bola', 'tUSD', 550);
  assert.throws(() => m.withdraw('bola', 'NIGHT', 900), /liquidatable/);
  assert.equal(m.position('bola').supplied.NIGHT, 1000);
});

test('healthy position cannot be liquidated; shocked position can (partial, +5% bonus)', () => {
  const m = seedMarket();
  assert.ok(m.healthFactor('risky-rider') > 1);
  assert.throws(() => m.liquidate('liq', 'risky-rider', 'tUSD', 100), /healthy/);
  m.shockPrice('NIGHT', -0.30);
  assert.ok(m.healthFactor('risky-rider') < 1);
  const before = m.position('risky-rider').supplied.NIGHT;
  const r = m.liquidate('liq', 'risky-rider', 'tUSD', 10000); // capped at 50% of debt
  assert.equal(r.repaid, 525);
  assert.ok(r.seized > 0 && m.position('risky-rider').supplied.NIGHT < before);
  assert.ok(m.position('liq').supplied.NIGHT > 0);
});

test('interest accrual grows debt and reserves', () => {
  const m = seedMarket();
  const debtBefore = m.pools.tUSD.totalBorrow;
  m.accrue(365);
  assert.ok(m.pools.tUSD.totalBorrow > debtBefore);
  assert.ok(m.pools.tUSD.reserves > 0);
});

test('rate discount applies by tier', () => {
  const m = seedMarket();
  assert.ok(m.rates('tUSD', 'A').borrowApr < m.rates('tUSD', 'Unrated').borrowApr);
  assert.ok(m.rates('tUSD', 'E').borrowApr > m.rates('tUSD', 'Unrated').borrowApr);
});

test('seed market is solvent and alive', () => {
  const m = seedMarket();
  assert.ok(m.pools.tUSD.totalSupply > m.pools.tUSD.totalBorrow);
  assert.ok(m.utilization('tUSD') > 0.1);
});

import { CROSSCHAIN_PERSONAS, CROSSCHAIN_ADAPTERS, linkedHistories, computeScoreV2,
  createLinkChallenge, signLinkDemo, verifyLinkDemo, makeSnapshotAttestation,
  verifySnapshotAttestation, aggregateCrossChain } from '../src/core.js';

test('cross-chain v2: Ada A, Bola C (Solana unlinked), Chidi E, new Unrated', () => {
  const s = id => computeScoreV2(linkedHistories(CROSSCHAIN_PERSONAS[id]));
  assert.equal(s('ada').tier, 'A');
  assert.equal(s('bola').tier, 'C');
  assert.equal(s('chidi').tier, 'E');
  assert.equal(s('newbie').score, null);
  assert.ok(s('ada').aggregate.chainCount >= 4);
});

test('linking another wallet raises score (more verified history)', () => {
  const before = computeScoreV2(linkedHistories(CROSSCHAIN_PERSONAS.bola)).score;
  const b = structuredClone(CROSSCHAIN_PERSONAS.bola);
  b.wallets.find(w => w.chain === 'Solana').linked = true;
  const after = computeScoreV2(linkedHistories(b));
  assert.ok(after.score > before + 30);
  assert.equal(after.tier, 'B');
});

test('unlinked wallet history is excluded; duplicates counted once (anti-sybil)', () => {
  const hs = linkedHistories(CROSSCHAIN_PERSONAS.bola);
  assert.ok(!hs.some(h => h.chain === 'Solana'));
  const dup = structuredClone(CROSSCHAIN_PERSONAS.ada);
  dup.histories.push({ ...dup.histories[0] });
  assert.equal(linkedHistories(dup).length, linkedHistories(CROSSCHAIN_PERSONAS.ada).length);
});

test('identity link challenge sign/verify; wrong secret fails', () => {
  const ch = createLinkChallenge('mn_demo_ada', 'n1');
  const link = signLinkDemo(ch, 'Ethereum', '0xAda…EVM1', 'ada-secret');
  assert.ok(verifyLinkDemo(link, 'ada-secret'));
  assert.ok(!verifyLinkDemo(link, 'attacker'));
});

test('snapshot attestation verifies and detects tampering', () => {
  const hs = linkedHistories(CROSSCHAIN_PERSONAS.ada);
  const att = makeSnapshotAttestation(hs);
  assert.ok(verifySnapshotAttestation(att, hs));
  const tampered = hs.map((h, i) => i === 0 ? { ...h, liquidations: 5 } : h);
  assert.ok(!verifySnapshotAttestation(att, tampered));
  assert.ok(att.chains.length >= 4);
});

test('wash-borrowing one chain is capped vs diversified history', () => {
  const base = { loansTaken: 20, loansRepaidOnTime: 20, latePayments: 0, liquidations: 0, defaults: 0,
    firstSeenDaysAgo: 400, activeMonths: 12, snapshotAgeDays: 1, walletAgeDays: 400, balanceStability: 0.8 };
  const wash = [{ ...base, protocolId: 'aave-v3', chain: 'Ethereum', address: '0xW', borrowedVolumeUsd: 5000000, suppliedVolumeUsd: 5000000 }];
  const diverse = ['Ethereum','Solana','Stellar','Cardano'].map((chain, i) =>
    ({ ...base, protocolId: 'p'+i, chain, address: 'a'+i, borrowedVolumeUsd: 60000, suppliedVolumeUsd: 40000 }));
  const washVol = computeScoreV2(wash).factors.find(f => f.name.startsWith('Volume')).points;
  const divVol = computeScoreV2(diverse).factors.find(f => f.name.startsWith('Volume')).points;
  assert.ok(divVol > washVol, `diverse ${divVol} should beat wash ${washVol}`);
});

test('recent liquidation hurts more than old liquidation; stale snapshot decays', () => {
  const mk = (liqDays, snapAge) => [{ protocolId:'aave-v3', chain:'Ethereum', address:'0xX',
    loansTaken:10, loansRepaidOnTime:9, latePayments:0, liquidations:1, defaults:0,
    borrowedVolumeUsd:50000, suppliedVolumeUsd:20000, firstSeenDaysAgo:700, activeMonths:20,
    lastLiquidationDaysAgo:liqDays, snapshotAgeDays:snapAge, walletAgeDays:700, balanceStability:0.8 }];
  assert.ok(computeScoreV2(mk(10,1)).score < computeScoreV2(mk(700,1)).score);
  assert.ok(computeScoreV2(mk(700,300)).score < computeScoreV2(mk(700,1)).score);
});

test('richer factors present and adapters carry real data-source roadmap', () => {
  const { factors, aggregate } = computeScoreV2(linkedHistories(CROSSCHAIN_PERSONAS.ada));
  for (const name of ['Repayment streak','Stablecoin supply','Staking + governance','Health-factor discipline','Balance stability'])
    assert.ok(factors.some(f => f.name === name), name);
  assert.ok(aggregate.currentDebtUsd > 0 && aggregate.avgHealthFactor > 1);
  assert.ok(CROSSCHAIN_ADAPTERS.length >= 10);
  assert.ok(CROSSCHAIN_ADAPTERS.every(a => a.mock && a.dataSource && a.keyRequirement));
});

import { validateAddress, shortenAddress, morphoPositionsToHistory } from '../src/core.js';
test('wallet address validation per chain', () => {
  assert.ok(validateAddress('EVM', '0x' + 'a'.repeat(40)).ok);
  assert.ok(!validateAddress('EVM', '0x123').ok);
  assert.ok(validateAddress('Solana', '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU').ok);
  assert.ok(!validateAddress('Stellar', 'GABC').ok);
  assert.equal(shortenAddress('0x1234567890abcdef'), '0x1234…cdef');
});
test('morpho real positions convert without inventing repayments', () => {
  const h = morphoPositionsToHistory({ data: [{ borrowAssetsUsd: 1000, collateralUsd: 2000 }] }, '0xabc');
  assert.equal(h.real, true); assert.equal(h.positionCount, 1);
  assert.equal(h.currentDebtUsd, 1000); assert.equal(h.loansRepaidOnTime, 0);
  assert.equal(morphoPositionsToHistory({ data: [] }, '0xabc').positionCount, 0);
});
