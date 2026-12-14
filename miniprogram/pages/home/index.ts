import { getGachaState, getProgressMap, getStats } from '../../services/storage';
import { DATA_STATUS } from '../../services/data';
import { DAILY_LIMIT } from '../../constants/index';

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
    wx.navigateTo({ url: '/pages/pack/index?mode=single' });
  },

  onFive(this: any, e: any) {
    const fast = e.currentTarget.dataset.fast ? '1' : '0';
    wx.navigateTo({ url: `/pages/pack/index?mode=five&fast=${fast}` });
  },

  onCollection(this: any) {
    wx.switchTab({ url: '/pages/collection/index' });
  },

  onStudy(this: any) {
    wx.switchTab({ url: '/pages/study/index' });
  },

  onResources(this: any) {
    wx.navigateTo({ url: '/pages/resources/index' });
  },

  onTapCard(this: any, e: any) {
    const id = e.currentTarget.dataset.id;
    const progress = getProgressMap()[id];
    wx.showModal({
      title: '样例卡片',
      content: `词库共 ${DATA_STATUS.wordCount} 词（CET-4 ${DATA_STATUS.cet4} / CET-6 ${DATA_STATUS.cet6}），分 ${DATA_STATUS.shards} 个分片懒加载；当前卡片进度 mastery=${progress ? progress.mastery : 0}。`,
      showCancel: false,
    });
  },
});
