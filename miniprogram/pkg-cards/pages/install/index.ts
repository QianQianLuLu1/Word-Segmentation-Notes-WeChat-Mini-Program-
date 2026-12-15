import { safeNavigateBack } from '../../../utils/page';

Page({
  data: {
    budget: '1.55 MB',
    items: [
      'SSR 专属卡面 6 张（750×1050 webp，约 120KB/张）',
      '高光序列 12 帧（512×512 webp，约 144KB）',
      '稀有度描边贴图（1024×1024 图集，约 90KB）',
    ],
    note: '当前项目全部卡面由 Canvas 2D 代码绘制（渐变 + 文字），不含任何二进制图片。',
  },
  onBack() {
    safeNavigateBack();
  },
});
