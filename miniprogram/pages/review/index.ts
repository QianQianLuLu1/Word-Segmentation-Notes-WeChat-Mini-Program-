import { getWrong, clearWrong, flushAll } from '../../services/storage';

Page({
  data: {
    list: [] as any[],
  },

  onShow(this: any) {
    this.setData({ list: getWrong() });
  },

  onClear() {
    wx.showModal({
      title: '清空错题本',
      content: '仅清除本机错题记录，不影响学习进度。',
      success: (res: any) => {
        if (!res.confirm) return;
        clearWrong();
        this.setData({ list: [] });
      },
    });
  },

  onBack() {
    flushAll();
    wx.navigateBack({ delta: 1 });
  },

  onUnload() {
    flushAll();
  },
});
