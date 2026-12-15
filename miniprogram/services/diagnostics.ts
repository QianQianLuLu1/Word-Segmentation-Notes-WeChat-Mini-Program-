/**
 * 诊断报告：纯格式化逻辑，不直接调用 wx，便于 Node 测试。
 * 页面负责读取系统信息、存储占用与覆盖率后传入。
 */
import type { FpsStats } from '../engine/fps';

export interface DeviceInfo {
  sdkVersion: string;
  system: string;
  model: string;
  platform: string;
  benchmarkLevel: number;
  windowWidth: number;
  windowHeight: number;
  pixelRatio: number;
  appVersion: string;
}

export interface StorageUsage {
  keys: number;
  currentSizeKB: number;
  limitSizeKB: number;
}

export interface CoverageInfo {
  seed: number;
  shards: number;
  shardReady: number;
  audioWords: number;
  audioPkgs: number;
  audioReady: number;
  voice: string;
}

export interface ResourceLine {
  name: string;
  state: string;
  error?: string;
}

export interface DiagnosticsInput {
  time: string;
  device: DeviceInfo;
  storage: StorageUsage;
  coverage: CoverageInfo;
  resources: ResourceLine[];
  fps: FpsStats | null;
  draws: number;
}

/** 配额阈值：≥80% 提示清理，≥95% 视为接近上限 */
export const QUOTA_WARN_PERCENT = 80;
export const QUOTA_DANGER_PERCENT = 95;

export type QuotaLevel = 'ok' | 'warn' | 'danger';

export interface QuotaStatus {
  level: QuotaLevel;
  percent: number;
  text: string;
}

/** 存储配额预警：纯计算，便于 Node 测试；limit 缺失时不做任何提示 */
export function quotaStatus(currentSizeKB: number, limitSizeKB: number): QuotaStatus {
  const current = Number(currentSizeKB) || 0;
  const limit = Number(limitSizeKB) || 0;
  if (limit <= 0) return { level: 'ok', percent: 0, text: '' };
  const percent = Math.floor((current / limit) * 100);
  if (percent >= QUOTA_DANGER_PERCENT) {
    return {
      level: 'danger',
      percent,
      text: `存储已用 ${percent}%，接近上限，请立即清理。可先清空错题本与每日计数，不影响图鉴、收藏与设置。`,
    };
  }
  if (percent >= QUOTA_WARN_PERCENT) {
    return {
      level: 'warn',
      percent,
      text: `存储已用 ${percent}%，建议清理。可先清空错题本与每日计数，不影响图鉴、收藏与设置。`,
    };
  }
  return { level: 'ok', percent, text: '' };
}

function pad(value: string | number, fallback = '未知'): string {
  const text = String(value === undefined || value === null ? '' : value).trim();
  return text || fallback;
}

export function formatReport(input: DiagnosticsInput): string {
  const d = input.device;
  const s = input.storage;
  const c = input.coverage;
  const lines = [
    '拆词记 · 诊断报告',
    `时间：${pad(input.time)}`,
    `版本：${pad(d.appVersion)} · 基础库 ${pad(d.sdkVersion)}`,
    `系统：${pad(d.system)} · 机型 ${pad(d.model)}`,
    `平台：${pad(d.platform)} · benchmark ${Number(d.benchmarkLevel) || 0}`,
    `屏幕：${Number(d.windowWidth) || 0}×${Number(d.windowHeight) || 0} @${Number(d.pixelRatio) || 1}x`,
    '',
    `种子卡：${c.seed} 张（主包内置）`,
    `数据分片：${c.shardReady} / ${c.shards} 已就绪`,
    `发音覆盖：${c.audioWords} 词 · ${c.audioReady} / ${c.audioPkgs} 个音频分包就绪`,
    `发音 voice：${pad(c.voice)}`,
    `累计抽卡：${input.draws} 次`,
    '',
    `存储：${s.currentSizeKB}KB / ${s.limitSizeKB}KB · ${s.keys} 个 key`,
    '',
    '资源状态：',
  ];
  for (const item of input.resources) {
    const suffix = item.error ? `（${item.error}）` : '';
    lines.push(`- ${item.name}：${item.state}${suffix}`);
  }
  lines.push('');
  if (input.fps) {
    lines.push(
      `帧率自测：${input.fps.fps} fps · ${input.fps.frames} 帧 / ${input.fps.durationMs}ms · 平均 ${input.fps.avgFrameMs}ms · 最差 ${input.fps.worstFrameMs}ms`,
    );
  } else {
    lines.push('帧率自测：未运行');
  }
  return lines.join('\n');
}
