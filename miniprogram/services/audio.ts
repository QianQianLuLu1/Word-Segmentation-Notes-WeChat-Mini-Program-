/**
 * 发音播放：主包只有 manifest，音频文件在 pkg-audio-a / pkg-audio-b 两个分包里。
 * 播放前先 require.async 一个 marker 模块，确保分包已下载；失败返回明确原因，不静默失败。
 */
import { AUDIO_MANIFEST, AUDIO_VOICE } from '../data/audio-manifest';
import { loadMeta } from './storage';

export type PlayResult = 'ok' | 'no-audio' | 'pkg-failed' | 'play-failed';

export interface AudioEntry {
  pkg: string;
  path: string;
  dur: number;
  bytes: number;
}

const PKG_LOADERS: Record<string, () => Promise<any>> = {
  'pkg-audio-a': () => require.async('../pkg-audio-a/marker.js'),
  'pkg-audio-b': () => require.async('../pkg-audio-b/marker.js'),
};

const pkgReady = new Set<string>();
let ctx: any = null;
let currentId = '';
/** 当前这次播放的错误回调；播放结束/停止后清空，避免回调落到已卸载的页面 */
let errorHandler: ((reason: string) => void) | null = null;
let audioOptionApplied = false;

/** obeyMuteSwitch 自 2.3.0 起在 InnerAudioContext 上不再生效，需用 wx.setInnerAudioOption 统一设置 */
function applyAudioOption(api: any): void {
  if (audioOptionApplied) return;
  audioOptionApplied = true;
  if (typeof api.setInnerAudioOption !== 'function') return;
  try {
    api.setInnerAudioOption({ obeyMuteSwitch: false });
  } catch (err) {
    // 低版本或不支持时保持系统默认
  }
}

export function hasAudio(id: string): boolean {
  return !!AUDIO_MANIFEST[id];
}

export function audioEntry(id: string): AudioEntry | null {
  return AUDIO_MANIFEST[id] || null;
}

export function audioCoverage(): { words: number; voice: string } {
  return { words: Object.keys(AUDIO_MANIFEST).length, voice: AUDIO_VOICE.name };
}

export interface AudioPackageInfo {
  pkg: string;
  words: number;
  bytes: number;
  ready: boolean;
}

/** 音频分包清单（资源自检页与诊断用） */
export function audioPackages(): AudioPackageInfo[] {
  const map = new Map<string, { words: number; bytes: number }>();
  for (const id in AUDIO_MANIFEST) {
    if (!Object.prototype.hasOwnProperty.call(AUDIO_MANIFEST, id)) continue;
    const entry = AUDIO_MANIFEST[id];
    const item = map.get(entry.pkg) || { words: 0, bytes: 0 };
    item.words += 1;
    item.bytes += entry.bytes;
    map.set(entry.pkg, item);
  }
  const out: AudioPackageInfo[] = [];
  map.forEach((value, pkg) => out.push({ pkg, words: value.words, bytes: value.bytes, ready: pkgReady.has(pkg) }));
  out.sort((a, b) => a.pkg.localeCompare(b.pkg));
  return out;
}

export function isPackageReady(pkg: string): boolean {
  return pkgReady.has(pkg);
}

/** 资源自检页显式触发音频分包下载；失败抛错以展示具体原因。显式下载给 15 秒超时 */
export async function warmPackage(pkg: string): Promise<void> {
  const ok = await ensurePkg(pkg, 15000);
  if (!ok) throw new Error('音频分包未下载完成：' + pkg);
}

export function isAutoAudioOn(): boolean {
  return !!loadMeta().audioEnabled;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      reject(new Error('音频分包加载超时'));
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

async function ensurePkg(pkg: string, timeoutMs = 3000): Promise<boolean> {
  if (pkgReady.has(pkg)) return true;
  const loader = PKG_LOADERS[pkg];
  if (!loader) return false;
  try {
    await withTimeout(loader(), timeoutMs);
    pkgReady.add(pkg);
    return true;
  } catch (err) {
    return false;
  }
}

function ensureCtx(): any {
  if (ctx) return ctx;
  const api: any = wx as any;
  ctx = api.createInnerAudioContext({ useWebAudioImplement: false });
  applyAudioOption(api);
  // 监听只注册一次：错误/结束事件分发给当前播放的回调
  ctx.onError(() => {
    const handler = errorHandler;
    currentId = '';
    errorHandler = null;
    if (handler) handler('音频解码失败');
  });
  ctx.onEnded(() => {
    currentId = '';
    errorHandler = null;
  });
  return ctx;
}

/** 播放单词发音。调用方根据返回值展示提示。 */
export async function playWord(id: string, onError?: (reason: string) => void): Promise<PlayResult> {
  const entry = AUDIO_MANIFEST[id];
  if (!entry) return 'no-audio';
  const okPkg = await ensurePkg(entry.pkg);
  if (!okPkg) {
    if (onError) onError('音频分包未下载完成');
    return 'pkg-failed';
  }
  try {
    const player = ensureCtx();
    stopWord();
    errorHandler = onError || null;
    player.src = `/${entry.pkg}/${entry.path}`;
    player.play();
    currentId = id;
    return 'ok';
  } catch (err) {
    errorHandler = null;
    if (onError) onError('音频播放失败');
    return 'play-failed';
  }
}

/** 卡片/学习页在自动发音开启时调用 */
export function autoPlay(id: string, onError?: (reason: string) => void): void {
  if (!isAutoAudioOn()) return;
  playWord(id, onError);
}

export function stopWord(): void {
  currentId = '';
  errorHandler = null;
  if (ctx) {
    try {
      ctx.stop();
    } catch (err) {
      // 忽略停止失败
    }
  }
}

export function currentAudioId(): string {
  return currentId;
}

export function destroyAudio(): void {
  stopWord();
  errorHandler = null;
  if (ctx) {
    try {
      ctx.destroy();
    } catch (err) {
      // ignore
    }
    ctx = null;
  }
}
