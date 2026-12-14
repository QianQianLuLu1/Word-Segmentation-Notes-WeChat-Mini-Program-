/**
 * Storage 封装：内存优先 + 节流落盘，避免每次答题都同步写盘阻塞 JS 线程。
 * 约 500ms 合并一次；页面 onHide 时调用 flushAll()。
 * 容量约定：单 key <= 1MB，总量 <= 10MB（方案 7.5）。
 */
import type { GachaState } from './gacha';
import { createGachaState } from './gacha';
import type { WordProgress } from '../models/progress';
import { normalizeProgress } from '../models/progress';

const KEY_META = 'dc:meta';
const KEY_GACHA = 'dc:gacha';
const KEY_PROGRESS = 'dc:progress';
const KEY_DRAW_INDEX = 'dc:draws';
const KEY_DRAW_PREFIX = 'dc:draw:';
const KEY_STATS = 'dc:stats';
const KEY_DAILY = 'dc:daily';
const KEY_WRONG = 'dc:wrong';

const memory: Record<string, any> = {};
const dirty: Record<string, any> = {};
let flushTimer: any = null;

function read(key: string, fallback: any): any {
  if (key in memory) return memory[key];
  try {
    const raw = (wx as any).getStorageSync(key);
    const value = raw === '' || raw === undefined || raw === null ? fallback : raw;
    memory[key] = value;
    return value;
  } catch (e) {
    return fallback;
  }
}

function write(key: string, value: any) {
  memory[key] = value;
  dirty[key] = value;
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flush();
  }, 500);
}

export function flush(): void {
  const keys = Object.keys(dirty);
  for (const key of keys) {
    try {
      (wx as any).setStorageSync(key, dirty[key]);
    } catch (e) {
      // 容量异常时丢弃本条，不阻塞动画
    }
    delete dirty[key];
  }
}

export function flushAll(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  flush();
}

export interface Meta {
  lowMotion?: boolean;
  audioEnabled?: boolean;
  lastDrawId?: string;
  launchedAt?: number;
  [key: string]: any;
}

export function loadMeta(): Meta {
  return read(KEY_META, {});
}

export function saveMeta(patch: Partial<Meta>): Meta {
  const next = { ...loadMeta(), ...patch };
  write(KEY_META, next);
  return next;
}

export function getGachaState(): GachaState {
  const raw = read(KEY_GACHA, null);
  if (!raw) return createGachaState();
  return {
    sinceR: Number(raw.sinceR) || 0,
    sinceSR: Number(raw.sinceSR) || 0,
    sinceSSR: Number(raw.sinceSSR) || 0,
    total: Number(raw.total) || 0,
  };
}

export function saveGachaState(state: GachaState): void {
  write(KEY_GACHA, state);
}

export function getProgressMap(): Record<string, WordProgress> {
  const map = read(KEY_PROGRESS, {});
  for (const id of Object.keys(map)) map[id] = normalizeProgress(map[id]);
  return map;
}

export function getProgress(id: string): WordProgress | null {
  const map = getProgressMap();
  return map[id] || null;
}

export function saveProgress(progress: WordProgress): void {
  const map = getProgressMap();
  map[progress.id] = progress;
  write(KEY_PROGRESS, map);
}

export function getMastery(id: string): number {
  const p = getProgress(id);
  return p ? p.mastery : 0;
}

export interface DrawRecord {
  drawId: string;
  at: number;
  mode: 'single' | 'five';
  ids: string[];
  fast?: boolean;
}

export function saveDraw(record: DrawRecord): void {
  write(KEY_DRAW_PREFIX + record.drawId, record);
  const index: string[] = read(KEY_DRAW_INDEX, []).filter((id: string) => id !== record.drawId);
  index.unshift(record.drawId);
  const keep = index.slice(0, 20);
  for (const id of index.slice(20)) {
    try {
      (wx as any).removeStorageSync(KEY_DRAW_PREFIX + id);
    } catch (e) {
      // ignore
    }
  }
  write(KEY_DRAW_INDEX, keep);
  saveMeta({ lastDrawId: record.drawId });
}

export function getDraw(drawId: string): DrawRecord | null {
  if (!drawId) return null;
  return read(KEY_DRAW_PREFIX + drawId, null);
}

export interface Stats {
  draws: number;
  learned: number;
  mastered: number;
  lastStudyAt: number;
  days: string[];
}

export function getStats(): Stats {
  return read(KEY_STATS, { draws: 0, learned: 0, mastered: 0, lastStudyAt: 0, days: [] });
}

export function saveStats(patch: Partial<Stats>): Stats {
  const next = { ...getStats(), ...patch };
  write(KEY_STATS, next);
  return next;
}

export function todayKey(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function markStudiedToday(): Stats {
  const stats = getStats();
  const key = todayKey();
  const days = stats.days.indexOf(key) >= 0 ? stats.days : stats.days.concat(key).slice(-30);
  return saveStats({ days, lastStudyAt: Date.now() });
}

export interface DailyCounts {
  date: string;
  basic: number;
  pro: number;
  master: number;
}

export function getDailyCounts(): DailyCounts {
  const key = todayKey();
  const raw = read(KEY_DAILY, null);
  if (!raw || raw.date !== key) {
    return { date: key, basic: 0, pro: 0, master: 0 };
  }
  return {
    date: key,
    basic: Number(raw.basic) || 0,
    pro: Number(raw.pro) || 0,
    master: Number(raw.master) || 0,
  };
}

export function dailyCount(mode: 'basic' | 'pro' | 'master'): number {
  return getDailyCounts()[mode];
}

export function bumpDaily(mode: 'basic' | 'pro' | 'master'): DailyCounts {
  const counts = getDailyCounts();
  counts[mode] += 1;
  write(KEY_DAILY, counts);
  return counts;
}

export type WrongKind = 'spelling' | 'sentence' | 'confusable' | 'dictation';

export interface WrongItem {
  id: string;
  word: string;
  kind: WrongKind;
  your: string;
  correct: string;
  at: number;
}

/** 错题本：最多保留 100 条，新的在前 */
export function pushWrong(item: WrongItem): void {
  const list: WrongItem[] = read(KEY_WRONG, []);
  const next = [item].concat(list.filter((w) => !(w.id === item.id && w.kind === item.kind))).slice(0, 100);
  write(KEY_WRONG, next);
}

export function getWrong(): WrongItem[] {
  return read(KEY_WRONG, []);
}

export function clearWrong(): void {
  write(KEY_WRONG, []);
}

export function clearAll(): void {
  const keys = Object.keys(memory).concat([KEY_META, KEY_GACHA, KEY_PROGRESS, KEY_DRAW_INDEX, KEY_STATS, KEY_DAILY, KEY_WRONG]);
  for (const key of keys) {
    delete memory[key];
    delete dirty[key];
  }
  try {
    (wx as any).clearStorageSync();
  } catch (e) {
    // ignore
  }
}
