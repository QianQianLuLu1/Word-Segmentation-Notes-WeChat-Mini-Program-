/**
 * 数据访问层：主包只带索引 + 300 张种子卡，完整词条按分片懒加载。
 *
 * - indexPool() 返回「轻量卡」（只有 id / word / level / rarity），供抽卡服务使用；
 * - seedPool() 返回主包内置的 300 张完整卡，分片未就绪时兜底；
 * - loadCardsByIds() 严格按分片加载，失败抛错；cardById() 会回退种子卡；
 * - 三态：full（完整分片）/ seed（主包种子）/ missing（当前不可用）。
 *
 * 运行期不读取 data-source/，也不发起任何网络请求。
 */
import { SHARDS, TOTAL_WORDS, shardNameOf } from '../data/index';
import { SEED_SHARD } from '../data/seed';
import { decodeShard } from '../models/word';
import type { Level, Rarity, WordCard } from '../models/word';

const CODE_MAP: Record<string, Rarity> = { n: 'N', r: 'R', s: 'SR', x: 'SSR' };

/** 主包种子卡：按词频前 300 词生成，分片未就绪时兜底 */
export const SEED_CARDS: WordCard[] = decodeShard(SEED_SHARD);
export const SEED_COUNT = SEED_CARDS.length;
const seedById = new Map<string, WordCard>();
for (const card of SEED_CARDS) seedById.set(card.id, card);

export type CardSource = 'full' | 'seed' | 'missing';

/** 每个分片一个静态 require.async，便于基础库做静态分析 */
const LOADERS: Record<string, () => Promise<any>> = {
  'cet4-a-c': () => require.async('../pkg-data-cet4-a-c/shards/cet4-a-c.js'),
  'cet4-d-l': () => require.async('../pkg-data-cet4-d-l/shards/cet4-d-l.js'),
  'cet4-m-r': () => require.async('../pkg-data-cet4-m-r/shards/cet4-m-r.js'),
  'cet4-s-z': () => require.async('../pkg-data-cet4-s-z/shards/cet4-s-z.js'),
  'cet6-a-f': () => require.async('../pkg-data-cet6-a-f/shards/cet6-a-f.js'),
  'cet6-g-p': () => require.async('../pkg-data-cet6-g-p/shards/cet6-g-p.js'),
  'cet6-q-z': () => require.async('../pkg-data-cet6-q-z/shards/cet6-q-z.js'),
};

const shardCache = new Map<string, WordCard[]>();
const cardCache = new Map<string, WordCard>();
/** 同一分片的 require.async 只跑一次：多页面同时取词时复用同一个在途任务 */
const inflight = new Map<string, Promise<WordCard[]>>();
let litePool: WordCard[] | null = null;

