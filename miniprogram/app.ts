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

App({
  globalData,
  onLaunch() {
    const meta = loadMeta();
    globalData.lowMotion = !!meta.lowMotion;
    globalData.audioEnabled = !!meta.audioEnabled;
    globalData.lastDrawId = meta.lastDrawId || '';
    saveMeta({ launchedAt: Date.now() });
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
