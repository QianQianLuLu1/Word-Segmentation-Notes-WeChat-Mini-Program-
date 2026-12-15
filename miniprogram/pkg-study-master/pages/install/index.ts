import { AUDIO_MANIFEST } from '../../../data/audio-manifest';
import { safeNavigateBack } from '../../../utils/page';

/**
 * 精通入口没有「当前词条」上下文：听写页必须带 id 才能工作，
 * 这里默认落到音频清单里的第一个词（清单按构建顺序稳定），避免入口直接进入「缺少单词 id」错误态。
 */
const DEFAULT_DICTATION_ID = Object.keys(AUDIO_MANIFEST)[0] || '';

Page({
  data: {
    passLine: '85%',
    srs: '7 档',
    daily: 25,
    items: [
      { name: '听写', desc: '先播发音，再拼写；近 5 次 ≥80%', url: '/pages/dictation/index' },
      { name: '全空白拼写', desc: '不给首字母，独立完成拼写', url: '/pkg-study-pro/pages/spell/index?hint=0&mode=master' },
      { name: '造句', desc: '原创题库，3 选 1 连接词', url: '/pkg-study-master/pages/sentence/index' },
      { name: '易混词辨析', desc: '词库相似度生成，2 选 1', url: '/pkg-study-master/pages/confusable/index' },
    ],
  },
  onLoad(this: any) {
    if (!DEFAULT_DICTATION_ID) return;
    const items = this.data.items.map((item: any) =>
      item.name === '听写'
        ? { ...item, url: `/pages/dictation/index?id=${encodeURIComponent(DEFAULT_DICTATION_ID)}` }
        : item,
    );
    this.setData({ items });
  },
  onOpen(e: any) {
    wx.navigateTo({ url: e.currentTarget.dataset.url });
  },
  onBack() {
    safeNavigateBack();
  },
});
