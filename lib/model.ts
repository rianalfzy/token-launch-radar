// Token Launch Radar model.
//
// One sealed DefiLlama snapshot goes in; a ranked pre-token board comes out.
// A protocol is ranked only when the snapshot records no token for it and it is
// not a wrapped, staked, bridged, exchange, or versioned product of a protocol
// whose token already trades. Every watchlist slug is always included, and the
// early radar adds every other rankable protocol below the watchlist TVL floor.
//
// Implied value is calibrated from the snapshot itself rather than from a flat
// TVL multiple:
//
//   implied = TVL
//           x category multiple   (live peers' median market-cap / TVL,
//                                  shrunk toward the global median when the
//                                  category has few live peers, then clamped)
//           x growth factor       (7-day TVL change, clamped and dampened)
//           x maturity factor     (time tracked with no token recorded)
//           x breadth factor      (chains the TVL is spread across)
//
// Confidence and opportunity are reported separately from implied value, so a
// reader can tell a large but shaky estimate from a smaller, cleaner farm.
// No protocol name is special-cased anywhere in this file.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface CategoryBenchmark {
  category: string;
  live_peers: number;
  peer_median_ratio: number | null;
  multiple: number;
}

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  segment: 'watchlist' | 'early';
  implied_value_usd: number;
  scenario_bear_usd: number;
  scenario_bull_usd: number;
  confidence: number;
  opportunity_score: number;
  model: {
    category_multiple: number;
    live_peers: number;
    peer_median_ratio: number | null;
    growth_factor: number;
    maturity_factor: number;
    breadth_factor: number;
  };
  farm_steps: string[];
}

export interface RadarRow extends Omit<BoardRow, 'farm_steps'> {
  steps: FarmStep[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
  mcap_tvl_ratio: number;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  formula: string;
  global_median_ratio: number;
  benchmarks: CategoryBenchmark[];
  stats: {
    protocols: number;
    watchlist: number;
    board: number;
    early: number;
    live: number;
    total_implied_usd: number;
    median_implied_usd: number;
  };
  rows: RadarRow[];
  live: LiveRow[];
}

export const MODEL_VERSION = 'radar-calibrated-2';

const DAY_MS = 86_400_000;
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_OR_STAKED = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const round4 = (n: number): number => Math.round(n * 10_000) / 10_000;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Rankable = records no token and is not a product of a token that trades. */
export function isRankable(p: SnapshotProtocol): boolean {
  return (
    recordsNoToken(p) &&
    !EXCLUDED_CATEGORIES.has(p.category ?? '') &&
    !VERSIONED.test(p.name) &&
    !WRAPPED_OR_STAKED.test(p.name) &&
    !EXCHANGE_PREFIX.test(p.name)
  );
}

/**
 * Category multiples from live peers in the same snapshot. Each live ratio is
 * clamped before the median so one extreme market cap cannot set a category,
 * and small categories are shrunk toward the global median in log space with
 * a prior weight of eight peers.
 */
export function categoryBenchmarks(snapshot: Snapshot): {
  globalMedian: number;
  byCategory: Map<string, CategoryBenchmark>;
} {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = clamp(p.mcap_usd / p.tvl_usd, 0.005, 3);
    all.push(ratio);
    const category = p.category ?? 'Other';
    const list = ratiosByCategory.get(category) ?? [];
    list.push(ratio);
    ratiosByCategory.set(category, list);
  }
  const globalMedian = all.length > 0 ? median(all) : 0.2;
  const byCategory = new Map<string, CategoryBenchmark>();
  const categories = new Set(snapshot.protocols.map((p) => p.category ?? 'Other'));
  for (const category of categories) {
    const ratios = ratiosByCategory.get(category) ?? [];
    const peerMedian = ratios.length > 0 ? median(ratios) : null;
    const multiple =
      peerMedian === null
        ? clamp(globalMedian, 0.035, 0.8)
        : clamp(
            Math.exp((ratios.length * Math.log(peerMedian) + 8 * Math.log(globalMedian)) / (ratios.length + 8)),
            0.035,
            0.8,
          );
    byCategory.set(category, {
      category,
      live_peers: ratios.length,
      peer_median_ratio: peerMedian === null ? null : round4(peerMedian),
      multiple: round4(multiple),
    });
  }
  return { globalMedian: round4(globalMedian), byCategory };
}

interface Scored {
  p: SnapshotProtocol;
  age: number | null;
  benchmark: CategoryBenchmark;
  growthFactor: number;
  maturityFactor: number;
  breadthFactor: number;
  implied: number;
  confidence: number;
}

