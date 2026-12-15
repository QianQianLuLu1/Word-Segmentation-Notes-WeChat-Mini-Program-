import { safeNavigateBack } from '../../../utils/page';

Page({
  data: {
    title: "CET-4 · S–Z",
    desc: "词库分片，含 S–Z 开头的 CET-4 单词。由 scripts/build-data.mjs 生成。",
  },
  onBack() {
    safeNavigateBack();
  },
});
