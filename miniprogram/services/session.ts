/**
 * 练习队列：纯 TS、可在 Node 中测试。
 * 规则：到期优先（nextDueAt 升序），未学过（无进度）排在到期词之后、按字母序稳定排序。
 */
import type { WordCard } from '../models/word';
import type { WordProgress } from '../models/progress';
import type { StudyMode } from './study';

export function pickQueue(
  mode: StudyMode,
  need: number,
  now: number,
  progress: Record<string, WordProgress>,
  pool: WordCard[],
  exclude?: string[],
): string[] {
  const skip = new Set(exclude || []);
  const rows = pool
    .filter((c) => !skip.has(c.id))
    .map((c) => {
      const p = progress[c.id];
      const due = p ? p.nextDueAt || 0 : Number.MAX_SAFE_INTEGER;
      return { id: c.id, word: c.word, due, studied: !!p };
    });
  rows.sort((a, b) => {
    if (a.due !== b.due) return a.due - b.due;
    // 未学过的按字母序，保证可复现
    if (a.studied !== b.studied) return a.studied ? -1 : 1;
    return a.word < b.word ? -1 : a.word > b.word ? 1 : 0;
  });
  const dueRows = rows.filter((r) => r.studied && r.due <= now);
  const rest = rows.filter((r) => !(r.studied && r.due <= now));
  return dueRows.concat(rest).slice(0, Math.max(1, need)).map((r) => r.id);
}

/** 线性同余 + Fisher-Yates，给定种子可复现 */
export function shuffleSeeded<T>(list: T[], seed: number): T[] {
  const arr = list.slice();
  let s = (seed >>> 0) || 1;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = arr[i];
    arr[i] = arr[j];
    arr[j] = t;
  }
  return arr;
}

/** 以“当天”为种子，保证同一天题目顺序稳定 */
export function daySeed(now: number): number {
  const d = new Date(now);
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}
