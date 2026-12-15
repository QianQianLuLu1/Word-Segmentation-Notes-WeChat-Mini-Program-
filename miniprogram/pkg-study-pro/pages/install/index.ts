import { safeNavigateBack } from '../../../utils/page';

Page({
  data: {
    passLine: '75%',
    srs: '5 档',
    daily: 40,
    items: [
      { name: '拼写测试', desc: '给首字母提示，完整例句 + 即时判定', url: '/pkg-study-pro/pages/spell/index?hint=1&mode=pro' },
      { name: '跟读自评', desc: '录音回放 + 自评“像不像”，不做 AI 评分', url: '/pkg-study-pro/pages/follow/index' },
    ],
  },
  onOpen(e: any) {
    wx.navigateTo({ url: e.currentTarget.dataset.url });
  },
  onBack() {
    safeNavigateBack();
  },
});
