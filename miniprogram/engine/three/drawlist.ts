/**
 * 深度排序绘制队列：所有 3D 元素（卡包、卡牌、粒子、光晕）都先 push(depth, fn)，
 * 再按相机深度从远到近 flush，于是「近大远小 + 前后遮挡」自动成立。
 *
 * 闭包在场景初始化时就创建好并常驻，push 只写数字，不产生垃圾。
 * 排序用插入排序：队列大多已按时间顺序近似有序，实测比 Array.sort 快且零分配。
 */

export type DrawFn = (ctx: any) => void;

export class DrawList {
  cap: number;
  n = 0;
  depth: Float32Array;
  fns: Array<DrawFn | null>;
  order: Int32Array;

  constructor(cap = 1200) {
    this.cap = cap;
    this.depth = new Float32Array(cap);
    this.fns = new Array(cap);
    this.order = new Int32Array(cap);
  }

  reset(): void {
    this.n = 0;
  }

  push(depth: number, fn: DrawFn): void {
    if (this.n >= this.cap) return;
    this.depth[this.n] = depth;
    this.fns[this.n] = fn;
    this.n += 1;
  }

  /** 从远到近排序（深度大的先画） */
  sort(): void {
    const n = this.n;
    const d = this.depth;
    const o = this.order;
    for (let i = 0; i < n; i += 1) o[i] = i;
    for (let i = 1; i < n; i += 1) {
      const id = o[i];
      const v = d[id];
      let j = i - 1;
      while (j >= 0 && d[o[j]] < v) {
        o[j + 1] = o[j];
        j -= 1;
      }
      o[j + 1] = id;
    }
  }

  flush(ctx: any): void {
    this.sort();
    const o = this.order;
    const fns = this.fns;
    for (let i = 0; i < this.n; i += 1) {
      const fn = fns[o[i]];
      if (fn) fn(ctx);
    }
  }
}