function scoreProtocol(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  benchmark: CategoryBenchmark,
): Scored {
  const age = ageDays(snapshot.as_of, p.listed_at);
  const growth = clamp(p.change_7d ?? 0, -40, 70);
  const growthFactor = 1 + growth * 0.0032;
  const maturityFactor = age === null ? 0.88 : 0.74 + 0.26 * (1 - Math.exp(-age / 600));
  const breadthFactor = 1 + 0.012 * Math.min(Math.max(p.chains.length - 1, 0), 7);
  const implied = Math.max(
    1,
    Math.round(p.tvl_usd * benchmark.multiple * growthFactor * maturityFactor * breadthFactor),
  );

  let confidence = 42;
  confidence += clamp(Math.log10(Math.max(p.tvl_usd, 1) / 5_000_000) * 11, 0, 22);
  confidence += age === null ? -5 : 8;
  confidence += Math.min(8, p.chains.length * 1.6);
  confidence += Math.min(10, benchmark.live_peers);
  confidence -= Math.min(12, Math.abs(p.change_7d ?? 0) / 6);
  if (p.change_7d === null) confidence -= 4;
  confidence = Math.round(clamp(confidence, 35, 97));

  return { p, age, benchmark, growthFactor, maturityFactor, breadthFactor, implied, confidence };
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 250_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  if (p.tvl_usd >= 15_000_000) return 60;
  return 35;
}

function gasFor(chain: string): string {
  if (chain === 'Ethereum') return 'about $8-$15 of gas';
  if (chain === 'Bitcoin') return 'about $3-$8 of network fees';
  if (['Solana', 'Base', 'Arbitrum', 'Polygon', 'BSC', 'Binance'].includes(chain)) return 'about $1-$3 of gas';
  return 'about $2-$5 of gas';
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's concrete first position, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('risk curator') || c.includes('allocator') || c.includes('curator'))
    return `Deposit $${capital} of USDC into a ${name} curated vault on ${chain}, choosing the vault with the clearest strategy and withdrawal terms.`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it and repay it to record both sides of the market.`;
  if (c.includes('dex') || c.includes('liquidity') || c.includes('farm'))
    return `Provide $${capital} of liquidity to a liquid ${name} pool on ${chain} and keep the LP position open rather than swapping once and leaving.`;
  if (c.includes('basis'))
    return `Open a small delta-neutral basis position on ${name} with $${capital}, keeping the hedge ratio visible so market moves do not become the trade.`;
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options'))
    return `Deposit $${capital} of USDC as margin on ${name} and open one small, fully hedged position instead of directional leverage.`;
  if (c.includes('rwa'))
    return `Check ${name}'s eligibility and redemption terms first, then allocate $${capital} to its yield asset on ${chain} only if you can exit on stated terms.`;
  if (c.includes('stable'))
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and use it in one of the protocol's own pools.`;
  if (c.includes('yield'))
    return `Deposit $${capital} into a ${name} yield vault on ${chain} and keep the vault shares so the position is attributable to your wallet.`;
  if (c.includes('restak') || c.includes('staking'))
    return `Stake $${capital} of the supported asset through ${name} on ${chain} and keep the receipt token in the same wallet.`;
  if (c.includes('chain'))
    return `Bridge $${capital} of USDC to ${chain} through the official route, then use ${name} in two different applications on that chain.`;
  if (c.includes('prediction'))
    return `Fund $${capital} and place one small, researched market position on ${name}, then leave the account funded after settlement.`;
  if (c.includes('insurance'))
    return `Buy $${capital} of cover from ${name} on ${chain} for a position you actually hold and keep the policy active to expiry.`;
  if (c.includes('payment') || c.includes('card'))
    return `Fund a ${name} account with $${capital} and make one ordinary payment or card transaction through the product.`;
  if (c.includes('bridge'))
    return `Bridge $${capital} of USDC through ${name} to ${chain} and use the bridged funds in its app instead of bridging straight back.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} through its official app and keep the position open.`;
}

function repeatActionFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('dex') || c.includes('liquidity'))
    return 'Once a week, add or rebalance a small amount in the same pool and claim any fees to the same wallet.';
  if (c.includes('lend') || c.includes('cdp'))
    return 'Once a week, top up or repay a small amount so the lending position shows continuing use, not one deposit.';
  if (c.includes('derivative') || c.includes('basis') || c.includes('prediction'))
    return 'Once a week, roll or adjust the small position and record the funding or settlement result in your log.';
  if (c.includes('rwa') || c.includes('curator') || c.includes('allocator') || c.includes('yield'))
    return 'Once a week, check the vault report and make one small deposit or withdrawal so the account stays active.';
  return 'Once a week, make one genuine qualifying action in the app, such as a deposit, swap, vote, or position adjustment.';
}

