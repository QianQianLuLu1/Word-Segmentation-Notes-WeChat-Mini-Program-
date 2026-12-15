import { safeNavigateBack } from '../../../utils/page';

Page({
  data: {
    title: "CET-6 · A–F",
    desc: "词库分片，含 A–F 开头的 CET-6 新增词。由 scripts/build-data.mjs 生成。",
  },
  onBack() {
    safeNavigateBack();
  },
});
