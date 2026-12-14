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
  onOpen(e: any) {
    wx.navigateTo({ url: e.currentTarget.dataset.url });
  },
  onBack() {
    wx.navigateBack({ delta: 1 });
  },
});
