import { clearAll, getStats, loadMeta, saveMeta, flushAll } from '../../services/storage';
import { DATA_STATUS } from '../../services/data';
import { audioCoverage } from '../../services/audio';
import { DAILY_LIMIT, PITY, RARITY_RATE, UNLOCK } from '../../constants/index';
import { toast } from '../../utils/page';

Page({
  data: {
    audioEnabled: false,
    lowMotion: false,
    version: '0.1.0',
    words: DATA_STATUS.wordCount,
    fullWords: DATA_STATUS.fullWordCount,
    audioWords: audioCoverage().words,
    audioVoice: audioCoverage().voice,
    rateRows: [
      { label: 'N', value: Math.round(RARITY_RATE.N * 100) + '%' },
      { label: 'R', value: Math.round(RARITY_RATE.R * 100) + '%' },
      { label: 'SR', value: Math.round(RARITY_RATE.SR * 100) + '%' },
      { label: 'SSR', value: Math.round(RARITY_RATE.SSR * 100) + '%' },
    ],
    pityRows: [
      { label: 'R 及以上', value: PITY.r + ' 抽内' },
      { label: 'SR 及以上', value: PITY.sr + ' 抽内' },
      { label: 'SSR', value: PITY.ssr + ' 抽内' },
    ],
    limitRows: [
      { label: '入门', value: DAILY_LIMIT.basic + ' 张/日' },
      { label: '进阶', value: DAILY_LIMIT.pro + ' 张/日' },
      { label: '精通', value: DAILY_LIMIT.master + ' 张/日' },
    ],
    unlockText: `入门连对 ${UNLOCK.proStreak} 次（间隔 ≥ ${UNLOCK.proGapHours} 小时）解锁进阶；进阶连对 ${UNLOCK.masterStreak} 次且含拼写正确解锁精通`,
    studyDays: 0,
  },

  onShow(this: any) {
    const meta = loadMeta();
    const stats = getStats();
    this.setData({
      audioEnabled: !!meta.audioEnabled,
      lowMotion: !!meta.lowMotion,
      studyDays: stats.days.length,
    });
  },

  onAudioChange(this: any, e: any) {
    const value = !!e.detail.value;
    saveMeta({ audioEnabled: value });
    this.setData({ audioEnabled: value });
    toast(value ? '自动发音已开启：卡片与学习页会自动播放' : '自动发音已关闭');
  },

  onLowMotionChange(this: any, e: any) {
    const value = !!e.detail.value;
    saveMeta({ lowMotion: value });
    this.setData({ lowMotion: value });
    toast(value ? '低动态模式：演出将走 L2 降级' : '已恢复完整演出');
  },

  onClear(this: any) {
    wx.showModal({
      title: '清空学习数据',
      content: '将删除已获得词、学习进度、抽卡记录与保底计数，不可恢复。',
      success: (res: any) => {
        if (!res.confirm) return;
        clearAll();
        this.setData({ studyDays: 0 });
        toast('已清空');
      },
    });
  },

  onOpenSub(this: any, e: any) {
    wx.navigateTo({ url: e.currentTarget.dataset.url });
  },

  onAbout(this: any) {
    wx.showModal({
      title: '关于拆词记',
      content:
        '离线单词卡小程序。动画由自研 Canvas 2D 引擎绘制，未使用 pack-opener 运行时；词库按分包懒加载，发音为 1,200 词离线音频。',
      showCancel: false,
    });
  },

  onUnload() {
    flushAll();
  },
});
