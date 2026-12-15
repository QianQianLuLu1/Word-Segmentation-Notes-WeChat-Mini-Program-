import { cardById } from '../../services/data';
import { audioCoverage, hasAudio, playWord, stopWord } from '../../services/audio';
import {
  DAILY_LIMIT,
  SOFT_LIMIT,
  dictationStat,
  masteryProgress,
  maybePromoteMastery,
  recordDictation,
} from '../../services/study';
import {
  bumpDaily,
  dailyCount,
  getProgress,
  saveProgress,
  markStudiedToday,
  pushWrong,
  flushAll,
} from '../../services/storage';
import { createProgress } from '../../models/progress';
import { AUDIO_MANIFEST } from '../../data/audio-manifest';
import { safeNavigateBack, toast } from '../../utils/page';

Page({
  data: {
    id: '',
    card: null as any,
    hasAudio: false,
    loading: true,
    loadError: '',
    audioError: '',
    playing: false,
    input: '',
    submitted: false,
    correct: false,
    attempts: 0,
    correctCount: 0,
    rateText: '0 / 0',
    step: 0,
    dueText: '',
    dots: [] as { k: number; ok: number }[],
    masteryNote: '',
    coverage: 0,
    soft: false,
    limit: DAILY_LIMIT.master,
    softNote: SOFT_LIMIT.note,
  },

  onLoad(this: any, query: any) {
    const id = (query && query.id) || '';
    this.setData({ id, coverage: audioCoverage().words });
    if (!id) {
      this.setData({ loading: false, loadError: '缺少单词 id' });
      return;
    }
    this.loadCard(id);
  },

  async loadCard(this: any, id: string) {
    this.setData({ loading: true, loadError: '', audioError: '', input: '', submitted: false, correct: false });
    try {
      const card = await cardById(id);
      if (!card) {
        this.setData({ loading: false, loadError: '词条不存在' });
        return;
      }
      this.setData({ card, hasAudio: hasAudio(id), loading: false });
      this.refreshStat();
    } catch (err) {
      this.setData({ loading: false, loadError: '词库分片加载失败，请重试' });
    }
  },

  refreshStat(this: any) {
    const card = this.data.card;
    if (!card) return;
    const now = Date.now();
    const p = getProgress(card.id) || createProgress(card.id, now);
    const stat = dictationStat(p);
    const mp = masteryProgress(p);
    this.setData({
      attempts: stat.attempts,
      correctCount: stat.correct,
      rateText: `${stat.correct} / ${stat.attempts}（${Math.round(stat.rate * 100)}%）`,
      step: stat.step + 1,
      dueText: stat.dueAt ? this.fmtDue(stat.dueAt) : '未开始',
      dots: (p.dictation || []).map((ok, k) => ({ k, ok })),
      masteryNote: mp.allPassed
        ? '听写 / 辨析 / 造句三项达标，已标记精通（不回退）'
        : '未达标：' + mp.reasons.map((r) => r.text).join('；'),
    });
  },

  fmtDue(this: any, ts: number): string {
    const diff = ts - Date.now();
    if (diff <= 0) return '现在可听写';
    const min = Math.round(diff / 60000);
    if (min < 60) return `${min} 分钟后`;
    const hour = Math.round(min / 60);
    if (hour < 48) return `${hour} 小时后`;
    return `${Math.round(hour / 24)} 天后`;
  },

  onPlay(this: any) {
    const card = this.data.card;
    if (!card) return;
    if (!this.data.hasAudio) {
      toast('该词没有发音音频，听写不可用');
      return;
    }
    stopWord();
    this.setData({ playing: true, audioError: '' });
    playWord(card.id, (reason: string) => {
      this.setData({ playing: false, audioError: reason });
      toast('播放失败：' + reason);
    }).then((res: string) => {
      if (res !== 'ok') {
        this.setData({ playing: false });
      }
    });
  },

  onStop(this: any) {
    stopWord();
    this.setData({ playing: false });
  },

  onInput(this: any, e: any) {
    this.setData({ input: e.detail.value });
  },

  onSubmit(this: any) {
    const card = this.data.card;
    if (!card || this.data.submitted) return;
    const typed = String(this.data.input || '').trim().toLowerCase();
    if (!typed) {
      toast('先输入拼写');
      return;
    }
    if (!this.data.hasAudio) {
      toast('无音频词条不进入听写');
      return;
    }
    const correct = typed === card.word.toLowerCase();
    if (dailyCount('master') >= DAILY_LIMIT.master && !this.data.soft) {
      wx.showModal({
        title: '已达今日上限',
        content: SOFT_LIMIT.note,
        confirmText: '继续',
        cancelText: '休息一下',
        success: (res: any) => {
          if (!res.confirm) return;
          this.setData({ soft: true });
          this.recordAnswer(card, correct, typed);
        },
      });
      return;
    }
    this.recordAnswer(card, correct, typed);
  },

  recordAnswer(this: any, card: any, correct: boolean, typed: string) {
    const now = Date.now();
    const base = getProgress(card.id) || createProgress(card.id, now);
    let next = recordDictation(base, correct, now);
    next = maybePromoteMastery(next);
    saveProgress(next);
    markStudiedToday();
    bumpDaily('master');
    if (!correct) {
      pushWrong({
        id: card.id,
        word: card.word,
        kind: 'dictation',
        your: typed,
        correct: card.word,
        at: now,
      });
    }
    this.setData({ submitted: true, correct });
    this.refreshStat();
  },

  onReplay(this: any) {
    this.setData({ submitted: false, input: '', correct: false });
    this.onPlay();
  },

  async onNext(this: any) {
    const ids = Object.keys(AUDIO_MANIFEST);
    const current = this.data.id;
    let idx = ids.indexOf(current);
    if (idx < 0) idx = 0;
    const nextId = ids[(idx + 1) % ids.length];
    this.setData({ id: nextId });
    await this.loadCard(nextId);
  },

  onBack(this: any) {
    safeNavigateBack();
  },

  onUnload(this: any) {
    stopWord();
    flushAll();
  },
});