/** 分包加载超时：离线且 require.async 不返回时，尽快回退种子卡 */
const LOAD_TIMEOUT = 3000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      reject(new Error('词库分包加载超时'));
    }, ms);
    promise.then(
      (value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export function getShardNames(): string[] {
  return SHARDS.map((s) => s.name);
}

export function shardList() {
  return SHARDS.map((s) => ({
    name: s.name,
    level: s.level,
    range: s.range,
    pkg: s.pkg,
    words: s.words,
    rarity: s.rarity,
    seed: seedCardsByShard(s.name).length,
    loaded: shardCache.has(s.name),
  }));
}

export function isShardLoaded(name: string): boolean {
  return shardCache.has(name);
}

export const DATA_STATUS = {
  source: 'KyleBing/english-vocabulary (BSD-3) + ECDICT (MIT)',
  wordCount: TOTAL_WORDS,
  fullWordCount: TOTAL_WORDS,
  seedCount: SEED_COUNT,
  shards: SHARDS.length,
  cet4: SHARDS.filter((s) => s.level === 'CET4').reduce((n, s) => n + s.words, 0),
  cet6: SHARDS.filter((s) => s.level === 'CET6').reduce((n, s) => n + s.words, 0),
};

/** 轻量卡池：只有抽卡需要的字段，避免首屏解码 6,600 条完整卡 */
export function indexPool(): WordCard[] {
  if (litePool) return litePool;
  const pool: WordCard[] = [];
  for (const shard of SHARDS) {
    const level = shard.level as Level;
    const words = shard.list.split('\n');
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      if (!word) continue;
      pool.push({
        id: `${String(level).toLowerCase()}:${word}`,
        word,
        phonetic: '',
        pos: '',
        zh: '',
        example: '',
        level,
        difficulty: 0,
        rarity: CODE_MAP[shard.codes.charAt(i)] || 'N',
      });
    }
  }
  litePool = pool;
  return pool;
}

export function indexCount(): number {
  return TOTAL_WORDS;
}

/** 主包种子池（300 张完整卡）；抽卡/学习在分片未就绪时使用 */
export function seedPool(): WordCard[] {
  return SEED_CARDS.slice();
}

export function seedCard(id: string): WordCard | null {
  return seedById.get(id) || null;
}

/** 三态：完整分片 / 主包种子 / 当前不可用 */
export function cardSourceOf(id: string): CardSource {
  if (cardCache.has(id)) return 'full';
  if (seedById.has(id)) return 'seed';
  return 'missing';
}

/** 种子卡按分片归属（图鉴在分片未就绪时展示） */
export function seedCardsByShard(name: string): WordCard[] {
  return SEED_CARDS.filter((card) => shardNameOf(card.id) === name);
}

/** 尚未被完整分片覆盖的种子卡：分片加载后同 id 合并，这里自动减少 */
export function pendingSeedCards(): WordCard[] {
  return SEED_CARDS.filter((card) => !cardCache.has(card.id));
}

export function seedRarityStats(): Record<Rarity, number> {
  const out: Record<Rarity, number> = { N: 0, R: 0, SR: 0, SSR: 0 };
  for (const card of SEED_CARDS) out[card.rarity] += 1;
  return out;
}

/**
 * 合并多组卡片：按 id 去重，后出现的来源覆盖先出现的（完整分片覆盖种子卡），
 * 但保持首次出现的顺序，避免同一 id 出现两张。
 */
export function mergeCards(...lists: WordCard[][]): WordCard[] {
  const order: string[] = [];
  const byId = new Map<string, WordCard>();
  for (const list of lists) {
    for (const card of list) {
      if (!byId.has(card.id)) order.push(card.id);
      byId.set(card.id, card);
    }
  }
  return order.map((id) => byId.get(id) as WordCard);
}

function moduleShard(mod: any): any {
  return (mod && (mod.SHARD || (mod.default && mod.default.SHARD) || mod.default)) || null;
}

/** 真正执行一次分包加载并写缓存（不做超时，由调用方按需加超时） */
function loadShardModule(name: string): Promise<WordCard[]> {
  const cached = shardCache.get(name);
  if (cached) return Promise.resolve(cached);
  const running = inflight.get(name);
  if (running) return running;
  const loader = LOADERS[name];
  if (!loader) return Promise.reject(new Error('未登记的分片: ' + name));
  const job = loader()
    .then((mod) => {
      const raw = moduleShard(mod);
      if (!raw || !raw.words) throw new Error('分片数据为空: ' + name);
      const cards = decodeShard(raw);
      shardCache.set(name, cards);
      for (const card of cards) cardCache.set(card.id, card);
      return cards;
    })
    .catch((err) => {
      shardCache.delete(name);
      throw err instanceof Error ? err : new Error('分片加载失败: ' + name);
    });
  inflight.set(name, job);
  job.then(
    () => inflight.delete(name),
    () => inflight.delete(name),
  );
  return job;
}

/** 加载单个分片（带缓存）。失败抛错，由调用方兜底。超时按调用方给的时长单独计。 */
export function loadShard(name: string, timeoutMs = LOAD_TIMEOUT): Promise<WordCard[]> {
  let job: Promise<WordCard[]>;
  try {
    job = loadShardModule(name);
  } catch (err) {
    // 低版本基础库没有 require.async 时会同步抛错，这里转成 rejected Promise，
    // 保证调用方的 .catch / try-await 一定能兜住
    job = Promise.reject(err instanceof Error ? err : new Error('分片加载失败: ' + name));
  }
  return withTimeout(job, timeoutMs);
}

/** 按 id 批量加载，自动按分片分组并发；任一失败则整体失败 */
export function loadCardsByIds(ids: string[]): Promise<WordCard[]> {
  const byShard = new Map<string, string[]>();
  for (const id of ids) {
    if (cardCache.has(id)) continue;
    const name = shardNameOf(id);
    if (!name) continue;
    const list = byShard.get(name) || [];
    list.push(id);
    byShard.set(name, list);
  }
  const jobs: Array<Promise<WordCard[]>> = [];
  byShard.forEach((_list, name) => jobs.push(loadShard(name)));
  return withTimeout(Promise.all(jobs), LOAD_TIMEOUT).then(() => {
    const out: WordCard[] = [];
    for (const id of ids) {
      const card = cardCache.get(id);
      if (card) out.push(card);
    }
    if (out.length !== ids.length) {
      throw new Error('部分词条未找到（' + (ids.length - out.length) + ' 条）');
    }
    return out;
  });
}

export function cardById(id: string): Promise<WordCard | null> {
  const cached = cardCache.get(id);
  if (cached) return Promise.resolve(cached);
  return loadCardsByIds([id])
    .then((list) => list[0] || seedById.get(id) || null)
    .catch((err) => {
      // 分片未就绪时回退主包种子卡；种子也没有则继续抛错，由页面兜底
      const seed = seedById.get(id);
      if (seed) return seed;
      throw err;
    });
}

/**
 * 按 id 取卡：优先完整分片，失败时用种子卡补齐；任一 id 既不在已加载分片、
 * 也不在种子池中则抛错，避免把缺失词条当成成功。
 */
export function resolveCards(ids: string[]): Promise<WordCard[]> {
  return loadCardsByIds(ids).catch(() => {
    const out: WordCard[] = [];
    const missing: string[] = [];
    for (const id of ids) {
      const card = cardCache.get(id) || seedById.get(id);
      if (card) out.push(card);
      else missing.push(id);
    }
    if (missing.length) {
      throw new Error(`部分词条不可用（${missing.length} 条），且不在离线种子卡中`);
    }
    return out;
  });
}

export function shardCards(name: string): Promise<WordCard[]> {
  return loadShard(name);
}

/** 已加载分片里按稀有度过滤（图鉴筛选用，未加载分片不参与） */
export function loadedCards(): WordCard[] {
  const out: WordCard[] = [];
  shardCache.forEach((list) => out.push.apply(out, list));
  return out;
}
