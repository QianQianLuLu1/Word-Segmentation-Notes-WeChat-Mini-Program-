import { flushAll, loadMeta, saveMeta } from './services/storage';

interface GlobalData {
  lowMotion: boolean;
  audioEnabled: boolean;
  lastDrawId: string;
}

const globalData: GlobalData = {
  lowMotion: false,
  audioEnabled: false,
  lastDrawId: '',
};

// 热更新提示：只在首次启动注册一次。旧基础库没有该能力时直接跳过，
// 不阻塞启动、不发起任何网络请求，下载失败也不打扰用户。
let updatePromptRegistered = false;
function setupUpdatePrompt() {
  if (updatePromptRegistered) return;
  updatePromptRegistered = true;
  const updateManager = wx.getUpdateManager ? wx.getUpdateManager() : null;
  if (!updateManager) return;
  updateManager.onUpdateReady(() => {
    wx.showModal({
      title: '发现新版本',
      content: '新版本已准备好，是否重启使用？',
      success(res) {
        if (res.confirm) updateManager.applyUpdate();
      },
    });
  });
  updateManager.onUpdateFailed(() => {
    // 下载失败静默处理：只留日志，下次启动由系统重新检查。
    console.warn('[app] update download failed');
  });
}

App({
  globalData,
  onLaunch() {
    const meta = loadMeta();
    globalData.lowMotion = !!meta.lowMotion;
    globalData.audioEnabled = !!meta.audioEnabled;
    globalData.lastDrawId = meta.lastDrawId || '';
    saveMeta({ launchedAt: Date.now() });
    setupUpdatePrompt();
  },
  onShow() {
    // 完全离线：不注册任何网络监听、不做任何请求。
  },
  onHide() {
    // 存储层写入是 500ms 节流落盘；切后台时会挂起定时器，这里强制落盘一次。
    flushAll();
  },
  onError(error: string) {
    // 全局脚本错误：保留到控制台 / 真机日志，避免被框架静默吞掉。
    console.error('[app] onError:', error);
  },
  onUnhandledRejection(res: WechatMiniprogram.OnUnhandledRejectionListenerResult) {
    // 全局未处理的 Promise 拒绝：记录原因，便于资源自检页排查分包 / 音频加载问题。
    console.error('[app] onUnhandledRejection:', res && res.reason ? res.reason : res);
  },
  onMemoryWarning(res: WechatMiniprogram.OnMemoryWarningListenerResult) {
    // 内存告警时先把脏数据落盘，减少被系统清理时的数据丢失。
    flushAll();
    console.warn('[app] onMemoryWarning level=' + ((res && res.level) || 'unknown'));
  },
});
