import { cardById, cardSourceOf, indexPool, seedPool } from '../../services/data';
import { autoPlay, hasAudio, playWord, stopWord } from '../../services/audio';
import {
  DAILY_LIMIT,
  MODE_POLICY,
  PASS_LINE,
  SRS_INTERVALS,
  UNLOCK,
  FOLLOW_READ,
  SOFT_LIMIT,
  masteryProgress,
  unlockedModes,
} from '../../services/study';
import { applyAnswer } from '../../services/study';
import {
  getProgressMap,
  getProgress,
  saveProgress,
  markStudiedToday,
  bumpDaily,
  dailyCount,
  flushAll,
} from '../../services/storage';
import { createProgress } from '../../models/progress';
import { toast } from '../../utils/page';
import type { StudyMode } from '../../services/study';
import type { WordProgress } from '../../models/progress';

function buildMasteryView(p: WordProgress) {
  const mp = masteryProgress(p);
  const row = (key: string, label: string, s: any, need: number) => ({
    key,
    label,
    percent: Math.round(s.rate * 100),
    text: `${s.correct}/${s.attempts} · 需 ${Math.round(need * 100)}%`,
    passed: s.passed,
  });
  return {
    rows: [
      row('dictation', '听写', mp.dictation, 0.8),
      row('confusable', '辨析', mp.confusable, 0.7),
      row('sentence', '造句', mp.sentence, 0.7),
    ],
    reasons: mp.reasons,
    reasonText: mp.reasons.map((r) => r.text).join('；'),
    mastered: mp.mastered,
    allPassed: mp.allPassed,
  };
}

interface ModeEntry {
  key: StudyMode;
  label: string;
  desc: string;
  unlocked: boolean;
  passLine: string;
  srs: string;
  limit: number;
  audio: string;
  follow: string;
  extras: string;
  target: string;
}

