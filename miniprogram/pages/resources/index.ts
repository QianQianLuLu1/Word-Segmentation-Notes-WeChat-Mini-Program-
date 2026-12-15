/**
 * 资源自检与诊断页（主包）。
 * - 逐项 require.async 7 个数据分片 + 2 个音频分包，展示四态与按耗时估算的进度；
 * - 不调用任何网络 API，下载由微信分包机制完成；
 * - 3 秒 Canvas 帧率自测仅在页面可见时运行；
 * - 一键复制诊断报告，便于真机反馈。
 */
import { shardList, loadShard, DATA_STATUS } from '../../services/data';
import { audioPackages, audioCoverage, warmPackage } from '../../services/audio';
import {
  buildResources,
  markLoading,
  markReady,
  markFailed,
  progressAt,
  summarize,
  formatBytes,
  RESOURCE_LABEL,
} from '../../services/resources';
import type { ResourceItem } from '../../services/resources';
import { formatReport, quotaStatus } from '../../services/diagnostics';
import { getGachaState, clearWrong, clearDaily, clearProgress, flushAll } from '../../services/storage';
import { FpsMeter } from '../../engine/fps';
import type { FpsStats } from '../../engine/fps';
import { queryCanvas, readRuntimeEnv, toast } from '../../utils/page';

function errorText(err: any): string {
  const text = err && err.message ? String(err.message) : String(err || '未知错误');
  return text.length > 80 ? text.slice(0, 79) + '…' : text;
}

