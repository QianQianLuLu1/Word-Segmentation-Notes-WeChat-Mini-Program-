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
        let info: any = {};
        try {
          info = wx.getSystemInfoSync();
        } catch (e) {
          info = {};
        }
        resolve({
          canvas,
          ctx,
          width: item.width || info.windowWidth || 375,
          height: item.height || info.windowHeight || 667,
          dpr: info.pixelRatio || 1,
          platform: info.platform || '',
          benchmarkLevel: Number(info.benchmarkLevel),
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

export function vibrate(type: 'light' | 'medium' | 'heavy'): void {
  try {
    wx.vibrateShort({ type });
  } catch (e) {
    // 部分设备不支持震动，忽略
  }
}