Page({
  data: {
    modes: [] as ModeEntry[],
    maxMastery: 0,
    practice: null as any,
    todayCount: 0,
    todayLimit: DAILY_LIMIT.basic,
    answered: false,
    lastResult: '',
    loadError: '',
    hasAudio: false,
    seedMode: false,
    masteryView: null as any,
    soft: false,
    softNote: SOFT_LIMIT.note,
  },

  onShow(this: any) {
    this.refresh();
  },

  onHide() {
    // tabBar 切换时页面不卸载：显式停止发音，避免离开后仍继续播放
    stopWord();
  },

  async refresh(this: any) {
    const progress = getProgressMap();
    const ids = Object.keys(progress);
    let maxMastery = 0;
    let legacyCount = 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (const id of ids) {
      const p = progress[id];
      if (p.mastery > maxMastery) maxMastery = p.mastery;
      if (p.lastAt >= today.getTime()) legacyCount += 1;
    }
    // 升级兼容：旧数据没有 dc:daily，用 lastAt 估算并取较大值
    const todayCount = Math.max(legacyCount, dailyCount('basic'));
    const unlocked = unlockedModes(maxMastery as any);

    const pool = indexPool();
    let pick = null;
    for (const card of pool) {
      const p = progress[card.id];
      if (!p || p.mastery < 1) {
        pick = card;
        break;
      }
    }
    if (!pick) pick = pool[0];

    let practice = null;
    let loadError = '';
    if (pick) {
      try {
        practice = await cardById(pick.id);
      } catch (err) {
        // 分片未就绪时退回主包种子卡，保证离线首启也能入门练习
        const seeds = seedPool();
        if (seeds.length) practice = seeds[0];
        else loadError = '词库分片加载失败，练习词条暂不可用。';
      }
    }

    const modes: ModeEntry[] = (['basic', 'pro', 'master'] as StudyMode[]).map((key) => {
      const policy = MODE_POLICY[key];
      return {
        key,
        label: policy.label,
        desc:
          key === 'basic'
            ? '单词 + 中文释义，最简单的复习提示'
            : key === 'pro'
            ? '完整卡片信息，加拼写与跟读自评'
            : '听写、造句、易混词辨析全开',        unlocked: unlocked.indexOf(key) >= 0,
        passLine: `${Math.round(PASS_LINE[key] * 100)}%`,
        srs: `${SRS_INTERVALS[key].length} 档`,
        limit: DAILY_LIMIT[key],
        audio: policy.wordAudio ? '有（需接音频包）' : '无',
        follow: FOLLOW_READ[key] === 'off' ? '无' : FOLLOW_READ[key] === 'self' ? '自评' : '自评 0-3 星',
        extras: [
          policy.dictation ? '听写' : '',
          policy.sentence ? '造句' : '',
          policy.confusable ? '辨析' : '',
        ]
          .filter(Boolean)
          .join(' / ') || '—',
        target:
          key === 'pro'
            ? '/pkg-study-pro/pages/install/index'
            : key === 'master'
            ? '/pkg-study-master/pages/install/index'
            : '',
      };
    });

    this.setData({
      modes,
      maxMastery,
      practice,
      seedMode: practice ? cardSourceOf(practice.id) === 'seed' : false,
      hasAudio: practice ? hasAudio(practice.id) : false,
      loadError,
      todayCount,
      todayLimit: DAILY_LIMIT.basic,
      answered: false,
      lastResult: '',
      soft: false,
      masteryView: practice
        ? buildMasteryView(progress[practice.id] || createProgress(practice.id, Date.now()))
        : buildMasteryView(createProgress('placeholder', Date.now())),
    });
    if (practice) autoPlay(practice.id, (reason: string) => toast('发音失败：' + reason));
  },

  onAnswer(this: any, e: any) {
    const ok = e.currentTarget.dataset.ok === '1';
    const card = this.data.practice;
    if (!card) return;
    if (this.data.todayCount >= this.data.todayLimit && !this.data.soft) {
      wx.showModal({
        title: '已达今日上限',
        content: SOFT_LIMIT.note,
        confirmText: '继续',
        cancelText: '休息一下',
        success: (res: any) => {
          if (!res.confirm) return;
          this.setData({ soft: true });
          this.applyBasic(ok);
        },
      });
      return;
    }
    this.applyBasic(ok);
  },

  applyBasic(this: any, ok: boolean) {
    const card = this.data.practice;
    if (!card) return;
    const now = Date.now();
    const base = getProgress(card.id) || createProgress(card.id, now);
    const next = applyAnswer(base, { correct: ok, mode: 'basic', now });
    saveProgress(next);
    markStudiedToday();
    bumpDaily('basic');

    let lastResult = ok ? '答对 +1' : '答错，10 分钟后再来';
    if (ok && next.mastery >= 1 && base.mastery < 1) lastResult = '已解锁进阶模式';
    this.setData({
      answered: true,
      lastResult,
      todayCount: dailyCount('basic'),
      masteryView: buildMasteryView(next),
    });
    if (ok && next.mastery >= 1 && base.mastery < 1) toast('已解锁进阶模式');
  },

  async onNextWord(this: any) {
    const pool = indexPool();
    const current = this.data.practice;
    let idx = 0;
    for (let i = 0; i < pool.length; i++) {
      if (current && pool[i].id === current.id) idx = i;
    }
    const nextLite = pool[(idx + 1) % pool.length];
    try {
      const next = await cardById(nextLite.id);
      if (!next) {
        this.setData({ loadError: '下一张词条未找到，请稍后重试。' });
        return;
      }
      this.setData({
        practice: next,
        seedMode: cardSourceOf(next.id) === 'seed',
        hasAudio: hasAudio(next.id),
        answered: false,
        lastResult: '',
        loadError: '',
        masteryView: buildMasteryView(getProgress(next.id) || createProgress(next.id, Date.now())),
      });
      autoPlay(next.id, (reason: string) => toast('发音失败：' + reason));
    } catch (err) {
      const seeds = seedPool();
      if (!seeds.length) {
        this.setData({ loadError: '下一张词条加载失败，请稍后重试。' });
        return;
      }
      const next = seeds[(idx + 1) % seeds.length];
      this.setData({
        practice: next,
        seedMode: true,
        hasAudio: hasAudio(next.id),
        answered: false,
        lastResult: '',
        loadError: '该词分片未就绪，已切换为离线种子卡。',
        masteryView: buildMasteryView(getProgress(next.id) || createProgress(next.id, Date.now())),
      });
      autoPlay(next.id, (reason: string) => toast('发音失败：' + reason));
    }
  },

  onPlayAudio(this: any) {
    const card = this.data.practice;
    if (!card) return;
    if (!hasAudio(card.id)) {
      toast('该词暂无发音（离线音频覆盖前 1,200 词）');
      return;
    }
    playWord(card.id, (reason: string) => toast('播放失败：' + reason));
  },

  onDictation(this: any) {
    const card = this.data.practice;
    if (!card) return;
    if (!hasAudio(card.id)) {
      toast('该词无发音音频，听写不可用');
      return;
    }
    wx.navigateTo({
      url: `/pages/dictation/index?id=${encodeURIComponent(card.id)}`,
      fail: () => toast('页面打开失败'),
    });
  },

  onOpenMode(this: any, e: any) {
    const key = e.currentTarget.dataset.key as StudyMode;
    const mode = this.data.modes.filter((m: ModeEntry) => m.key === key)[0];
    if (!mode) return;
    if (!mode.unlocked) {
      const need = key === 'pro' ? '入门连续答对 2 次且间隔≥4小时' : '进阶连续答对 3 次且含拼写正确';
      toast('未解锁：' + need);
      return;
    }
    if (key === 'basic') {
      this.refresh();
      return;
    }
    wx.navigateTo({
      url: mode.target + '?id=' + (this.data.practice ? this.data.practice.id : ''),
      fail: () => toast('页面打开失败'),
    });
  },

  onOpenSub(this: any, e: any) {
    const url = e.currentTarget.dataset.url;
    wx.navigateTo({ url });
  },

  onOpenReview() {
    wx.navigateTo({ url: '/pages/review/index', fail: () => toast('页面打开失败') });
  },

  onUnload() {
    stopWord();
    flushAll();
  },
});
