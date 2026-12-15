import { getGachaState, getProgressMap, getStats } from '../../services/storage';
import { DATA_STATUS } from '../../services/data';
import { DAILY_LIMIT } from '../../constants/index';
import { toast } from '../../utils/page';

Page({
  data: {
    total: 0,
    learned: 0,
    mastered: 0,
    days: 0,
    words: DATA_STATUS.wordCount,
    fullWords: DATA_STATUS.fullWordCount,
    seedWords: DATA_STATUS.seedCount,
    pity: '5 / 25 / 80',
    rate: '52% / 30% / 14% / 4%',
    limits: `${DAILY_LIMIT.basic} / ${DAILY_LIMIT.pro} / ${DAILY_LIMIT.master}`,
  },

  onShow(this: any) {
    const stats = getStats();
    const progress = getProgressMap();
    const ids = Object.keys(progress);
    let mastered = 0;
    for (const id of ids) {
      if (progress[id].mastery >= 3) mastered += 1;
    }
    const gacha = getGachaState();
    this.setData({
      total: gacha.total,
      learned: ids.length,
      mastered,
      days: stats.days.length,
    });
  },

  onSingle(this: any) {
    wx.navigateTo({ url: '/pages/pack/index?mode=single', fail: () => toast('页面打开失败') });
  },

  onFive(this: any, e: any) {
    const fast = e.currentTarget.dataset.fast ? '1' : '0';
    wx.navigateTo({ url: `/pages/pack/index?mode=five&fast=${fast}`, fail: () => toast('页面打开失败') });
  },

  onCollection(this: any) {
    wx.switchTab({ url: '/pages/collection/index' });
  },

  onStudy(this: any) {
    wx.switchTab({ url: '/pages/study/index' });
  },

  onResources(this: any) {
    wx.navigateTo({ url: '/pages/resources/index', fail: () => toast('页面打开失败') });
  },
});
