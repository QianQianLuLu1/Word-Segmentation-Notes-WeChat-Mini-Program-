import { safeNavigateBack } from '../../../utils/page';

Page({
  data: {
    title: "CET-4 · D–L",
    desc: "词库分片，含 D–L 开头的 CET-4 单词。由 scripts/build-data.mjs 生成。",
  },
  onBack() {
    safeNavigateBack();
  },
});
