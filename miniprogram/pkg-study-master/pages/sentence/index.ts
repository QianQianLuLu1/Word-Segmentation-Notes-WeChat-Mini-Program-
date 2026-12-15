import {
  getProgress,
  saveProgress,
  markStudiedToday,
  bumpDaily,
  dailyCount,
  pushWrong,
  flushAll,
} from '../../../services/storage';
import { createProgress } from '../../../models/progress';
import { DAILY_LIMIT, SOFT_LIMIT, maybePromoteMastery, recordPractice } from '../../../services/study';
import { daySeed, shuffleSeeded } from '../../../services/session';
import { SENTENCE_BANK } from '../../data/sentences';
import type { SentenceItem } from '../../data/sentences';
import { safeNavigateBack } from '../../../utils/page';

const NEED = 10;

Page({
  data: {
    queue: [] as SentenceItem[],
    idx: 0,
    item: null as SentenceItem | null,
    picked: -1,
    correct: false,
    judged: false,
    score: 0,
    wrongList: [] as any[],
    done: false,
    today: 0,
    limit: DAILY_LIMIT.master,
    soft: false,
    bankSize: SENTENCE_BANK.length,
    softNote: SOFT_LIMIT.note,
  },

  onLoad(this: any) {
    const today = dailyCount('master');
    const queue = shuffleSeeded(SENTENCE_BANK, daySeed(Date.now())).slice(0, NEED);
    this.setData({ queue, today, item: queue[0] || null });
    if (today >= DAILY_LIMIT.master) {
      wx.showModal({
        title: '已达今日上限',
        content: SOFT_LIMIT.note,
        confirmText: '继续',
        cancelText: '返回',
        success: (res: any) => {
          if (res.confirm) this.setData({ soft: true });
          else safeNavigateBack();
        },
      });
    }
  },

  onPick(this: any, e: any) {
    if (this.data.judged || !this.data.item) return;
    const idx = Number(e.currentTarget.dataset.idx);
    const item: SentenceItem = this.data.item;
    const correct = idx === item.answer;
    const now = Date.now();
    const base = getProgress(item.wordId) || createProgress(item.wordId, now);
    let p = recordPractice(base, 'sentence', correct, now);
    p = maybePromoteMastery(p);
    saveProgress(p);
    markStudiedToday();
    bumpDaily('master');
    if (!correct) {
      pushWrong({
        id: item.wordId,
        word: item.wordId.split(':')[1] || item.wordId,
        kind: 'sentence',
        your: item.options[idx],
        correct: item.options[item.answer],
        at: now,
      });
    }
    this.setData({
      picked: idx,
      correct,
      judged: true,
      score: this.data.score + (correct ? 1 : 0),
      today: this.data.today + 1,
      wrongList: correct
        ? this.data.wrongList
        : this.data.wrongList.concat([
            { id: item.id, your: item.options[idx], correct: item.options[item.answer] },
          ]),
    });
  },

  onNext(this: any) {
    if (!this.data.judged) return;
    if (this.data.idx + 1 >= this.data.queue.length) {
      this.setData({ done: true });
      return;
    }
    const idx = this.data.idx + 1;
    this.setData({ idx, item: this.data.queue[idx], picked: -1, judged: false, correct: false });
  },

  onRestart(this: any) {
    const queue = shuffleSeeded(SENTENCE_BANK, daySeed(Date.now()) + this.data.idx + 1).slice(0, NEED);
    this.setData({ queue, idx: 0, item: queue[0] || null, picked: -1, judged: false, score: 0, wrongList: [], done: false });
  },

  onBack() {
    flushAll();
    safeNavigateBack();
  },

  onUnload() {
    flushAll();
  },
});