/**
 * Six concrete steps derived from the protocol's own record: category decides
 * the position, TVL decides the capital tier, chain decides the gas estimate,
 * and age decides the hold window. Costs and times are stated on every step.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  return [
    {
      text: `Use a dedicated wallet for ${p.name}, fund it only with the farming budget, and verify the official app link before connecting.`,
      cost: 'under $3 to set up',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital plus ${gasFor(chain)}`,
      time: '15 minutes to set up',
    },
    {
      text: repeatActionFor(p),
      cost: `${gasFor(chain)} each week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days and keep the same wallet, so activity spans more than one snapshot.`,
      cost: `the $${capital} stays deployed`,
      time: `${hold} days`,
    },
    {
      text: `Check ${p.name}'s own points, rewards, or announcements page weekly and claim only through links it publishes.`,
      cost: 'no fee to check; never pay to claim',
      time: '10 minutes a week',
    },
    {
      text: 'Log the wallet, dates, amounts, and transaction hashes so you can repeat, audit, or unwind the position cleanly.',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

export function stepText(step: FarmStep): string {
  const s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  return s.length > 600 ? `${s.slice(0, 596)}...` : s;
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const watchlist = new Set(snapshot.watchlist);
  const { globalMedian, byCategory } = categoryBenchmarks(snapshot);
  const scored = snapshot.protocols
    .filter((p) => watchlist.has(p.slug) || (isRankable(p) && p.tvl_usd < snapshot.floor_usd))
    .map((p) => scoreProtocol(p, snapshot, byCategory.get(p.category ?? 'Other')!))
    .sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));

  const rows: RadarRow[] = scored.map((s, i) => {
    const percentile = scored.length <= 1 ? 1 : 1 - i / (scored.length - 1);
    const growthScore = clamp(((s.p.change_7d ?? 0) + 20) / 60, 0, 1);
    const opportunity = Math.round(
      clamp(
        percentile * 45 +
          (s.confidence / 100) * 25 +
          growthScore * 15 +
          (watchlist.has(s.p.slug) ? 4 : 10) +
          Math.min(5, s.p.chains.length),
        1,
        100,
      ),
    );
    const steps = farmSteps(s.p, s.age);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: s.age,
      segment: watchlist.has(s.p.slug) ? 'watchlist' : 'early',
      implied_value_usd: s.implied,
      scenario_bear_usd: Math.round(s.implied * (0.38 + s.confidence / 500)),
      scenario_bull_usd: Math.round(s.implied * (1.55 + s.confidence / 250)),
      confidence: s.confidence,
      opportunity_score: opportunity,
      model: {
        category_multiple: s.benchmark.multiple,
        live_peers: s.benchmark.live_peers,
        peer_median_ratio: s.benchmark.peer_median_ratio,
        growth_factor: round4(s.growthFactor),
        maturity_factor: round4(s.maturityFactor),
        breadth_factor: round4(s.breadthFactor),
      },
      steps,
    };
  });

  const board: BoardRow[] = rows.map(({ steps, ...row }) => ({
    ...row,
    farm_steps: steps.map(stepText),
  }));

  const live: LiveRow[] = snapshot.protocols
    .filter((p) => !recordsNoToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, 30)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      change_7d: p.change_7d,
      mcap_tvl_ratio: round4(p.mcap_usd! / Math.max(p.tvl_usd, 1)),
    }));

  const impliedValues = rows.map((r) => r.implied_value_usd);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    formula:
      'TVL x category multiple (live-peer median mcap/TVL, shrunk to the global median) x growth factor x maturity factor x chain-breadth factor',
    global_median_ratio: globalMedian,
    benchmarks: [...byCategory.values()]
      .filter((b) => rows.some((r) => (r.category ?? 'Other') === b.category))
      .sort((a, b) => b.multiple - a.multiple),
    stats: {
      protocols: snapshot.protocols.length,
      watchlist: snapshot.watchlist.length,
      board: rows.length,
      early: rows.filter((r) => r.segment === 'early').length,
      live: live.length,
      total_implied_usd: impliedValues.reduce((a, b) => a + b, 0),
      median_implied_usd: Math.round(median(impliedValues)),
    },
    rows,
    live,
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SnapshotError('snapshot.json is not a JSON object');
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) {
    throw new SnapshotError('snapshot.json has no as_of date');
  }
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new SnapshotError('snapshot.json has no floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  }
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    }
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number') {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Gate-shaped self-check: coverage, ranks, order, and farm-step bounds. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'board has a duplicate slug';
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `board misses watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) {
    const row = board[i]!;
    if (row.rank !== i + 1) return `rank ${i + 1} is ${row.rank}`;
    if (i > 0 && row.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `row ${i + 1} outranks row ${i} on implied value`;
    }
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0) {
      return `${row.slug} has implied value ${row.implied_value_usd}`;
    }
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `${row.slug} has ${row.farm_steps.length} farm steps`;
    }
    for (const step of row.farm_steps) {
      if (step.length < 20 || step.length > 600) return `${row.slug} has a farm step of ${step.length} characters`;
    }
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
