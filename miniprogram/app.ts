import { loadMeta, saveMeta } from './services/storage';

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
});
