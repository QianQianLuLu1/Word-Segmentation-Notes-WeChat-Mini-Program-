/**
 * 资源自检状态机：纯逻辑，不依赖 wx / 网络 API，可在 Node 中测试。
 * 只描述「未下载 / 下载中 / 已就绪 / 失败」四态与按耗时估算的进度。
 */
export type ResourceState = 'idle' | 'loading' | 'ready' | 'failed';
export type ResourceKind = 'data' | 'audio';

export interface ResourceItem {
  key: string;
  kind: ResourceKind;
  pkg: string;
  shard: string;
  name: string;
  words: number;
  bytes: number;
  state: ResourceState;
  error: string;
  startedAt: number;
  finishedAt: number;
}

export interface ShardInfo {
  name: string;
  level: string;
  range: string;
  pkg: string;
  words: number;
  loaded: boolean;
}

export interface AudioInfo {
  pkg: string;
  words: number;
  bytes: number;
  ready: boolean;
}

export const RESOURCE_LABEL: Record<ResourceState, string> = {
  idle: '未下载',
  loading: '下载中',
  ready: '已就绪',
  failed: '失败',
};

export function resourceKey(kind: ResourceKind, pkg: string): string {
  return `${kind}:${pkg}`;
}

export function buildResources(shards: ShardInfo[], audio: AudioInfo[]): ResourceItem[] {
  const out: ResourceItem[] = [];
  for (const shard of shards) {
    out.push({
      key: resourceKey('data', shard.pkg),
      kind: 'data',
      pkg: shard.pkg,
      shard: shard.name,
      name: `${shard.level} · ${shard.range}`,
      words: shard.words,
      bytes: 0,
      state: shard.loaded ? 'ready' : 'idle',
      error: '',
      startedAt: 0,
      finishedAt: 0,
    });
  }
  for (const pkg of audio) {
    out.push({
      key: resourceKey('audio', pkg.pkg),
      kind: 'audio',
      pkg: pkg.pkg,
      shard: '',
      name: pkg.pkg === 'pkg-audio-a' ? '发音包 A' : pkg.pkg === 'pkg-audio-b' ? '发音包 B' : pkg.pkg,
      words: pkg.words,
      bytes: pkg.bytes,
      state: pkg.ready ? 'ready' : 'idle',
      error: '',
      startedAt: 0,
      finishedAt: 0,
    });
  }
  return out;
}

export function markLoading(item: ResourceItem, now: number): void {
  item.state = 'loading';
  item.error = '';
  item.startedAt = now;
  item.finishedAt = 0;
}

export function markReady(item: ResourceItem, now: number): void {
  item.state = 'ready';
  item.error = '';
  item.finishedAt = now;
}

export function markFailed(item: ResourceItem, error: string, now: number): void {
  item.state = 'failed';
  item.error = error || '未知错误';
  item.finishedAt = now;
}

/** 不确定进度：按已耗时渐近到 95%，就绪后 100%，失败显示 0 */
export function progressAt(item: ResourceItem, now: number): number {
  if (item.state === 'ready') return 100;
  if (item.state !== 'loading') return 0;
  const elapsed = Math.max(0, now - item.startedAt);
  return Math.min(95, Math.round(100 * (1 - Math.exp(-elapsed / 800))));
}

export interface ResourceSummary {
  total: number;
  ready: number;
  loading: number;
  failed: number;
  idle: number;
  percent: number;
  allReady: boolean;
}

export function summarize(items: ResourceItem[]): ResourceSummary {
  const out: ResourceSummary = {
    total: items.length,
    ready: 0,
    loading: 0,
    failed: 0,
    idle: 0,
    percent: 0,
    allReady: false,
  };
  for (const item of items) {
    if (item.state === 'ready') out.ready += 1;
    else if (item.state === 'loading') out.loading += 1;
    else if (item.state === 'failed') out.failed += 1;
    else out.idle += 1;
  }
  out.percent = out.total ? Math.round((out.ready / out.total) * 100) : 0;
  out.allReady = out.total > 0 && out.ready === out.total;
  return out;
}

export function formatBytes(bytes: number): string {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)}MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)}KB`;
  return `${n}B`;
}
