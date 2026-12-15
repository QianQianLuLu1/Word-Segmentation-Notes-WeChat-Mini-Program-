/**
 * 抽卡服务：纯 TypeScript，无任何运行时依赖、无 wx API，可在 Node 中直接测试。
 * 抽卡常量：稀有度概率、保底、快速重抽与五连张数；数值已锁定。
 */
import type { WordCard, Rarity } from '../models/word';

/** A3：稀有度基础概率（合计 1.00） */
export const RARITY_RATE: Record<Rarity, number> = {
  N: 0.52,
  R: 0.3,
  SR: 0.14,
  SSR: 0.04,
};

/** A4：保底。sinceXR 达到阈值时下一次必出对应稀有度 */
export const PITY = {
  r: 5,
  sr: 25,
  ssr: 80,
};

/** A6：重复卡 60% 保留 / 40% 重抽；已掌握卡权重降为 0.3 */
export const DUPLICATE = {
  keepRate: 0.6,
  rerollRate: 0.4,
  maxReroll: 3,
  masteredWeight: 0.3,
};

/** A11：五连抽 = 一次 5 张 */
export const FIVE_DRAW_COUNT = 5;

export const RARITY_ORDER: Rarity[] = ['N', 'R', 'SR', 'SSR'];

export interface GachaState {
  sinceR: number;
  sinceSR: number;
  sinceSSR: number;
  total: number;
}

export function createGachaState(): GachaState {
  return { sinceR: 0, sinceSR: 0, sinceSSR: 0, total: 0 };
}

export type RandomFn = () => number;

/**
 * 掷一次稀有度。先判保底，再判基础概率；命中后把对应计数器清零。
 * 计数器在函数内自增，因此同一 state 连续调用即可复现保底行为。
 */
export function rollRarity(state: GachaState, random: RandomFn = Math.random): Rarity {
  state.sinceR += 1;
  state.sinceSR += 1;
  state.sinceSSR += 1;

  if (state.sinceSSR >= PITY.ssr) {
    state.sinceSSR = 0;
    state.sinceSR = 0;
    state.sinceR = 0;
    return 'SSR';
  }
  if (state.sinceSR >= PITY.sr) {
    state.sinceSR = 0;
    state.sinceR = 0;
    return 'SR';
  }
  if (state.sinceR >= PITY.r) {
    state.sinceR = 0;
    return 'R';
  }

  const r = random();
  let acc = 0;
  let result: Rarity = 'N';
  for (const rarity of RARITY_ORDER) {
    acc += RARITY_RATE[rarity];
    if (r < acc) {
      result = rarity;
      break;
    }
  }
  if (result === 'SSR') {
    state.sinceSSR = 0;
    state.sinceSR = 0;
    state.sinceR = 0;
  } else if (result === 'SR') {
    state.sinceSR = 0;
    state.sinceR = 0;
  } else if (result === 'R') {
    state.sinceR = 0;
  }
  return result;
}

/** 已掌握（mastery >= 2）的卡权重降为 0.3 */
export function weightOf(mastery: number): number {
  return mastery >= 2 ? DUPLICATE.masteredWeight : 1;
}

/** 从指定稀有度池中按权重抽一张，排除本批已抽中的 id */
export function pickWord(
  pool: WordCard[],
  rarity: Rarity,
  exclude: Set<string>,
  masteryOf: (id: string) => number,
  random: RandomFn = Math.random,
): WordCard | null {
  const candidates = pool.filter((w) => w.rarity === rarity && !exclude.has(w.id));
  if (!candidates.length) return null;
  let total = 0;
  for (const w of candidates) total += weightOf(masteryOf(w.id));
  if (total <= 0) return candidates[0];
  let r = random() * total;
  for (const w of candidates) {
    r -= weightOf(masteryOf(w.id));
    if (r <= 0) return w;
  }
  return candidates[candidates.length - 1];
}

export interface DrawDeps {
  pool: WordCard[];
  state: GachaState;
  owned: Set<string>;
  masteryOf: (id: string) => number;
  random?: RandomFn;
}

function pickAny(pool: WordCard[], exclude: Set<string>, masteryOf: (id: string) => number, random: RandomFn): WordCard {
  const rest = pool.filter((w) => !exclude.has(w.id));
  const list = rest.length ? rest : pool;
  let total = 0;
  for (const w of list) total += weightOf(masteryOf(w.id));
  let r = random() * total;
  for (const w of list) {
    r -= weightOf(masteryOf(w.id));
    if (r <= 0) return w;
  }
  return list[list.length - 1];
}

function pickAtLeastR(pool: WordCard[], exclude: Set<string>, masteryOf: (id: string) => number, random: RandomFn): WordCard | null {
  const better = pool.filter((w) => w.rarity !== 'N');
  if (!better.length) return null;
  const free = better.filter((w) => !exclude.has(w.id));
  const list = free.length ? free : better;
  let total = 0;
  for (const w of list) total += weightOf(masteryOf(w.id));
  let r = random() * total;
  for (const w of list) {
    r -= weightOf(masteryOf(w.id));
    if (r <= 0) return w;
  }
  return list[list.length - 1];
}

/**
 * 抽 count 张。
 * - 五连（count >= 5）保证至少 1 张 R 及以上（A4）
 * - 同一批按 id 不重复（A6）
 * - 已拥有卡 40% 重抽，最多 3 次（A6）
 */
export function drawCards(count: number, deps: DrawDeps): WordCard[] {
  const random = deps.random || Math.random;
  const out: WordCard[] = [];
  const batch = new Set<string>();

  for (let i = 0; i < count; i++) {
    let card: WordCard | null = null;
    let attempts = 0;
    while (attempts <= DUPLICATE.maxReroll) {
      // 重抽不应推进保底计数：每次尝试前快照，重抽时回滚
      const snapshot = { ...deps.state };
      const rarity = rollRarity(deps.state, random);
      card = pickWord(deps.pool, rarity, batch, deps.masteryOf, random);
      if (card && deps.owned.has(card.id) && random() < DUPLICATE.rerollRate && attempts < DUPLICATE.maxReroll) {
        deps.state.sinceR = snapshot.sinceR;
        deps.state.sinceSR = snapshot.sinceSR;
        deps.state.sinceSSR = snapshot.sinceSSR;
        attempts += 1;
        continue;
      }
      break;
    }
    if (!card) card = pickAny(deps.pool, batch, deps.masteryOf, random);
    batch.add(card.id);
    out.push(card);
  }

  if (count >= FIVE_DRAW_COUNT && !out.some((c) => c.rarity !== 'N')) {
    const replacement = pickAtLeastR(deps.pool, new Set(out.slice(0, -1).map((c) => c.id)), deps.masteryOf, random);
    if (replacement) out[out.length - 1] = replacement;
  }

  deps.state.total += count;
  return out;
}

/** 便于 UI 展示：本次结果中的最高稀有度 */
export function highestRarity(cards: WordCard[]): Rarity {
  let best: Rarity = 'N';
  for (const c of cards) {
    if (RARITY_ORDER.indexOf(c.rarity) > RARITY_ORDER.indexOf(best)) best = c.rarity;
  }
  return best;
}
