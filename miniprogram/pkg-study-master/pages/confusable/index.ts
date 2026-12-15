import { cardById } from '../../../services/data';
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
import { CONFUSABLE_PAIRS } from '../../data/confusables';
import type { ConfusablePair } from '../../data/confusables';
import type { WordCard } from '../../../models/word';
import { safeNavigateBack } from '../../../utils/page';

const NEED = 10;

Page({
  data: {
    queue: [] as ConfusablePair[],
    idx: 0,
    pair: null as ConfusablePair | null,
    target: null as WordCard | null,
    other: null as WordCard | null,
    options: [] as string[],
    picked: -1,
    correct: false,
    judged: false,
    feedback: '',
    score: 0,
    wrongList: [] as any[],
    done: false,
    noPair: false,
    skipped: 0,
    today: 0,
    limit: DAILY_LIMIT.master,
    soft: false,
    total: CONFUSABLE_PAIRS.length,
    softNote: SOFT_LIMIT.note,
  },

  onLoad(this: any, q: any) {
    let pairs = CONFUSABLE_PAIRS;
    const focus = q && q.id ? String(q.id) : '';
    if (focus) {
      pairs = pairs.filter((p) => p.a === focus || p.b === focus);
      if (!pairs.length) {
        this.setData({ noPair: true, done: true });
        return;
      }
    }
    const queue = shuffleSeeded(pairs, daySeed(Date.now())).slice(0, NEED);
    const today = dailyCount('master');
    this.setData({ queue, today });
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
    this.loadPair(0);
  },

  async loadPair(this: any, i: number) {
    const pair: ConfusablePair = this.data.queue[i];
    if (!pair) {
      this.setData({ done: true });
      return;
    }
    try {
      const cards = await Promise.all([cardById(pair.a), cardById(pair.b)]);
      const a = cards[0];
      const b = cards[1];
      if (!a || !b) {
        this.setData({
          skipped: this.data.skipped + 1,
          feedback: '该词对词条缺失，已跳过',
          idx: i,
          pair,
          judged: false,
        });
        wx.showToast({ title: '词条缺失，已跳过', icon: 'none' });
        return;
      }
      // 交错决定目标词，避免总是“前者对”
      const targetFirst = i % 2 === 0;
      const target = targetFirst ? a : b;
      const other = targetFirst ? b : a;
      const options = shuffleSeeded([a.word, b.word], i + 7);
      this.setData({
        idx: i,
        pair,
        target,
        other,
        options,
        picked: -1,
        judged: false,
        correct: false,
        feedback: '',
      });
    } catch (err) {
      this.setData({ skipped: this.data.skipped + 1, feedback: '分片加载失败，已跳过该词对' });
      wx.showToast({ title: '分片加载失败，已跳过', icon: 'none' });
    }
  },

  onPick(this: any, e: any) {
    if (this.data.judged || !this.data.target) return;
    const word = String(e.currentTarget.dataset.word);
    const target: WordCard = this.data.target;
    const other: WordCard = this.data.other;
    const correct = word === target.word;
    const now = Date.now();
    const base = getProgress(target.id) || createProgress(target.id, now);
    let p = recordPractice(base, 'confusable', correct, now);
    p = maybePromoteMastery(p);
    saveProgress(p);
    markStudiedToday();
    bumpDaily('master');
    if (!correct) {
      pushWrong({
        id: target.id,
        word: target.word,
        kind: 'confusable',
        your: word,
        correct: target.word,
        at: now,
      });
    }
    this.setData({
      picked: this.data.options.indexOf(word),
      correct,
      judged: true,
      score: this.data.score + (correct ? 1 : 0),
      today: this.data.today + 1,
      wrongList: correct
        ? this.data.wrongList
        : this.data.wrongList.concat([{ id: target.id, word: target.word, your: word }]),
      feedback:
        `${target.word}${target.phonetic ? ' /' + target.phonetic + '/' : ''}：${target.zh}｜` +
        `${other.word}：${other.zh}`,
    });
  },

  onNext(this: any) {
    if (!this.data.judged && !this.data.feedback) return;
    if (this.data.idx + 1 >= this.data.queue.length) {
      this.setData({ done: true });
      return;
    }
    this.loadPair(this.data.idx + 1);
  },

  onBack() {
    flushAll();
    safeNavigateBack();
  },

  onUnload() {
    flushAll();
  },
});
