import { safeNavigateBack } from '../../../utils/page';

Page({
  data: {
    title: "发音包 B",
    desc: "第 601–1200 个高频词的离线发音（Piper, en_US-libritts_r-medium）。",
  },
  onBack() {
    safeNavigateBack();
  },
});
