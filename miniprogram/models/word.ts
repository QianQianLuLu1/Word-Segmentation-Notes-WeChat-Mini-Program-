export type Level = 'CET4' | 'CET6' | 'MIXED';
export type Rarity = 'N' | 'R' | 'SR' | 'SSR';

/** 运行时单词卡模型（与 data/word-card.schema.json 对应） */
export interface WordCard {
  id: string;
  word: string;
  phonetic: string;
  pos: string;
  zh: string;
  example: string;
  level: Level;
  /** 难度分 0-100，越高越难；稀有度由难度分分位切分得到 */
  difficulty: number;
  rarity: Rarity;
}

/**
 * 紧凑分片格式：字段名只出现一次，单词以元组数组存放。
 * 相比完整对象可省约 40% 体积。
 */
export interface CompactShard {
  v: number;
  level: Level;
  shard: string;
  fields: string[];
  pos: string[];
  rarity: string[];
  words: Array<Array<string | number>>;
}

const LEVELS: Level[] = ['CET4', 'CET6', 'MIXED'];

/** 把紧凑分片解码为运行时卡片数组 */
export function decodeShard(shard: CompactShard): WordCard[] {
  const at = (key: string) => shard.fields.indexOf(key);
  const iW = at('w');
  const iP = at('p');
  const iPs = at('ps');
  const iZh = at('zh');
  const iEx = at('ex');
  const iDiff = at('diff');
  const iR = at('r');
  const iLv = at('lv');

  return shard.words.map((row) => {
    const level = iLv >= 0 ? LEVELS[Number(row[iLv])] || shard.level : shard.level;
    const word = String(row[iW]);
    return {
      id: `${String(level).toLowerCase()}:${word}`,
      word,
      phonetic: String(row[iP]),
      pos: shard.pos[Number(row[iPs])] || '',
      zh: String(row[iZh]),
      example: String(row[iEx]),
      level,
      difficulty: Number(row[iDiff]),
      rarity: (shard.rarity[Number(row[iR])] || 'N') as Rarity,
    };
  });
}
