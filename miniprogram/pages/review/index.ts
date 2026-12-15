import { getWrong, clearWrong, flushAll } from '../../services/storage';
import { safeNavigateBack } from '../../utils/page';

Page({
  data: {
    list: [] as any[],
  },

  onShow(this: any) {
    // wx:key 必须唯一且稳定：at 是毫秒时间戳，同毫秒写入会撞 key。
    // pushWrong 已保证 (kind, id) 不重复，这里用二者拼出的 key 代替 at。
    const list = getWrong().map((w: any) => ({ ...w, key: `${w.kind}:${w.id}` }));
    this.setData({ list });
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
    safeNavigateBack();
  },

  onUnload() {
    flushAll();
  },
});