Page({
  data: {
    items: [] as any[],
    summary: summarize([]),
    checkingAll: false,
    report: '',
    fpsText: '未运行',
    fpsRunning: false,
    deviceRows: [] as any[],
    storageText: '',
    quotaLevel: 'ok',
    quotaPercent: 0,
    quotaText: '',
    quotaCanEscalate: false,
    coverageRows: [] as any[],
    seedCount: DATA_STATUS.seedCount,
  },

  items: [] as ResourceItem[],
  fpsMeter: null as FpsMeter | null,
  fpsStats: null as FpsStats | null,
  ticker: 0 as any,
  fpsRaf: 0 as any,
  fpsHandle: null as any,
  visible: false,
  /** 已尝试过低风险清理：仍超阈值时才开放「清空学习进度」 */
  lowRiskCleaned: false,
  cleaning: false,

  onLoad(this: any) {
    this.rebuild();
  },

  onShow(this: any) {
    this.visible = true;
    this.rebuild();
    this.refreshDiagnostics();
  },

  onHide(this: any) {
    this.visible = false;
    this.stopFps();
    this.stopTicker();
  },

  onUnload(this: any) {
    this.visible = false;
    this.stopFps();
    this.stopTicker();
  },

  /** 合并服务端就绪状态与本地失败/下载中状态 */
  rebuild(this: any) {
    const next = buildResources(shardList(), audioPackages());
    const prev = new Map<string, ResourceItem>();
    for (const item of this.items) prev.set(item.key, item);
    for (const item of next) {
      const old = prev.get(item.key);
      if (!old || item.state === 'ready') continue;
      if (old.state === 'failed') {
        item.state = 'failed';
        item.error = old.error;
        item.finishedAt = old.finishedAt;
      } else if (old.state === 'loading') {
        item.state = 'loading';
        item.startedAt = old.startedAt;
      }
    }
    this.items = next;
    this.pushView();
  },

  pushView(this: any) {
    const now = Date.now();
    const items = this.items.map((item: ResourceItem) => ({
      ...item,
      label: RESOURCE_LABEL[item.state],
      progress: progressAt(item, now),
      meta:
        item.kind === 'data'
          ? `${item.words} 词`
          : `${item.words} 词 · ${formatBytes(item.bytes)}`,
      action: item.state === 'ready' ? '已就绪' : item.state === 'loading' ? '下载中' : item.state === 'failed' ? '重试' : '下载',
    }));
    this.setData({ items, summary: summarize(this.items), seedCount: DATA_STATUS.seedCount });
  },

  findItem(this: any, key: string): ResourceItem | null {
    for (const item of this.items) if (item.key === key) return item;
    return null;
  },

  async onCheck(this: any, e: any) {
    const item = this.findItem(e.currentTarget.dataset.key);
    if (!item) return;
    await this.runItem(item);
  },

  async runItem(this: any, item: ResourceItem) {
    if (item.state === 'loading' || item.state === 'ready') return;
    markLoading(item, Date.now());
    this.pushView();
    this.startTicker();
    try {
      if (item.kind === 'data') await loadShard(item.shard, 15000);
      else await warmPackage(item.pkg);
      markReady(item, Date.now());
      toast(item.name + ' 已就绪');
    } catch (err) {
      markFailed(item, errorText(err), Date.now());
      toast(item.name + ' 加载失败');
    }
    this.stopTicker();
    this.rebuild();
    this.refreshDiagnostics();
  },

  async onCheckAll(this: any) {
    if (this.data.checkingAll) return;
    this.setData({ checkingAll: true });
    const keys = this.items.filter((item: ResourceItem) => item.state !== 'ready').map((item: ResourceItem) => item.key);
    for (const key of keys) {
      const item = this.findItem(key);
      if (item) await this.runItem(item);
    }
    this.setData({ checkingAll: false });
  },

  startTicker(this: any) {
    if (this.ticker) return;
    this.ticker = setInterval(() => {
      this.pushView();
      if (!this.items.some((item: ResourceItem) => item.state === 'loading')) this.stopTicker();
    }, 200);
  },

  stopTicker(this: any) {
    if (this.ticker) {
      clearInterval(this.ticker);
      this.ticker = 0;
    }
  },

  refreshDiagnostics(this: any) {
    const info = readRuntimeEnv();
    let storage: any = {};
    try {
      storage = wx.getStorageInfoSync();
    } catch (err) {
      storage = {};
    }
    const keys = Array.isArray(storage.keys) ? storage.keys.length : 0;
    const currentSize = Number(storage.currentSize) || 0;
    const limitSize = Number(storage.limitSize) || 0;
    const quota = quotaStatus(currentSize, limitSize);
    const shards = shardList();
    const audio = audioPackages();
    const readyShards = shards.filter((s) => s.loaded).length;
    const readyAudio = audio.filter((a) => a.ready).length;
    const coverage = audioCoverage();
    this.setData({
      deviceRows: [
        { label: '基础库', value: info.sdkVersion || '未知' },
        { label: '系统', value: info.system || '未知' },
        { label: '机型', value: info.model || '未知' },
        { label: '平台', value: info.platform || '未知' },
        { label: 'benchmark', value: String(info.benchmarkLevel || 0) },
        { label: '屏幕', value: `${info.windowWidth || 0}×${info.windowHeight || 0} @${info.pixelRatio || 1}x` },
      ],
      storageText: `${currentSize}KB / ${limitSize}KB · ${keys} 个 key`,
      quotaLevel: quota.level,
      quotaPercent: quota.percent,
      quotaText: quota.text,
      quotaCanEscalate: quota.level !== 'ok' && this.lowRiskCleaned,
      coverageRows: [
        { label: '种子卡', value: `${DATA_STATUS.seedCount} 张` },
        { label: '数据分片', value: `${readyShards} / ${shards.length} 已就绪` },
        { label: '音频分包', value: `${readyAudio} / ${audio.length} 已就绪` },
        { label: '发音覆盖', value: `${coverage.words} 词` },
        { label: 'voice', value: coverage.voice },
      ],
    });
    return quota;
  },

  /** 低风险清理：错题本 / 每日计数。清理后立即刷新诊断并回报占用 */
  cleanLowRisk(this: any, options: { title: string; content: string; run: () => void; done: string }) {
    if (this.cleaning) return;
    this.cleaning = true;
    wx.showModal({
      title: options.title,
      content: options.content,
      success: (res: any) => {
        if (!res.confirm) return;
        options.run();
        flushAll();
        this.lowRiskCleaned = true;
        const quota = this.refreshDiagnostics();
        toast(`${options.done}，当前占用 ${quota.percent}%`);
      },
      complete: () => {
        this.cleaning = false;
      },
    });
  },

  onClearWrong(this: any) {
    this.cleanLowRisk({
      title: '清空错题本',
      content: '将删除本机错题记录（最多 100 条）。不影响学习进度（SRS/掌握度）、图鉴收藏与设置。',
      run: clearWrong,
      done: '错题本已清空',
    });
  },

  onClearDaily(this: any) {
    this.cleanLowRisk({
      title: '清空每日计数',
      content: '将把今日入门 / 进阶 / 精通计数清零并删除每日计数记录。不影响学习进度、错题本、图鉴收藏与设置。',
      run: clearDaily,
      done: '每日计数已清空',
    });
  },

  /** 二次确认后才允许清空学习进度；清理后回到低风险状态，避免重复提示 */
  onClearProgress(this: any) {
    if (this.cleaning) return;
    this.cleaning = true;
    wx.showModal({
      title: '清空学习进度',
      content: '将删除全部单词的学习进度（SRS 复习间隔与掌握度），不可恢复。图鉴、收藏与设置会保留。',
      confirmText: '仍要清空',
      confirmColor: '#dc2626',
      success: (res: any) => {
        if (!res.confirm) return;
        clearProgress();
        flushAll();
        this.lowRiskCleaned = false;
        const quota = this.refreshDiagnostics();
        toast(`学习进度已清空，当前占用 ${quota.percent}%`);
      },
      complete: () => {
        this.cleaning = false;
      },
    });
  },

  buildReportText(this: any): string {
    const info = readRuntimeEnv();
    let storage: any = {};
    try {
      storage = wx.getStorageInfoSync();
    } catch (err) {
      storage = {};
    }
    const shards = shardList();
    const audio = audioPackages();
    const coverage = audioCoverage();
    const report = formatReport({
      time: new Date().toISOString(),
      device: {
        sdkVersion: info.sdkVersion,
        system: info.system,
        model: info.model,
        platform: info.platform,
        benchmarkLevel: info.benchmarkLevel,
        windowWidth: info.windowWidth,
        windowHeight: info.windowHeight,
        pixelRatio: info.pixelRatio || 1,
        appVersion: '0.1.0',
      },
      storage: {
        keys: Array.isArray(storage.keys) ? storage.keys.length : 0,
        currentSizeKB: Number(storage.currentSize) || 0,
        limitSizeKB: Number(storage.limitSize) || 0,
      },
      coverage: {
        seed: DATA_STATUS.seedCount,
        shards: shards.length,
        shardReady: shards.filter((s) => s.loaded).length,
        audioWords: coverage.words,
        audioPkgs: audio.length,
        audioReady: audio.filter((a) => a.ready).length,
        voice: coverage.voice,
      },
      resources: this.items.map((item: ResourceItem) => ({
        name: item.name,
        state: RESOURCE_LABEL[item.state],
        error: item.error,
      })),
      fps: this.fpsStats,
      draws: getGachaState().total,
    });
    this.setData({ report });
    return report;
  },

  onCopy(this: any) {
    const report = this.buildReportText();
    wx.setClipboardData({
      data: report,
      // 成功分支不再自绘 toast：微信自身的「内容已复制」提示已足够，两者会重叠互相覆盖
      fail: (err: any) => {
        // 隐私未声明（errno 112）时剪贴板会被平台拦截，提示要能指向真实原因
        const code = String((err && (err.errno || err.errCode)) || '');
        const msg = String((err && err.errMsg) || '');
        if (code === '112' || /privacy|not declared/i.test(msg)) {
          toast('复制被拦截：后台需声明剪贴板隐私用途');
          return;
        }
        toast('复制失败，请长按报告文本手动选择');
      },
    });
  },

  async onStartFps(this: any) {
    if (this.data.fpsRunning) return;
    if (!this.visible) {
      toast('页面不可见时不运行帧率自测');
      return;
    }
    let handle: any;
    try {
      handle = await queryCanvas(this, '#fpsCanvas');
    } catch (err) {
      toast('帧率自测初始化失败');
      return;
    }
    const meter = new FpsMeter(3000);
    this.fpsMeter = meter;
    this.fpsHandle = handle;
    const ctx = handle.ctx;
    const width = Math.max(1, handle.width);
    const height = Math.max(1, handle.height);
    // 保存 RAF 句柄，停止/卸载时取消，避免回调在页面不可见后继续执行并 setData
    const raf = (cb: () => void) => {
      try {
        if (handle.canvas && typeof handle.canvas.requestAnimationFrame === 'function') {
          this.fpsRaf = handle.canvas.requestAnimationFrame(cb);
          return;
        }
      } catch (err) {
        // 落到 setTimeout
      }
      this.fpsRaf = setTimeout(cb, 16);
    };
    meter.start(Date.now());
    this.setData({ fpsRunning: true, fpsText: '测量中…（约 3 秒）' });
    const step = () => {
      this.fpsRaf = 0;
      if (!this.visible || this.fpsMeter !== meter) {
        meter.stop();
        this.fpsMeter = null;
        this.fpsHandle = null;
        this.setData({ fpsRunning: false, fpsText: '已停止（页面不可见）' });
        return;
      }
      const now = Date.now();
      try {
        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = '#4F46E5';
        ctx.fillRect((now / 12) % Math.max(1, width - 24), height / 2 - 12, 24, 24);
        ctx.fillStyle = '#EA580C';
        ctx.fillRect(width / 2 - 8, (now / 18) % Math.max(1, height - 16), 16, 16);
      } catch (err) {
        // 绘制失败不影响计时
      }
      const done = meter.frame(now);
      if (done) {
        const stats = meter.finish(now);
        this.fpsStats = stats;
        this.fpsMeter = null;
        this.fpsHandle = null;
        this.setData({
          fpsRunning: false,
          fpsText: `${stats.fps} fps · 平均 ${stats.avgFrameMs}ms · 最差 ${stats.worstFrameMs}ms`,
        });
        this.buildReportText();
        return;
      }
      raf(step);
    };
    raf(step);
  },

  /** 取消已排队的下一帧（canvas.cancelAnimationFrame / clearTimeout 双通道） */
  cancelFpsFrame(this: any) {
    const id = this.fpsRaf;
    if (!id) return;
    this.fpsRaf = 0;
    const handle = this.fpsHandle;
    try {
      if (handle && handle.canvas && typeof handle.canvas.cancelAnimationFrame === 'function') {
        handle.canvas.cancelAnimationFrame(id);
        return;
      }
    } catch (err) {
      // 落到 clearTimeout
    }
    clearTimeout(id);
  },

  stopFps(this: any) {
    this.cancelFpsFrame();
    if (this.fpsMeter) {
      this.fpsMeter.stop();
      this.fpsMeter = null;
      this.setData({ fpsRunning: false, fpsText: '已停止（页面不可见或手动中止）' });
    }
  },
});
