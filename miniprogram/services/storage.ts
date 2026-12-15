/**
 * Storage 封装：内存优先 + 节流落盘，避免每次答题都同步写盘阻塞 JS 线程。
 * 约 500ms 合并一次；页面 onHide 时调用 flushAll()。
 * 容量约定：单 key <= 1MB，总量 <= 10MB。
 */
import type { GachaState } from './gacha';
import { createGachaState } from './gacha';
import type { WordProgress } from '../models/progress';
import { normalizeProgress } from '../models/progress';

const KEY_META = 'dc:meta';
const KEY_GACHA = 'dc:gacha';
/** 旧版单 key：全量 6,661 词约 2.2MB，超过单 key 1MB 上限，已按首字母拆分 */
const KEY_PROGRESS = 'dc:progress';
/** 新版：dc:progress:<首字母>，把写入体积摊到 26 个桶里 */
const KEY_PROGRESS_PREFIX = 'dc:progress:';
/** 分桶迁移标记：写入 2 表示已完成，旧数据不会再被读回 */
const KEY_PROGRESS_VERSION = 'dc:progress-v2';
const PROGRESS_BUCKETS = 'abcdefghijklmnopqrstuvwxyz_'.split('');
const KEY_DRAW_INDEX = 'dc:draws';
const KEY_DRAW_PREFIX = 'dc:draw:';
const KEY_STATS = 'dc:stats';
const KEY_DAILY = 'dc:daily';
const KEY_WRONG = 'dc:wrong';

const memory: Record<string, any> = {};
const dirty: Record<string, any> = {};
/** 写失败的 key：本次运行内不再重试，避免每次答题都触发一次失败的同步写而卡住动画 */
const blocked = new Set<string>();
let warnedStorage = false;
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
    const value = dirty[key];
    delete dirty[key];
    if (blocked.has(key)) continue;
    try {
      (wx as any).setStorageSync(key, value);
    } catch (err) {
      // 单 key 上限 1MB、总量上限 10MB，超出时 setStorageSync 抛错；
      // 标记跳过后续重试（内存态仍在，本会话可继续用），并显式告警而不是静默丢弃。
      blocked.add(key);
      if (!warnedStorage) {
        warnedStorage = true;
        console.warn('[storage] 写入失败（可能超出 1MB / 10MB 配额），已跳过该 key：' + key);
      }
    }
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

/** 进度分桶键：按词首字母（id 形如 cet4:abruptly，取冒号后首字母） */
function progressBucketKey(id: string): string {
  const text = String(id || '');
  const at = text.indexOf(':');
  const tail = at >= 0 ? text.slice(at + 1) : text;
  const head = tail.charAt(0).toLowerCase();
  return KEY_PROGRESS_PREFIX + (/[a-z]/.test(head) ? head : '_');
}

/**
 * 旧版单 key 迁移到分桶。只做一次；失败时保留旧 key，下次启动重试。
 * 已有分桶数据优先（视为更新），旧 key 的数据只补齐缺口。
 */
function migrateProgress(): void {
  if (read(KEY_PROGRESS_VERSION, 0) === 2) return;
  let legacy: any = null;
  try {
    legacy = (wx as any).getStorageSync(KEY_PROGRESS);
  } catch (e) {
    legacy = null;
  }
  const groups: Record<string, Record<string, WordProgress>> = {};
  if (legacy && typeof legacy === 'object') {
    for (const id of Object.keys(legacy)) {
      const key = progressBucketKey(id);
      if (!groups[key]) groups[key] = {};
      groups[key][id] = legacy[id];
    }
  }
  try {
    for (const key of Object.keys(groups)) {
      const existing = read(key, null) || {};
      // 旧数据只补齐，不覆盖已有分桶里的同 id 记录
      const merged: Record<string, WordProgress> = { ...groups[key], ...existing };
      (wx as any).setStorageSync(key, merged);
      memory[key] = merged;
      delete dirty[key];
    }
    if (legacy && typeof legacy === 'object') (wx as any).removeStorageSync(KEY_PROGRESS);
    delete memory[KEY_PROGRESS];
    delete dirty[KEY_PROGRESS];
    (wx as any).setStorageSync(KEY_PROGRESS_VERSION, 2);
    memory[KEY_PROGRESS_VERSION] = 2;
  } catch (e) {
    // 迁移写到一半失败：旧 key 仍在，下次启动会重试
  }
}

export function getProgressMap(): Record<string, WordProgress> {
  migrateProgress();
  const map: Record<string, WordProgress> = {};
  for (const bucket of PROGRESS_BUCKETS) {
    const part = read(KEY_PROGRESS_PREFIX + bucket, null);
    if (!part) continue;
    for (const id of Object.keys(part)) map[id] = normalizeProgress(part[id]);
  }
  return map;
}

export function getProgress(id: string): WordProgress | null {
  migrateProgress();
  const part = read(progressBucketKey(id), null);
  const raw = part ? part[id] : null;
  return raw ? normalizeProgress(raw) : null;
}

export function saveProgress(progress: WordProgress): void {
  migrateProgress();
  const key = progressBucketKey(progress.id);
  const part = read(key, null) || {};
  part[progress.id] = progress;
  write(key, part);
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

/** 立即从内存与本地存储移除单个 key，并解除写失败标记（清理入口专用，绕过节流写） */
function drop(key: string): void {
  delete memory[key];
  delete dirty[key];
  blocked.delete(key);
  try {
    (wx as any).removeStorageSync(key);
  } catch (e) {
    // ignore
  }
}

/** 清空每日计数：只删除 dc:daily，不影响学习进度、错题本、图鉴收藏与设置 */
export function clearDaily(): void {
  drop(KEY_DAILY);
}

/**
 * 清空学习进度：删除 26 个 dc:progress:<首字母> 分桶与旧版 dc:progress。
 * 保留 dc:gacha（图鉴/收藏）、dc:meta（设置）、dc:stats（抽卡统计与学习天数）、dc:wrong（错题本），
 * 并保留 dc:progress-v2 迁移标记，避免旧数据被重新读回。
 */
export function clearProgress(): void {
  for (const bucket of PROGRESS_BUCKETS) drop(KEY_PROGRESS_PREFIX + bucket);
  drop(KEY_PROGRESS);
}

export function clearAll(): void {
  const keys = Object.keys(memory).concat([
    KEY_META,
    KEY_GACHA,
    KEY_PROGRESS,
    KEY_PROGRESS_VERSION,
    ...PROGRESS_BUCKETS.map((b) => KEY_PROGRESS_PREFIX + b),
    KEY_DRAW_INDEX,
    KEY_STATS,
    KEY_DAILY,
    KEY_WRONG,
  ]);
  for (const key of keys) {
    delete memory[key];
    delete dirty[key];
  }
  blocked.clear();
  warnedStorage = false;
  try {
    (wx as any).clearStorageSync();
  } catch (e) {
    // ignore
  }
}
