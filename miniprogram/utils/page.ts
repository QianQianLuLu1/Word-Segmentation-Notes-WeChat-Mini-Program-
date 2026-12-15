/** 页面工具：canvas 节点查询（type="2d"）与轻提示 */
export interface CanvasHandle {
  canvas: any;
  ctx: any;
  width: number;
  height: number;
  dpr: number;
  platform: string;
  benchmarkLevel: number;
}

export interface RuntimeEnv {
  windowWidth: number;
  windowHeight: number;
  pixelRatio: number;
  /** 状态栏高度（px），自定义导航页据此留出安全顶部内边距 */
  statusBarHeight: number;
  platform: string;
  benchmarkLevel: number;
  sdkVersion: string;
  system: string;
  model: string;
}

function safeCall<T>(fn: () => T, fallback: T): T {
  try {
    const value = fn();
    return value === undefined || value === null ? fallback : value;
  } catch (e) {
    return fallback;
  }
}

/**
 * 运行环境读取：只用基础库 2.20.1 起的拆分接口
 * （getWindowInfo / getDeviceInfo / getAppBaseInfo）。聚合的旧接口官方已停止维护，本项目不再调用；
 * 接口缺失或调用抛错时返回 0 / ''，由调用方各自的兜底值处理。
 */
export function readRuntimeEnv(): RuntimeEnv {
  const api: any = wx as any;
  const win: any = typeof api.getWindowInfo === 'function' ? safeCall(() => api.getWindowInfo(), {}) : {};
  const dev: any = typeof api.getDeviceInfo === 'function' ? safeCall(() => api.getDeviceInfo(), {}) : {};
  const base: any = typeof api.getAppBaseInfo === 'function' ? safeCall(() => api.getAppBaseInfo(), {}) : {};
  return {
    windowWidth: Number(win.windowWidth) || 0,
    windowHeight: Number(win.windowHeight) || 0,
    pixelRatio: Number(win.pixelRatio) || 0,
    statusBarHeight: Number(win.statusBarHeight) || 0,
    platform: String(dev.platform || ''),
    benchmarkLevel: Number(dev.benchmarkLevel) || 0,
    sdkVersion: String(base.SDKVersion || ''),
    system: String(dev.system || ''),
    model: String(dev.model || ''),
  };
}

export function queryCanvas(component: any, selector = '#stage'): Promise<CanvasHandle> {
  return new Promise((resolve, reject) => {
    wx.createSelectorQuery()
      .in(component)
      .select(selector)
      .fields({ node: true, size: true })
      .exec((res: any[]) => {
        const item = res && res[0];
        if (!item || !item.node) {
          reject(new Error('canvas node not found'));
          return;
        }
        const canvas = item.node;
        let ctx: any = null;
        try {
          ctx = canvas.getContext('2d');
        } catch (e) {
          reject(new Error('2d context unavailable'));
          return;
        }
        if (!ctx) {
          reject(new Error('2d context unavailable'));
          return;
        }
        const env = readRuntimeEnv();
        resolve({
          canvas,
          ctx,
          width: item.width || env.windowWidth || 375,
          height: item.height || env.windowHeight || 667,
          dpr: env.pixelRatio || 1,
          platform: env.platform,
          benchmarkLevel: env.benchmarkLevel,
        });
      });
  });
}

export function toast(title: string): void {
  try {
    wx.showToast({ title, icon: 'none', duration: 1800 });
  } catch (e) {
    // ignore
  }
}

/**
 * 返回上一页：以非首屏页面为入口（场景值 / 分享 / 冷启动直达）时页面栈只有一层，
 * wx.navigateBack 会静默失败并停在原地，此时 reLaunch 回首页兜底。
 */
export function safeNavigateBack(fallbackUrl = '/pages/home/index'): void {
  wx.navigateBack({
    delta: 1,
    fail: () => {
      wx.reLaunch({ url: fallbackUrl });
    },
  });
}

export function vibrate(type: 'light' | 'medium' | 'heavy'): void {
  try {
    wx.vibrateShort({ type });
  } catch (e) {
    // 部分设备不支持震动，忽略
  }
}
