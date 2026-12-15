import { resolveCards, cardSourceOf } from '../../services/data';
import { autoPlay, hasAudio, playWord, stopWord } from '../../services/audio';
import { getDraw, getProgress, saveProgress, markStudiedToday, flushAll } from '../../services/storage';
import { applyAnswer, MODE_POLICY, unlockedModes } from '../../services/study';
import { createProgress } from '../../models/progress';
import { toast, vibrate } from '../../utils/page';
import { paintHeroFace } from '../../engine/heroFace';
import { LAYOUT } from '../../engine/ceremony';

Page({
  data: {
    drawId: '',
    from: 'single',
    idx: 0,
    cards: [] as any[],
    card: null as any,
    mode: 'basic',
    policy: MODE_POLICY.basic,
    mastery: 0,
    streak: 0,
    statsText: '还未学习',
    showExample: false,
    hero3d: false,
    // 3D 卡面拿不到时（没有 2d canvas / 离屏画布失败）：明确隐藏平面卡面，不回落到 2D 渐变卡
    hero3dOff: false,
    hasAudio: false,
    cardSeed: false,
    loading: false,
    loadError: false,
  },

  onLoad(this: any, query: any) {
    const drawId = (query && query.drawId) || '';
    const record = getDraw(drawId);
    this.setData({
      drawId,
      from: (query && query.from) || (record ? record.mode : 'single'),
    });
    if (!record) {
      this.setData({ loadError: true });
      return;
    }
    this.setData({ loading: true, loadError: false });
    resolveCards(record.ids)
      .then((cards) => {
        const idx = Math.min(Number(query && query.idx) || 0, Math.max(0, cards.length - 1));
        this.setData({ cards, idx, loading: false });
        this.refresh();
      })
      .catch(() => {
        this.setData({ loading: false, loadError: true });
      });
  },

  onRetry(this: any) {
    wx.redirectTo({
      url: `/pages/result/index?drawId=${this.data.drawId}&idx=${this.data.idx}&from=${this.data.from}`,
    });
  },

  onShow(this: any) {
    this.refresh();
  },

  onHide() {
    // 跳转听写等页面时停止当前发音，避免两个页面同时出声
    stopWord();
  },

  current(this: any) {
    return this.data.cards[this.data.idx] || null;
  },

  refresh(this: any) {
    const card = this.current();
    if (!card) return;
    const progress = getProgress(card.id);
    const mastery = progress ? progress.mastery : 0;
    this.setData({
      card,
      cardSeed: cardSourceOf(card.id) === 'seed',
      mastery,
      hasAudio: hasAudio(card.id),
      streak: progress ? progress.streak : 0,
      statsText: progress
        ? `已抽到 ${progress.count} 次 · 连续答对 ${progress.streak} 次 · 答错 ${progress.wrong} 次`
        : '首次获得，开始学习吧',
      policy: MODE_POLICY.basic,
    });
    autoPlay(card.id, (reason: string) => toast('发音失败：' + reason));
  },

  onPlayAudio(this: any) {
    const card = this.data.card;
    if (!card) return;
    if (!hasAudio(card.id)) {
      toast('该词暂无发音（离线音频覆盖前 1,200 词）');
      return;
    }
    playWord(card.id, (reason: string) => toast('播放失败：' + reason));
  },

  onDictation(this: any) {
    const card = this.data.card;
    if (!card) return;
    wx.navigateTo({
      url: `/pages/dictation/index?id=${encodeURIComponent(card.id)}`,
      fail: () => toast('页面打开失败'),
    });
  },

  onPrev(this: any) {
    if (this.data.idx <= 0) return;
    this.setData({ idx: this.data.idx - 1, showExample: false });
    this.refresh();
  },

  onNext(this: any) {
    if (this.data.idx >= this.data.cards.length - 1) return;
    this.setData({ idx: this.data.idx + 1, showExample: false });
    this.refresh();
  },

  onSelect(this: any, e: any) {
    const idx = Number(e.currentTarget.dataset.idx);
    this.setData({ idx, showExample: false });
    this.refresh();
    this.paintHero();
  },

  /**
   * 结果页卡面：在 canvas 上用卡牌渲染器画一帧 3D 卡面（不含文字）。
   * 成功 → .is-3d（平面卡面淡出，只留 canvas）；
   * 失败 → .is-3d-off（明确隐藏平面卡面，只保留文字），绝不回落到 2D 渐变卡。
   */
  paintHero(this: any) {
    const card = this.data.card;
    if (!card) return;
    const giveUp = () => {
      if (!this.data.hero3d && !this.data.hero3dOff) this.setData({ hero3dOff: true });
    };
    const q = (wx as any).createSelectorQuery && (wx as any).createSelectorQuery();
    if (!q) {
      giveUp();
      return;
    }
    q.in(this)
      .select('#heroFace')
      .fields({ node: true, size: true })
      .exec((res: any) => {
        const info = res && res[0];
        if (!info || !info.node || !info.width || !info.height) {
          giveUp();
          return;
        }
        try {
          const dpr = Math.min(3, (wx as any).getWindowInfo ? (wx as any).getWindowInfo().pixelRatio || 2 : 2);
          const canvas = info.node;
          canvas.width = Math.round(info.width * dpr);
          canvas.height = Math.round(info.height * dpr);
          const ctx = canvas.getContext('2d');
          const ok = paintHeroFace(ctx, {
            width: info.width,
            height: info.height,
            dpr,
            rarity: card.rarity,
            cardW: LAYOUT.cardW,
            cardH: LAYOUT.cardH,
            createCanvas: (w: number, h: number) =>
              (wx as any).createOffscreenCanvas ? (wx as any).createOffscreenCanvas({ type: '2d', width: w, height: h }) : null,
          });
          if (ok) {
            if (!this.data.hero3d || this.data.hero3dOff) this.setData({ hero3d: true, hero3dOff: false });
          } else {
            giveUp();
          }
        } catch (e) {
          giveUp();
        }
      });
  },

  onReady(this: any) {
    this.paintHero();
  },

  onToggleExample(this: any) {
    this.setData({ showExample: !this.data.showExample });
  },

  onAnswer(this: any, e: any) {
    const ok = e.currentTarget.dataset.ok === '1';
    const card = this.data.card;
    if (!card) return;
    const now = Date.now();
    const base = getProgress(card.id) || createProgress(card.id, now);
    const next = applyAnswer(base, { correct: ok, mode: 'basic', now });
    saveProgress(next);
    markStudiedToday();
    if (ok) vibrate('light');
    this.setData({
      mastery: next.mastery,
      streak: next.streak,
      statsText: `已抽到 ${next.count} 次 · 连续答对 ${next.streak} 次 · 答错 ${next.wrong} 次`,
    });
    if (next.mastery >= 1) toast('已解锁进阶模式');
    else if (ok) toast('已记录，连续答对且间隔≥4小时可解锁进阶');
    else toast('已记录，10 分钟后可再复习');
  },

  onAll(this: any) {
    wx.switchTab({ url: '/pages/collection/index' });
  },

  onStudy(this: any) {
    wx.switchTab({ url: '/pages/study/index' });
  },

  onAgain(this: any) {
    wx.redirectTo({ url: '/pages/pack/index?mode=single' });
  },

  onBackHome(this: any) {
    wx.reLaunch({ url: '/pages/home/index' });
  },

  onUnload() {
    stopWord();
    flushAll();
  },
});
