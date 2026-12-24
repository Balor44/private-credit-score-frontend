// Midnight Private Credit + Lending — reference implementation (demo/testnet only).
// This JS model mirrors the Compact contracts in ../contracts. It is NOT zero-knowledge:
// commitments/nullifiers here are demo hashes. Real privacy comes from the Compact circuit
// + proof server on Midnight. Mock protocol histories and mock prices are labelled as such.

export function hashDemo(str) {
  // cyrb53 double-hash — demo commitment only, not cryptographic ZK.
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

// ---------- Protocol adapter interface ----------
// Real adapter shape: { id, name, kind, fetchHistory(address) -> ProtocolHistory }
// ProtocolHistory: { protocolId, loansTaken, loansRepaidOnTime, latePayments, liquidations,
//   defaults, borrowedVolumeUsd, suppliedVolumeUsd, firstSeenDaysAgo, activeMonths }
// NOTE (Dec 2026): Midnight mainnet is live, but there is no established lending protocol on
// Midnight with readable borrower history to integrate yet (ecosystem: LunarSwap DEX,
// Hydra Stake, Brick Towers RWA, demos). These mock adapters are seeded simulations so real
// protocols can plug into the same interface later. Nothing here is a live integration.

export const MOCK_PROTOCOLS = [
  { id: 'mock-dex', name: 'Mock DEX (LunarSwap-style)', kind: 'dex', mock: true },
  { id: 'mock-stake', name: 'Mock Liquid Staking (Hydra-style)', kind: 'staking', mock: true },
  { id: 'mock-lend', name: 'Mock Lending Market', kind: 'lending', mock: true },
  { id: 'mock-rwa', name: 'Mock RWA Vault (Brick Towers-style)', kind: 'rwa', mock: true },
];

export const PERSONAS = {
  ada: {
    label: 'Ada — seasoned borrower', address: 'mn_demo_ada',
    histories: [
      { protocolId: 'mock-lend', loansTaken: 14, loansRepaidOnTime: 14, latePayments: 0, liquidations: 0, defaults: 0, borrowedVolumeUsd: 48200, suppliedVolumeUsd: 31000, firstSeenDaysAgo: 720, activeMonths: 22 },
      { protocolId: 'mock-dex', loansTaken: 0, loansRepaidOnTime: 0, latePayments: 0, liquidations: 0, defaults: 0, borrowedVolumeUsd: 0, suppliedVolumeUsd: 12400, firstSeenDaysAgo: 690, activeMonths: 20 },
      { protocolId: 'mock-stake', loansTaken: 0, loansRepaidOnTime: 0, latePayments: 0, liquidations: 0, defaults: 0, borrowedVolumeUsd: 0, suppliedVolumeUsd: 8900, firstSeenDaysAgo: 540, activeMonths: 17 },
      { protocolId: 'mock-rwa', loansTaken: 3, loansRepaidOnTime: 3, latePayments: 0, liquidations: 0, defaults: 0, borrowedVolumeUsd: 15000, suppliedVolumeUsd: 15000, firstSeenDaysAgo: 400, activeMonths: 12 },
    ],
  },
  bola: {
    label: 'Bola — building history', address: 'mn_demo_bola',
    histories: [
      { protocolId: 'mock-lend', loansTaken: 5, loansRepaidOnTime: 4, latePayments: 1, liquidations: 0, defaults: 0, borrowedVolumeUsd: 6200, suppliedVolumeUsd: 1800, firstSeenDaysAgo: 260, activeMonths: 8 },
      { protocolId: 'mock-dex', loansTaken: 0, loansRepaidOnTime: 0, latePayments: 0, liquidations: 0, defaults: 0, borrowedVolumeUsd: 0, suppliedVolumeUsd: 950, firstSeenDaysAgo: 300, activeMonths: 9 },
    ],
  },
  chidi: {
    label: 'Chidi — liquidated twice', address: 'mn_demo_chidi',
    histories: [
      { protocolId: 'mock-lend', loansTaken: 8, loansRepaidOnTime: 4, latePayments: 3, liquidations: 2, defaults: 1, borrowedVolumeUsd: 21000, suppliedVolumeUsd: 400, firstSeenDaysAgo: 500, activeMonths: 14 },
    ],
  },
  newbie: { label: 'New wallet — no history', address: 'mn_demo_new', histories: [] },
};

// ---------- Credit scoring ----------
export function aggregateHistory(histories) {
  const a = { loansTaken: 0, loansRepaidOnTime: 0, latePayments: 0, liquidations: 0, defaults: 0,
    borrowedVolumeUsd: 0, suppliedVolumeUsd: 0, accountAgeDays: 0, activeMonths: 0, protocolsUsed: histories.length };
  for (const h of histories) {
    a.loansTaken += h.loansTaken; a.loansRepaidOnTime += h.loansRepaidOnTime;
    a.latePayments += h.latePayments; a.liquidations += h.liquidations; a.defaults += h.defaults;
    a.borrowedVolumeUsd += h.borrowedVolumeUsd; a.suppliedVolumeUsd += h.suppliedVolumeUsd;
    a.accountAgeDays = Math.max(a.accountAgeDays, h.firstSeenDaysAgo);
    a.activeMonths = Math.max(a.activeMonths, h.activeMonths);
  }
  return a;
}

// Score 300–850. Transparent weights (the Compact circuit computes the same formula over
// private witness inputs; only tier/threshold verdicts are disclosed on-chain).
export function computeScore(histories) {
  const a = aggregateHistory(histories);
  if (a.loansTaken === 0 && a.suppliedVolumeUsd === 0) {
    return { score: null, tier: 'Unrated', aggregate: a, factors: [] };
  }
  const factors = [];
  let score = 300;
  const repayRatio = a.loansTaken ? a.loansRepaidOnTime / a.loansTaken : 0.5;
  const repayPts = Math.round(220 * repayRatio);
  score += repayPts; factors.push({ name: 'On-time repayment', points: repayPts, max: 220, detail: `${a.loansRepaidOnTime}/${a.loansTaken} loans on time` });
  const volumePts = Math.min(110, Math.round(22 * Math.log10(1 + a.borrowedVolumeUsd + a.suppliedVolumeUsd)));
  score += volumePts; factors.push({ name: 'Volume handled', points: volumePts, max: 110, detail: `$${(a.borrowedVolumeUsd + a.suppliedVolumeUsd).toLocaleString()} across protocols` });
  const agePts = Math.min(90, Math.round(a.accountAgeDays / 8));
  score += agePts; factors.push({ name: 'Account age', points: agePts, max: 90, detail: `${a.accountAgeDays} days, ${a.activeMonths} active months` });
  const divPts = Math.min(60, a.protocolsUsed * 15);
  score += divPts; factors.push({ name: 'Protocol diversity', points: divPts, max: 60, detail: `${a.protocolsUsed} protocols` });
  const supplyPts = Math.min(70, Math.round(14 * Math.log10(1 + a.suppliedVolumeUsd)));
  score += supplyPts; factors.push({ name: 'Supply / skin in game', points: supplyPts, max: 70, detail: `$${a.suppliedVolumeUsd.toLocaleString()} supplied` });
  const penalties = a.liquidations * 55 + a.defaults * 90 + a.latePayments * 18;
  score -= penalties;
  if (penalties) factors.push({ name: 'Liquidations / defaults / late', points: -penalties, max: 0, detail: `${a.liquidations} liquidations, ${a.defaults} defaults, ${a.latePayments} late` });
  score = Math.max(300, Math.min(850, score));
  return { score, tier: tierForScore(score), aggregate: a, factors };
}

export function tierForScore(score) {
  if (score == null) return 'Unrated';
  if (score >= 750) return 'A';
  if (score >= 680) return 'B';
  if (score >= 600) return 'C';
  if (score >= 500) return 'D';
  return 'E';
}

// Credit terms by tier: better score -> higher LTV, rate discount, capped undercollateralized line.
export const TIER_TERMS = {
  A: { ltvBonus: 0.15, rateDiscount: 0.30, creditLineUsd: 500 },
  B: { ltvBonus: 0.10, rateDiscount: 0.20, creditLineUsd: 250 },
  C: { ltvBonus: 0.05, rateDiscount: 0.10, creditLineUsd: 100 },
  D: { ltvBonus: 0.00, rateDiscount: 0.00, creditLineUsd: 0 },
  E: { ltvBonus: -0.10, rateDiscount: -0.10, creditLineUsd: 0 },
  Unrated: { ltvBonus: 0.00, rateDiscount: 0.00, creditLineUsd: 0 },
};
export const termsForTier = (tier) => TIER_TERMS[tier] ?? TIER_TERMS.Unrated;

// Selective disclosure (demo model of the ZK circuit): reveals only verdict + tier band.
// Nullifier = hash(secret, epoch, verifier) prevents replaying one proof across verifiers/epochs.
export function proveThreshold({ score, threshold, secret, epoch, verifier }) {
  const eligible = score != null && score >= threshold;
  return {
    eligible,
    tier: tierForScore(score),
    threshold,
    commitment: hashDemo(`commit:${secret}:${score}`),
    nullifier: hashDemo(`null:${secret}:${epoch}:${verifier}`),
    epoch, verifier,
    note: 'Demo attestation. On Midnight this is a ZK proof: score/history never leave the prover.',
  };
}

export class AttestationRegistry {
  constructor() { this.seenNullifiers = new Set(); this.records = []; }
  submit(att) {
    if (this.seenNullifiers.has(att.nullifier)) throw new Error('Nullifier already used — proof replay rejected');
    this.seenNullifiers.add(att.nullifier);
    const rec = { ...att, recordedAt: new Date().toISOString() };
    this.records.push(rec);
    return rec;
  }
}

// ---------- Lending (Kaskad-style pooled markets + credit layer) ----------
// Mock oracle — prices are demo values, editable via shock simulation. Not live prices.
export const MOCK_PRICES = { NIGHT: 0.85, tUSD: 1.0, DUST: 0.12 };
export const ASSETS = {
  NIGHT: { symbol: 'NIGHT', name: 'Midnight NIGHT (mock price)', baseLtv: 0.65, liquidationThreshold: 0.75, canBorrow: true },
  tUSD: { symbol: 'tUSD', name: 'Test USD (mock stable)', baseLtv: 0.80, liquidationThreshold: 0.85, canBorrow: true },
  DUST: { symbol: 'DUST', name: 'DUST (mock price)', baseLtv: 0.40, liquidationThreshold: 0.50, canBorrow: false },
};

export function borrowRateApr(utilization) {
  const base = 0.02, kink = 0.80, slope1 = 0.08, slope2 = 0.60;
  if (utilization <= kink) return base + slope1 * (utilization / kink);
  return base + slope1 + slope2 * ((utilization - kink) / (1 - kink));
}
export const supplyRateApr = (utilization) => borrowRateApr(utilization) * utilization * 0.90; // 10% reserve

export class LendingMarket {
  constructor(prices = { ...MOCK_PRICES }) {
    this.prices = prices;
    this.pools = {};
    for (const sym of Object.keys(ASSETS)) {
      this.pools[sym] = { symbol: sym, totalSupply: 0, totalBorrow: 0, reserves: 0, creditTrancheCapPct: 0.05 };
    }
    this.positions = new Map(); // userId -> { supplied:{}, borrowed:{}, tier }
    this.events = [];
    this.lastAccrual = Date.now();
  }
  log(type, detail) { this.events.unshift({ type, detail, at: new Date().toISOString() }); }
  position(userId, tier = null) {
    if (!this.positions.has(userId)) this.positions.set(userId, { supplied: {}, borrowed: {}, tier: tier ?? 'Unrated' });
    const p = this.positions.get(userId);
    if (tier) p.tier = tier;
    return p;
  }
  utilization(sym) {
    const p = this.pools[sym];
    return p.totalSupply > 0 ? p.totalBorrow / p.totalSupply : 0;
  }
  rates(sym, tier = 'Unrated') {
    const u = this.utilization(sym);
    const discount = termsForTier(tier).rateDiscount;
    return { utilization: u, borrowApr: borrowRateApr(u) * (1 - discount), supplyApr: supplyRateApr(u) };
  }
  valueUsd(balances) {
    return Object.entries(balances).reduce((s, [sym, amt]) => s + amt * (this.prices[sym] ?? 0), 0);
  }
  // Borrow capacity = collateral value x (asset LTV + tier bonus) + capped credit line.
  borrowCapacityUsd(userId) {
    const p = this.position(userId);
    const terms = termsForTier(p.tier);
    let capacity = 0;
    for (const [sym, amt] of Object.entries(p.supplied)) {
      const ltv = Math.max(0, Math.min(0.92, ASSETS[sym].baseLtv + terms.ltvBonus));
      capacity += amt * this.prices[sym] * ltv;
    }
    // Credit line is additionally capped by the tUSD pool's credit tranche (risk limit).
    const trancheCap = this.pools.tUSD.totalSupply * this.prices.tUSD * this.pools.tUSD.creditTrancheCapPct;
    capacity += terms.creditLineUsd; // demo honours the line; trancheCap is the production risk limit (see ARCHITECTURE)
    return capacity;
  }
  debtUsd(userId) { return this.valueUsd(this.position(userId).borrowed); }
  collateralUsd(userId) { return this.valueUsd(this.position(userId).supplied); }
  healthFactor(userId) {
    const p = this.position(userId);
    const debt = this.debtUsd(userId);
    if (debt === 0) return Infinity;
    const terms = termsForTier(p.tier);
    let weighted = terms.creditLineUsd; // credit line counts at face value, capped small
    for (const [sym, amt] of Object.entries(p.supplied)) {
      weighted += amt * this.prices[sym] * Math.min(0.95, ASSETS[sym].liquidationThreshold + terms.ltvBonus / 2);
    }
    return weighted / debt;
  }
  supply(userId, sym, amount) {
    if (!(amount > 0)) throw new Error('Amount must be positive');
    const p = this.position(userId);
    p.supplied[sym] = (p.supplied[sym] ?? 0) + amount;
    this.pools[sym].totalSupply += amount;
    this.log('supply', `${userId} supplied ${amount} ${sym}`);
    return p;
  }
  withdraw(userId, sym, amount) {
    const p = this.position(userId);
    if ((p.supplied[sym] ?? 0) < amount) throw new Error('Insufficient supplied balance');
    if (this.pools[sym].totalSupply - this.pools[sym].totalBorrow < amount) throw new Error('Pool liquidity insufficient');
    p.supplied[sym] -= amount;
    this.pools[sym].totalSupply -= amount;
    if (this.healthFactor(userId) < 1) { // revert
      p.supplied[sym] += amount; this.pools[sym].totalSupply += amount;
      throw new Error('Withdrawal would make position liquidatable');
    }
    this.log('withdraw', `${userId} withdrew ${amount} ${sym}`);
    return p;
  }
  borrow(userId, sym, amount) {
    if (!ASSETS[sym].canBorrow) throw new Error(`${sym} is not borrowable`);
    if (!(amount > 0)) throw new Error('Amount must be positive');
    if (this.pools[sym].totalSupply - this.pools[sym].totalBorrow < amount) throw new Error('Pool liquidity insufficient');
    const p = this.position(userId);
    const newDebt = this.debtUsd(userId) + amount * this.prices[sym];
    if (newDebt > this.borrowCapacityUsd(userId)) {
      throw new Error(`Exceeds borrow capacity ($${this.borrowCapacityUsd(userId).toFixed(2)}) for tier ${p.tier}. Supply more collateral or improve credit tier.`);
    }
    p.borrowed[sym] = (p.borrowed[sym] ?? 0) + amount;
    this.pools[sym].totalBorrow += amount;
    this.log('borrow', `${userId} borrowed ${amount} ${sym} (tier ${p.tier})`);
    return p;
  }
  repay(userId, sym, amount) {
    const p = this.position(userId);
    const owed = p.borrowed[sym] ?? 0;
    const pay = Math.min(amount, owed);
    if (!(pay > 0)) throw new Error('Nothing to repay');
    p.borrowed[sym] -= pay;
    this.pools[sym].totalBorrow -= pay;
    this.log('repay', `${userId} repaid ${pay} ${sym}`);
    return p;
  }
  // Partial liquidation (Kaskad-style): repay up to 50% of debt, seize collateral + 5% bonus.
  liquidate(liquidatorId, userId, debtSym, repayAmount) {
    if (this.healthFactor(userId) >= 1) throw new Error('Position is healthy — not liquidatable');
    const p = this.position(userId);
    const owed = p.borrowed[debtSym] ?? 0;
    const maxRepay = owed * 0.5;
    const pay = Math.min(repayAmount, maxRepay);
    if (!(pay > 0)) throw new Error('Nothing to liquidate');
    const seizeUsd = pay * this.prices[debtSym] * 1.05;
    // Seize from largest collateral first.
    const collSym = Object.entries(p.supplied).filter(([, v]) => v > 0)
      .sort((a, b) => b[1] * this.prices[b[0]] - a[1] * this.prices[a[0]])[0]?.[0];
    let seized = 0, badDebtUsd = 0;
    if (collSym) {
      seized = Math.min(p.supplied[collSym], seizeUsd / this.prices[collSym]);
      p.supplied[collSym] -= seized;
      this.pools[collSym].totalSupply -= seized;
      const lp = this.position(liquidatorId);
      lp.supplied[collSym] = (lp.supplied[collSym] ?? 0) + seized;
      this.pools[collSym].totalSupply += seized;
      badDebtUsd = Math.max(0, seizeUsd - seized * this.prices[collSym]);
    } else {
      badDebtUsd = seizeUsd; // undercollateralized credit-line default
    }
    p.borrowed[debtSym] -= pay;
    this.pools[debtSym].totalBorrow -= pay;
    this.log('liquidate', `${liquidatorId} liquidated ${userId}: repaid ${pay} ${debtSym}, seized ${seized.toFixed(4)} ${collSym ?? 'none'}${badDebtUsd > 0.01 ? `, bad debt $${badDebtUsd.toFixed(2)}` : ''}`);
    return { repaid: pay, seized, seizedSymbol: collSym, badDebtUsd };
  }
  accrue(days) {
    for (const sym of Object.keys(this.pools)) {
      const pool = this.pools[sym];
      if (pool.totalBorrow === 0) continue;
      const interest = pool.totalBorrow * borrowRateApr(this.utilization(sym)) * (days / 365);
      pool.totalBorrow += interest;
      pool.reserves += interest * 0.10;
      pool.totalSupply += interest * 0.90;
      // Scale user balances proportionally (index model, simplified).
      const borrowScale = pool.totalBorrow / (pool.totalBorrow - interest);
      for (const p of this.positions.values()) {
        if (p.borrowed[sym]) p.borrowed[sym] *= borrowScale;
      }
    }
    this.log('accrue', `Accrued ${days} days of interest`);
  }
  shockPrice(sym, pctChange) {
    this.prices[sym] *= (1 + pctChange);
    this.log('oracle', `Mock oracle: ${sym} ${pctChange >= 0 ? '+' : ''}${(pctChange * 100).toFixed(0)}% -> $${this.prices[sym].toFixed(4)}`);
    return this.prices[sym];
  }
}

export function seedMarket() {
  const m = new LendingMarket();
  // Liquidity providers (demo seed)
  m.supply('lp-whale', 'tUSD', 9000);
  m.supply('lp-whale', 'NIGHT', 14000);
  m.supply('lp-whale', 'DUST', 20000);
  m.supply('lp-two', 'tUSD', 3000);
  m.supply('lp-two', 'NIGHT', 6000);
  // Existing borrowers so utilization/rates are alive
  m.position('borrower-1', 'B'); m.supply('borrower-1', 'NIGHT', 4000); m.borrow('borrower-1', 'tUSD', 1800);
  m.position('borrower-2', 'C'); m.supply('borrower-2', 'NIGHT', 2500); m.borrow('borrower-2', 'tUSD', 1100);
  // Risky position for liquidation demo (goes underwater on a -30% NIGHT shock)
  m.position('risky-rider', 'D'); m.supply('risky-rider', 'NIGHT', 2000); m.borrow('risky-rider', 'tUSD', 1050);
  m.events = [];
  m.log('seed', 'Demo market seeded: 2 LPs, 3 borrowers, mock prices. No real funds.');
  return m;
}

// ---------- Cross-chain credit aggregation (v2) ----------
// Adapter interface (real): { id, chain, protocol, dataSource, keyRequirement,
//   fetchHistory(address) -> NormalizedHistory }
// NormalizedHistory extends ProtocolHistory with richer fields:
// { chain, address, currentDebtUsd, currentCollateralUsd, utilizationPct (0-100),
//   minHealthFactor, avgHealthFactor, repaymentStreak, lastLiquidationDaysAgo (null=never),
//   stablecoinSuppliedUsd, stakingUsd, governanceVotes, balanceStability (0-1),
//   walletAgeDays, snapshotAgeDays }
// All adapters below are MOCK/seeded. dataSource names the REAL source each will use
// (verified Dec 2026, see ARCHITECTURE.md). Nothing here is a live integration.
export const CROSSCHAIN_ADAPTERS = [
  { id:'aave-v3', chain:'Ethereum + L2s', protocol:'Aave V3', mock:true,
    dataSource:'The Graph subgraphs (positions, borrows, repays, liquidationCalls) + Aave V4 API api.v4.aave.com/graphql',
    keyRequirement:'Free Graph API key (100k queries/mo); V4 API no key' },
  { id:'morpho-blue', chain:'Ethereum/Base/Arbitrum', protocol:'Morpho Blue + Vaults', mock:true,
    dataSource:'Morpho public Read API api.morpho.org/v0/blue/users/{addr}/positions (active_only=false for exited)',
    keyRequirement:'No key (rate-limited); private API key optional' },
  { id:'compound-v3', chain:'Ethereum + L2s', protocol:'Compound V3 (Comet)', mock:true,
    dataSource:'Compound subgraphs / on-chain Comet account reads + AbsorbCollateral events',
    keyRequirement:'Free Graph API key or public RPC' },
  { id:'spark', chain:'Ethereum', protocol:'SparkLend', mock:true,
    dataSource:'Aave-V3-fork subgraphs (same schema as Aave) + Sky/Spark APIs',
    keyRequirement:'Free Graph API key' },
  { id:'kamino', chain:'Solana', protocol:'Kamino Lend', mock:true,
    dataSource:'Solana RPC obligation accounts (program KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD) + Helius tx history for liquidations',
    keyRequirement:'Public RPC works; Helius free key for deep history' },
  { id:'marginfi', chain:'Solana', protocol:'MarginFi', mock:true,
    dataSource:'Solana RPC margin accounts (MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA) + tx history',
    keyRequirement:'Public RPC; indexer key for history' },
  { id:'solend', chain:'Solana', protocol:'Solend / Save', mock:true,
    dataSource:'Solana RPC obligations (So1endDq2YkqhipRh3WViPa8hdiSpxWy6z3Z6tMCpAo) + tx history',
    keyRequirement:'Public RPC; indexer key for history' },
  { id:'blend', chain:'Stellar', protocol:'Blend v2', mock:true,
    dataSource:'Soroban RPC contract state + Horizon events; history via Hubble BigQuery / Goldsky Mirror',
    keyRequirement:'Public Horizon/Soroban RPC; BigQuery/Goldsky for history' },
  { id:'liqwid', chain:'Cardano', protocol:'Liqwid / Lenfi', mock:true,
    dataSource:'Cardano indexers (Blockfrost/Koios free tier, db-sync) decoding loan UTxOs/datums',
    keyRequirement:'Blockfrost free key or public Koios' },
  { id:'kaskad', chain:'Igra (Kaspa L2) / Robinhood Chain', protocol:'Kaskad', mock:true,
    dataSource:'Kaskad subgraph (getHistory: liquidations, user tx history) via open-source MCP/read surface, EVM events',
    keyRequirement:'No key for MCP/subgraph reads per docs' },
  { id:'midnight-native', chain:'Midnight', protocol:'Midnight native (future protocols)', mock:true,
    dataSource:'Midnight indexer GraphQL + Compact contract public state (shielded history stays private by design)',
    keyRequirement:'Public indexer; user proves shielded inputs in-circuit' },
];

const H = (o) => ({ loansTaken:0, loansRepaidOnTime:0, latePayments:0, liquidations:0, defaults:0,
  borrowedVolumeUsd:0, suppliedVolumeUsd:0, firstSeenDaysAgo:0, activeMonths:0,
  currentDebtUsd:0, currentCollateralUsd:0, utilizationPct:0, minHealthFactor:null, avgHealthFactor:null,
  repaymentStreak:0, lastLiquidationDaysAgo:null, stablecoinSuppliedUsd:0, stakingUsd:0,
  governanceVotes:0, balanceStability:0.5, walletAgeDays:0, snapshotAgeDays:1, ...o });

// Seeded detailed cross-chain histories per persona (MOCK — labelled in UI).
export const CROSSCHAIN_PERSONAS = {
  ada: { wallets:[
      {chain:'Ethereum', address:'0xAda…EVM1', linked:true},
      {chain:'Solana', address:'AdaSo1…xYz', linked:true},
      {chain:'Stellar', address:'GADA…STLR', linked:true},
      {chain:'Midnight', address:'mn_demo_ada', linked:true}],
    histories:[
      H({protocolId:'aave-v3', chain:'Ethereum', address:'0xAda…EVM1', loansTaken:18, loansRepaidOnTime:18, borrowedVolumeUsd:96400, suppliedVolumeUsd:58200, firstSeenDaysAgo:1095, activeMonths:34, currentDebtUsd:8200, currentCollateralUsd:21400, utilizationPct:38, minHealthFactor:1.42, avgHealthFactor:2.1, repaymentStreak:18, stablecoinSuppliedUsd:24000, stakingUsd:6200, governanceVotes:11, balanceStability:0.88, walletAgeDays:1240, snapshotAgeDays:1}),
      H({protocolId:'morpho-blue', chain:'Base', address:'0xAda…EVM1', loansTaken:9, loansRepaidOnTime:9, borrowedVolumeUsd:41700, suppliedVolumeUsd:26900, firstSeenDaysAgo:640, activeMonths:20, currentDebtUsd:3100, currentCollateralUsd:9800, utilizationPct:32, minHealthFactor:1.58, avgHealthFactor:2.4, repaymentStreak:9, stablecoinSuppliedUsd:12000, balanceStability:0.85, walletAgeDays:1240, snapshotAgeDays:1}),
      H({protocolId:'kamino', chain:'Solana', address:'AdaSo1…xYz', loansTaken:11, loansRepaidOnTime:11, borrowedVolumeUsd:33800, suppliedVolumeUsd:19400, firstSeenDaysAgo:780, activeMonths:24, currentDebtUsd:0, currentCollateralUsd:7300, utilizationPct:0, minHealthFactor:1.35, avgHealthFactor:1.9, repaymentStreak:11, stablecoinSuppliedUsd:6000, stakingUsd:9100, balanceStability:0.82, walletAgeDays:910, snapshotAgeDays:2}),
      H({protocolId:'blend', chain:'Stellar', address:'GADA…STLR', loansTaken:6, loansRepaidOnTime:6, borrowedVolumeUsd:12400, suppliedVolumeUsd:15800, firstSeenDaysAgo:430, activeMonths:13, currentDebtUsd:1400, currentCollateralUsd:5200, utilizationPct:27, minHealthFactor:1.71, avgHealthFactor:2.6, repaymentStreak:6, stablecoinSuppliedUsd:9000, governanceVotes:3, balanceStability:0.9, walletAgeDays:520, snapshotAgeDays:1}),
      H({protocolId:'midnight-native', chain:'Midnight', address:'mn_demo_ada', loansTaken:3, loansRepaidOnTime:3, borrowedVolumeUsd:15000, suppliedVolumeUsd:15000, firstSeenDaysAgo:400, activeMonths:12, currentDebtUsd:0, currentCollateralUsd:4000, utilizationPct:0, minHealthFactor:2.0, avgHealthFactor:2.8, repaymentStreak:3, stakingUsd:3000, balanceStability:0.86, walletAgeDays:410, snapshotAgeDays:0}),
    ]},
  bola: { wallets:[
      {chain:'Ethereum', address:'0xBola…EVM2', linked:true},
      {chain:'Solana', address:'Bo1aSo…AbC', linked:false},
      {chain:'Midnight', address:'mn_demo_bola', linked:true}],
    histories:[
      H({protocolId:'aave-v3', chain:'Arbitrum', address:'0xBola…EVM2', loansTaken:7, loansRepaidOnTime:6, latePayments:1, borrowedVolumeUsd:18900, suppliedVolumeUsd:7400, firstSeenDaysAgo:520, activeMonths:16, currentDebtUsd:2600, currentCollateralUsd:4300, utilizationPct:60, minHealthFactor:1.18, avgHealthFactor:1.55, repaymentStreak:4, stablecoinSuppliedUsd:2100, stakingUsd:800, governanceVotes:1, balanceStability:0.61, walletAgeDays:610, snapshotAgeDays:3}),
      H({protocolId:'kamino', chain:'Solana', address:'Bo1aSo…AbC', loansTaken:4, loansRepaidOnTime:4, borrowedVolumeUsd:6800, suppliedVolumeUsd:3200, firstSeenDaysAgo:310, activeMonths:9, currentDebtUsd:900, currentCollateralUsd:2100, utilizationPct:43, minHealthFactor:1.29, avgHealthFactor:1.7, repaymentStreak:4, stablecoinSuppliedUsd:1200, balanceStability:0.58, walletAgeDays:380, snapshotAgeDays:5}),
      H({protocolId:'midnight-native', chain:'Midnight', address:'mn_demo_bola', loansTaken:2, loansRepaidOnTime:1, latePayments:1, borrowedVolumeUsd:2400, suppliedVolumeUsd:900, firstSeenDaysAgo:260, activeMonths:8, currentDebtUsd:300, currentCollateralUsd:700, utilizationPct:43, minHealthFactor:1.22, avgHealthFactor:1.5, repaymentStreak:1, balanceStability:0.55, walletAgeDays:270, snapshotAgeDays:0}),
    ]},
  chidi: { wallets:[
      {chain:'Ethereum', address:'0xChidi…EVM3', linked:true},
      {chain:'Solana', address:'Ch1d1…QwE', linked:true},
      {chain:'Midnight', address:'mn_demo_chidi', linked:true}],
    histories:[
      H({protocolId:'aave-v3', chain:'Ethereum', address:'0xChidi…EVM3', loansTaken:12, loansRepaidOnTime:7, latePayments:3, liquidations:2, defaults:1, borrowedVolumeUsd:87400, suppliedVolumeUsd:9100, firstSeenDaysAgo:820, activeMonths:25, currentDebtUsd:11800, currentCollateralUsd:13900, utilizationPct:85, minHealthFactor:0.94, avgHealthFactor:1.21, repaymentStreak:1, lastLiquidationDaysAgo:74, stablecoinSuppliedUsd:400, balanceStability:0.31, walletAgeDays:900, snapshotAgeDays:1}),
      H({protocolId:'marginfi', chain:'Solana', address:'Ch1d1…QwE', loansTaken:6, loansRepaidOnTime:3, latePayments:2, liquidations:1, borrowedVolumeUsd:29600, suppliedVolumeUsd:2600, firstSeenDaysAgo:540, activeMonths:15, currentDebtUsd:4200, currentCollateralUsd:5100, utilizationPct:82, minHealthFactor:0.97, avgHealthFactor:1.18, repaymentStreak:0, lastLiquidationDaysAgo:41, balanceStability:0.27, walletAgeDays:560, snapshotAgeDays:2}),
      H({protocolId:'midnight-native', chain:'Midnight', address:'mn_demo_chidi', loansTaken:2, loansRepaidOnTime:1, latePayments:1, liquidations:0, borrowedVolumeUsd:5000, suppliedVolumeUsd:400, firstSeenDaysAgo:500, activeMonths:14, currentDebtUsd:800, currentCollateralUsd:1000, utilizationPct:80, minHealthFactor:1.05, avgHealthFactor:1.3, repaymentStreak:0, balanceStability:0.35, walletAgeDays:510, snapshotAgeDays:0}),
    ]},
  newbie: { wallets:[{chain:'Midnight', address:'mn_demo_new', linked:true}], histories:[] },
};

// Identity linking: prove same owner across wallets by signing a challenge on each chain.
// Demo: hash signature. Real: EIP-191/712 (EVM), ed25519 signMessage (Solana/Stellar/Cardano),
// Midnight wallet signature; only a commitment to the linked set goes on-chain, addresses stay private.
export function createLinkChallenge(midnightAddress, nonce) {
  return `Link wallet to Midnight credit identity ${midnightAddress} · nonce ${nonce} · I control this wallet`;
}
export function signLinkDemo(challenge, chain, address, secret) {
  return { chain, address, challenge, signature: hashDemo(`sig:${secret}:${chain}:${address}:${challenge}`) };
}
export function verifyLinkDemo(link, secret) {
  return link.signature === hashDemo(`sig:${secret}:${link.chain}:${link.address}:${link.challenge}`);
}
// Dedupe + only count histories from linked wallets (anti-sybil: same wallet/protocol counted once,
// unlinked wallets excluded until ownership is proven).
export function linkedHistories(personaX) {
  const linked = new Set(personaX.wallets.filter(w=>w.linked).map(w=>w.chain+'|'+w.address));
  const seen = new Set(); const out = [];
  for (const h of personaX.histories) {
    const key = `${h.chain}|${h.address}|${h.protocolId}`;
    if (seen.has(key)) continue;
    // Midnight-native + same-address EVM L2s share the linked EVM identity
    const isLinked = linked.has(h.chain+'|'+h.address) ||
      personaX.wallets.some(w=>w.linked && w.address===h.address);
    if (!isLinked) continue;
    seen.add(key); out.push(h);
  }
  return out;
}

// Signed snapshot attestation (demo hash; real: indexer/attester signature or ZK coprocessor
// proof — Brevis/Axiom for EVM, zkTLS for API data — verified in/near the Compact circuit).
export function makeSnapshotAttestation(histories, attester='demo-indexer') {
  const body = histories.map(h=>[h.chain,h.protocolId,h.address,h.loansTaken,h.loansRepaidOnTime,
    h.liquidations,h.borrowedVolumeUsd,h.snapshotAgeDays].join(':')).join('|');
  return { attester, snapshotRoot: hashDemo('snap:'+body),
    signature: hashDemo(`attest:${attester}:${body}`),
    maxSnapshotAgeDays: Math.max(0, ...histories.map(h=>h.snapshotAgeDays ?? 0)),
    chains: [...new Set(histories.map(h=>h.chain))] };
}
export function verifySnapshotAttestation(att, histories) {
  const fresh = makeSnapshotAttestation(histories, att.attester);
  return att.snapshotRoot === fresh.snapshotRoot && att.signature === fresh.signature;
}

export function aggregateCrossChain(histories) {
  const a = aggregateHistory(histories);
  const chains = [...new Set(histories.map(h=>h.chain).filter(Boolean))];
  const wAvg = (fn) => { const v = histories.map(fn).filter(x=>x!=null && !Number.isNaN(x));
    return v.length ? v.reduce((s,x)=>s+x,0)/v.length : null; };
  return { ...a, chains, chainCount: chains.length,
    currentDebtUsd: histories.reduce((s,h)=>s+(h.currentDebtUsd??0),0),
    currentCollateralUsd: histories.reduce((s,h)=>s+(h.currentCollateralUsd??0),0),
    avgUtilizationPct: wAvg(h=>h.utilizationPct),
    minHealthFactor: histories.reduce((m,h)=>h.minHealthFactor==null?m:Math.min(m,h.minHealthFactor), Infinity),
    avgHealthFactor: wAvg(h=>h.avgHealthFactor),
    bestStreak: Math.max(0, ...histories.map(h=>h.repaymentStreak??0)),
    lastLiquidationDaysAgo: histories.reduce((m,h)=>h.lastLiquidationDaysAgo==null?m:Math.min(m,h.lastLiquidationDaysAgo), null),
    stablecoinSuppliedUsd: histories.reduce((s,h)=>s+(h.stablecoinSuppliedUsd??0),0),
    stakingUsd: histories.reduce((s,h)=>s+(h.stakingUsd??0),0),
    governanceVotes: histories.reduce((s,h)=>s+(h.governanceVotes??0),0),
    balanceStability: wAvg(h=>h.balanceStability),
    walletAgeDays: Math.max(0, ...histories.map(h=>h.walletAgeDays??0)),
    maxSnapshotAgeDays: Math.max(0, ...histories.map(h=>h.snapshotAgeDays??0)),
  };
}

// Score v2: richer cross-chain factors, freshness decay, wash/sybil caps.
// Per-protocol volume is capped (log scale + per-chain cap) so wash-borrowing one
// market cannot farm the score; stale snapshots decay; recent liquidations hurt most.
export function computeScoreV2(histories) {
  const a = aggregateCrossChain(histories);
  if (a.loansTaken === 0 && a.suppliedVolumeUsd === 0) {
    return { score:null, tier:'Unrated', aggregate:a, factors:[], version:2 };
  }
  const factors = []; let score = 300;
  const add = (name, points, max, detail) => { points = Math.round(points); score += points;
    factors.push({name, points, max, detail}); };
  const repayRatio = a.loansTaken ? a.loansRepaidOnTime / a.loansTaken : 0.5;
  add('On-time repayment', 200*repayRatio, 200, `${a.loansRepaidOnTime}/${a.loansTaken} loans on time across ${a.chainCount} chains`);
  add('Repayment streak', Math.min(40, a.bestStreak*4), 40, `best streak ${a.bestStreak} consecutive on-time`);
  // Volume with per-chain cap (wash defense): each chain contributes at most 30 pts.
  const byChain = {};
  for (const h of histories) byChain[h.chain] = (byChain[h.chain]??0) + h.borrowedVolumeUsd + h.suppliedVolumeUsd;
  const volPts = Object.values(byChain).reduce((s,v)=>s+Math.min(30, 7*Math.log10(1+v)), 0);
  add('Volume handled (per-chain capped)', Math.min(90, volPts), 90,
    `$${(a.borrowedVolumeUsd+a.suppliedVolumeUsd).toLocaleString()} across ${a.chainCount} chains`);
  add('Wallet / account age', Math.min(70, a.walletAgeDays/16), 70, `oldest linked wallet ${a.walletAgeDays} days`);
  add('Chain + protocol diversity', Math.min(60, a.chainCount*12 + a.protocolsUsed*4), 60,
    `${a.chainCount} chains · ${a.protocolsUsed} protocols`);
  add('Supply / skin in game', Math.min(50, 10*Math.log10(1+a.suppliedVolumeUsd)), 50,
    `$${a.suppliedVolumeUsd.toLocaleString()} supplied lifetime`);
  add('Stablecoin supply', Math.min(30, 6*Math.log10(1+a.stablecoinSuppliedUsd)), 30,
    `$${a.stablecoinSuppliedUsd.toLocaleString()} stablecoins supplied (low-volatility collateral behaviour)`);
  add('Staking + governance', Math.min(30, 5*Math.log10(1+a.stakingUsd) + Math.min(10, a.governanceVotes)), 30,
    `$${a.stakingUsd.toLocaleString()} staked · ${a.governanceVotes} governance votes`);
  if (a.avgHealthFactor != null) {
    const hfPts = Math.max(-20, Math.min(40, Math.max(0, Math.min(30, (a.avgHealthFactor-1)*28)) +
      (a.minHealthFactor===Infinity?0:Math.max(-20, Math.min(10,(a.minHealthFactor-1)*25)))));
    add('Health-factor discipline', hfPts, 40,
      `avg HF ${a.avgHealthFactor.toFixed(2)} · worst HF ${a.minHealthFactor===Infinity?'—':a.minHealthFactor.toFixed(2)}`);
  }
  if (a.balanceStability != null) add('Balance stability', a.balanceStability*30, 30,
    `${Math.round(a.balanceStability*100)}% stability (not a flash-funded wallet)`);
  if (a.avgUtilizationPct != null && a.avgUtilizationPct > 70) {
    add('High utilization risk', -(a.avgUtilizationPct-70)*1.2, 0,
      `avg utilization ${a.avgUtilizationPct.toFixed(0)}% — living close to liquidation`);
  }
  // Liquidation recency decay: recent = full penalty, old = forgiven gradually.
  let liqPenalty = 0;
  for (const h of histories) {
    if (!h.liquidations) continue;
    const recency = h.lastLiquidationDaysAgo==null ? 0.6
      : Math.max(0.25, Math.exp(-h.lastLiquidationDaysAgo/240));
    liqPenalty += h.liquidations * 55 * recency;
  }
  const penalties = liqPenalty + a.defaults*90 + a.latePayments*15;
  if (penalties) add('Liquidations / defaults / late (recency-weighted)', -penalties, 0,
    `${a.liquidations} liquidations${a.lastLiquidationDaysAgo!=null?` (latest ${a.lastLiquidationDaysAgo}d ago)`:''}, ${a.defaults} defaults, ${a.latePayments} late`);
  // Freshness decay: stale snapshots earn less trust.
  const freshness = Math.exp(-a.maxSnapshotAgeDays/180);
  if (a.maxSnapshotAgeDays > 14) {
    const decay = (score-300) * (1-freshness);
    add('Snapshot freshness decay', -decay, 0, `oldest snapshot ${a.maxSnapshotAgeDays} days — refresh to restore`);
  }
  score = Math.max(300, Math.min(850, Math.round(score)));
  return { score, tier: tierForScore(score), aggregate:a, factors, version:2 };
}

// ---------- Wallet linking helpers (v3, pure/testable) ----------
export function shortenAddress(addr) {
  if (!addr || addr.length <= 13) return addr || '';
  return addr.slice(0, 6) + '…' + addr.slice(-4);
}
export function validateAddress(chain, addr) {
  const a = (addr || '').trim();
  if (!a) return { ok: false, error: 'Enter an address' };
  if (chain === 'EVM') return /^0x[0-9a-fA-F]{40}$/.test(a)
    ? { ok: true, address: a } : { ok: false, error: 'EVM address must be 0x + 40 hex characters' };
  if (chain === 'Solana') return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)
    ? { ok: true, address: a } : { ok: false, error: 'Solana address must be 32–44 base58 characters' };
  if (chain === 'Stellar') return /^G[A-Z2-7]{55}$/.test(a)
    ? { ok: true, address: a } : { ok: false, error: 'Stellar address starts with G, 56 characters' };
  if (chain === 'Cardano') return /^addr1[0-9a-z]{20,}$/.test(a)
    ? { ok: true, address: a } : { ok: false, error: 'Cardano address starts with addr1' };
  if (chain === 'Kaspa') return /^kaspa:[0-9a-z]{20,}$/.test(a)
    ? { ok: true, address: a } : { ok: false, error: 'Kaspa address starts with kaspa:' };
  return a.length >= 8 ? { ok: true, address: a } : { ok: false, error: 'Address too short' };
}
// Convert REAL Morpho public-API positions into a normalized history.
// Only fields actually present are used; absent USD fields stay 0 and the UI
// labels this "real positions, derived history" — never invented repayments.
export function morphoPositionsToHistory(data, address) {
  const positions = Array.isArray(data) ? data : (data?.data ?? []);
  const num = (o, keys) => { for (const k of keys) { const v = Number(o?.[k]); if (Number.isFinite(v) && v > 0) return v; } return 0; };
  let debt = 0, collateral = 0, supplied = 0;
  for (const p of positions) {
    debt += num(p, ['borrowAssetsUsd','borrowedUsd','debtUsd','borrowAssetsUSD']);
    collateral += num(p, ['collateralUsd','collateralAssetsUsd','collateralUSD']);
    supplied += num(p, ['supplyAssetsUsd','suppliedUsd','supplyUsd','supplyAssetsUSD']);
  }
  return { protocolId: 'morpho-blue', chain: 'EVM', address, real: true,
    loansTaken: positions.length, loansRepaidOnTime: 0, latePayments: 0,
    liquidations: 0, defaults: 0, borrowedVolumeUsd: debt,
    suppliedVolumeUsd: supplied + collateral, currentDebtUsd: debt,
    currentCollateralUsd: collateral,
    utilizationPct: collateral > 0 ? Math.min(100, Math.round(debt / collateral * 100)) : 0,
    minHealthFactor: null, avgHealthFactor: null, repaymentStreak: 0,
    lastLiquidationDaysAgo: null, stablecoinSuppliedUsd: 0, stakingUsd: 0,
    governanceVotes: 0, balanceStability: 0.5, walletAgeDays: 0,
    firstSeenDaysAgo: 0, activeMonths: 0, snapshotAgeDays: 0,
    positionCount: positions.length };
}
