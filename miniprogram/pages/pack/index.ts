import { drawCards } from '../../services/gacha';
import { indexPool, loadCardsByIds, seedPool } from '../../services/data';
import {
  getGachaState,
  getProgressMap,
  saveDraw,
  saveGachaState,
  saveMeta,
  flushAll,
} from '../../services/storage';
import { playPackOpening } from '../../engine/packOpening';
import type { PackOpeningController } from '../../engine/packOpening';
import { Stage } from '../../engine/stage';
import { queryCanvas, readRuntimeEnv, safeNavigateBack, toast, vibrate } from '../../utils/page';
import type { StageEvent } from '../../engine/events';
import type { WordCard } from '../../models/word';

Page({
  data: {
    mode: 'single',
    fast: false,
    count: 1,
    title: '单抽',
    cards: [] as WordCard[],
    drawId: '',
    ready: false,
    fallback: false,
    cutting: false,
    hint: true,
    progress: 0,
    revealed: 0,
    showNext: false,
    finished: false,
    seedMode: false,
    navTop: 56,
  },

  controller: null as PackOpeningController | null,
  cards: [] as WordCard[],
  cardsPromise: null as Promise<WordCard[]> | null,
  fallbackTimer: 0,
  unloaded: false,

  onLoad(this: any, query: any) {
    const mode = query && query.mode === 'five' ? 'five' : 'single';
    const fast = !!(query && query.fast === '1');
    const count = mode === 'five' ? 5 : 1;

    const state = getGachaState();
    const snapshot = { ...state };
    const progress = getProgressMap();
    const owned = new Set(Object.keys(progress));
    const masteryOf = (id: string) => (progress[id] ? progress[id].mastery : 0);
    const lite = drawCards(count, {
      pool: indexPool(),
      state,
      owned,
      masteryOf,
    });
    saveGachaState(state);

    const drawId = 'd' + Date.now() + Math.floor(Math.random() * 1000);
    saveDraw({ drawId, at: Date.now(), mode: mode as any, ids: lite.map((c) => c.id), fast });
    saveMeta({ lastDrawId: drawId });

    this.setData({
      mode,
      fast,
      count,
      drawId,
      title: mode === 'five' ? (fast ? '五连抽 · 快速' : '五连抽') : '单抽',
      // 自定义导航（navigationStyle: custom）：按状态栏高度留出顶部安全区，
      // 避免刘海屏 / 胶囊按钮压住返回键与标题；取不到时沿用原来的 56px。
      navTop: (readRuntimeEnv().statusBarHeight || 44) + 12,
    });

    // 先出抽卡结果（索引层），再按 id 异步加载对应分片；
    // 分包未就绪时回滚保底计数，用主包 300 张种子卡重抽，概率仍走 A3/A4。
    this.cardsPromise = loadCardsByIds(lite.map((c) => c.id))
      .then((cards: WordCard[]) => {
        this.cards = cards;
        if (!this.unloaded) this.setData({ cards });
        return cards;
      })
      .catch(() => {
        const seedState = { ...snapshot };
        const seedCards = drawCards(count, {
          pool: seedPool(),
          state: seedState,
          owned,
          masteryOf,
        });
        saveGachaState(seedState);
        saveDraw({ drawId, at: Date.now(), mode: mode as any, ids: seedCards.map((c) => c.id), fast });
        saveMeta({ lastDrawId: drawId });
        this.cards = seedCards;
        if (!this.unloaded) {
          this.setData({ cards: seedCards, seedMode: true });
          toast('词库分包未就绪，已使用离线种子卡');
        }
        return seedCards;
      });
    this.cardsPromise.catch(() => {});
  },

  onReady(this: any) {
    this.fallbackTimer = setTimeout(() => {
      if (!this.data.ready) this.fallback('初始化超时');
    }, 2500);
    this.mountStage();
  },

  async mountStage(this: any) {
    let cards: WordCard[] = this.cards;
    if (this.cardsPromise) {
      try {
        cards = await this.cardsPromise;
      } catch (err) {
        return; // fallback 已在 onLoad 中设置，避免重复提示
      }
    }
    if (this.unloaded) return;
    if (!cards || !cards.length) {
      this.fallback('词条为空');
      return;
    }
    if (this.data.fallback) return;
    try {
      const handle = await queryCanvas(this, '#stage');
      // 选择器查询期间页面可能已被卸载：此时不能再创建演出控制器（会留下不会被 destroy 的 RAF 循环）。
      if (this.unloaded) return;
      const tier = Stage.pickTier({
        platform: handle.platform,
        benchmarkLevel: handle.benchmarkLevel,
      });
      this.controller = await playPackOpening({
        canvas: handle.canvas,
        ctx: handle.ctx,
        width: handle.width,
        height: handle.height,
        dpr: handle.dpr,
        cards,
        mode: this.data.mode,
        fast: this.data.fast,
        tier,
        onEvent: (e: StageEvent) => this.onStageEvent(e),
      });
      if (this.unloaded || this.data.fallback) {
        this.controller.destroy();
        this.controller = null;
        return;
      }
      if (this.fallbackTimer) {
        clearTimeout(this.fallbackTimer);
        this.fallbackTimer = 0;
      }
      this.setData({ ready: true, fallback: false });
    } catch (err) {
      this.fallback('Canvas 初始化失败');
    }
  },

  fallback(this: any, reason: string) {
    if (this.unloaded || this.data.fallback) return;
    if (this.controller) {
      this.controller.destroy();
      this.controller = null;
    }
    this.setData({ fallback: true, ready: true, finished: true, showNext: true });
    toast(reason + '，已切换为静态展示');
  },

  onStageEvent(this: any, e: StageEvent) {
    switch (e.type) {
      case 'ready':
        this.setData({ ready: true });
        break;
      case 'interactionStart':
        this.setData({ hint: false, cutting: true });
        break;
      case 'tick':
        this.setData({ progress: e.progress || 0 });
        break;
      case 'retracted':
        this.setData({ cutting: false, progress: 0, hint: true });
        break;
      case 'committed':
        vibrate('medium');
        this.setData({ cutting: false });
        break;
      case 'opened':
        vibrate('heavy');
        break;
      case 'impact':
        vibrate('heavy');
        break;
      case 'cardRevealed':
        this.setData({ revealed: Math.max(this.data.revealed, (e.index || 0) + 1) });
        break;
      case 'revealed':
      case 'allRevealed':
        this.setData({ showNext: true, hint: false });
        break;
      case 'done':
        this.setData({ finished: true, showNext: true, cutting: false, hint: false });
        break;
      case 'error':
        this.fallback(e.message || '动画异常');
        break;
      default:
        break;
    }
  },

  onCanvasTouchStart(this: any, e: any) {
    const t = e.touches && e.touches[0];
    if (!t || !this.controller) return;
    this.controller.touchStart(t.x, t.y);
  },

  onCanvasTouchMove(this: any, e: any) {
    const t = e.touches && e.touches[0];
    if (!t || !this.controller) return;
    this.controller.touchMove(t.x, t.y);
  },

  onCanvasTouchEnd(this: any) {
    if (!this.controller) return;
    this.controller.touchEnd();
    if (this.data.mode === 'five') this.controller.advance();
    else if (this.data.finished) this.onNext();
  },

  onOpen(this: any) {
    if (this.controller) this.controller.autoSlice();
  },

  onSkip(this: any) {
    if (this.controller) this.controller.skipToEnd();
    this.setData({ showNext: true, hint: false, progress: 1 });
  },

  onAdvance(this: any) {
    if (this.controller) this.controller.advance();
  },

  onNext(this: any) {
    wx.redirectTo({
      url: `/pages/result/index?drawId=${this.data.drawId}&idx=0&from=${this.data.mode}`,
    });
  },

  onAgain(this: any) {
    wx.redirectTo({
      url: `/pages/pack/index?mode=${this.data.mode}&fast=${this.data.fast ? '1' : '0'}`,
    });
  },

  onBack(this: any) {
    safeNavigateBack();
  },

  onHide(this: any) {
    if (this.controller) this.controller.pause();
    flushAll();
  },

  onShow(this: any) {
    if (this.controller) this.controller.resume();
  },

  onUnload(this: any) {
    this.unloaded = true;
    if (this.fallbackTimer) clearTimeout(this.fallbackTimer);
    if (this.controller) {
      this.controller.destroy();
      this.controller = null;
    }
    flushAll();
  },
});
