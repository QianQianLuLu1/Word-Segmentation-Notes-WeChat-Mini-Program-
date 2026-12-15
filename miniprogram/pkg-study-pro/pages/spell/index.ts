import { cardById, indexPool } from '../../../services/data';
import {
  getProgressMap,
  getProgress,
  saveProgress,
  markStudiedToday,
  bumpDaily,
  dailyCount,
  pushWrong,
  flushAll,
} from '../../../services/storage';
import { createProgress } from '../../../models/progress';
import {
  DAILY_LIMIT,
  SOFT_LIMIT,
  applyAnswer,
  judgeSpelling,
  maybePromoteMastery,
  recordPractice,
  spellingHint,
} from '../../../services/study';
import { pickQueue } from '../../../services/session';
import type { StudyMode } from '../../../services/study';
import type { WordCard } from '../../../models/word';
import { safeNavigateBack } from '../../../utils/page';

const NEED = 10;

Page({
  data: {
    mode: 'pro' as StudyMode,
    hint: true,
    card: null as WordCard | null,
    mock: '',
    queue: [] as string[],
    idx: 0,
    input: '',
    judged: false,
    correct: false,
    feedback: '',
    score: 0,
    wrongList: [] as any[],
    done: false,
    loading: true,
    error: '',
    today: 0,
    limit: DAILY_LIMIT.pro,
    soft: false,
    softNote: SOFT_LIMIT.note,
  },

  onLoad(this: any, q: any) {
    const mode: StudyMode = q && q.mode === 'master' ? 'master' : 'pro';
    const hint = mode === 'pro';
    this.setData({ mode, hint, limit: DAILY_LIMIT[mode], soft: false });
    const today = dailyCount(mode);
    this.setData({ today });
    if (today >= DAILY_LIMIT[mode]) {
      wx.showModal({
        title: '已达今日上限',
        content: SOFT_LIMIT.note,
        confirmText: '继续',
        cancelText: '返回',
        success: (res: any) => {
          if (res.confirm) {
            this.setData({ soft: true });
            this.start();
          } else {
            safeNavigateBack();
          }
        },
      });
      return;
    }
    this.start();
  },

  start(this: any) {
    const mode = this.data.mode as StudyMode;
    const queue = pickQueue(mode, NEED, Date.now(), getProgressMap(), indexPool());
    this.setData({ queue, idx: 0, score: 0, wrongList: [], done: false, loading: true, error: '' });
    this.loadCurrent();
  },

  async loadCurrent(this: any) {
    const id = this.data.queue[this.data.idx];
    if (!id) {
      this.setData({ done: true, loading: false });
      return;
    }
    try {
      const card = await cardById(id);
      if (!card) throw new Error('empty');
      this.setData({
        card,
        loading: false,
        input: '',
        judged: false,
        correct: false,
        feedback: '',
        mock: this.data.hint ? spellingHint(card.word) : '',
      });
    } catch (err) {
      this.setData({ error: '词库分片加载失败，请检查分包后重试。', loading: false });
    }
  },

  onInput(this: any, e: any) {
    this.setData({ input: e.detail.value });
  },

  onSubmit(this: any) {
    const card: WordCard = this.data.card;
    if (!card || this.data.judged || !this.data.input.trim()) return;
    const mode = this.data.mode as StudyMode;
    const now = Date.now();
    const ok = judgeSpelling(this.data.input, card.word);
    const base = getProgress(card.id) || createProgress(card.id, now);
    let next = applyAnswer(base, { correct: ok, mode, spellingCorrect: ok, now });
    next = recordPractice(next, 'spelling', ok, now);
    next = maybePromoteMastery(next);
    saveProgress(next);
    markStudiedToday();
    bumpDaily(mode);
    if (!ok) {
      pushWrong({
        id: card.id,
        word: card.word,
        kind: 'spelling',
        your: this.data.input.trim(),
        correct: card.word,
        at: now,
      });
    }
    const wrongList = ok
      ? this.data.wrongList
      : this.data.wrongList.concat([{ id: card.id, word: card.word, your: this.data.input.trim() }]);
    this.setData({
      judged: true,
      correct: ok,
      score: this.data.score + (ok ? 1 : 0),
      wrongList,
      today: this.data.today + 1,
      feedback: ok ? '拼写正确' : `正确拼写：${card.word}`,
    });
  },

  onNext(this: any) {
    if (!this.data.judged) return;
    if (this.data.idx + 1 >= this.data.queue.length) {
      this.setData({ done: true });
      return;
    }
    this.setData({ idx: this.data.idx + 1 });
    this.loadCurrent();
  },

  onRestart(this: any) {
    this.start();
  },

  onBack() {
    flushAll();
    safeNavigateBack();
  },

  onUnload() {
    flushAll();
  },
});
