import { cardById, indexPool } from '../../../services/data';
import { getProgressMap, getProgress, saveProgress, markStudiedToday, bumpDaily, dailyCount, flushAll, loadMeta } from '../../../services/storage';
import { DAILY_LIMIT, SOFT_LIMIT } from '../../../services/study';
import { createProgress } from '../../../models/progress';
import { recordFollow } from '../../../services/study';
import { pickQueue } from '../../../services/session';
import { hasAudio, playWord } from '../../../services/audio';
import type { WordCard } from '../../../models/word';
import { safeNavigateBack } from '../../../utils/page';

const NEED = 8;

/**
 * RecorderManager 是全局唯一实例，且官方未提供 offStop / offError / offInterruptionBegin，
 * 每个页面实例都注册一次回调会不断叠加（并向已卸载页面 setData），
 * 因此只在模块级注册一次，再分发给当前页面。
 */
let recorderBound = false;
let stopHandler: ((res: any) => void) | null = null;
let errorHandler: ((err: any) => void) | null = null;
let interruptionHandler: (() => void) | null = null;

function bindRecorder(recorder: any): void {
  if (recorderBound) return;
  recorderBound = true;
  recorder.onStop((res: any) => {
    if (stopHandler) stopHandler(res);
  });
  recorder.onError((err: any) => {
    if (errorHandler) errorHandler(err);
  });
  // 录音被微信语音/通话或系统音频占用打断时只会触发本回调（不会走 onStop），
  // 页面据此回到非录音态，否则 UI 会一直停在「停止录音」。
  recorder.onInterruptionBegin(() => {
    if (interruptionHandler) interruptionHandler();
  });
}

/**
 * 录音错误分流：官方隐私接口未声明时报 errno 112（api scope is not declared in the privacy
 * agreement），授权被拒时报 103 / 104；这两类与「设备/参数错误」的处理方式完全不同，
 * 不能都提示「请检查麦克风」。
 */
function recordErrorText(err: any): string {
  const msg = String((err && (err.errMsg || err.message)) || '');
  const code = String((err && (err.errno || err.errCode)) || '');
  if (code === '112' || /privacy api banned|not declared in the privacy/i.test(msg)) {
    return '录音不可用：后台未声明麦克风隐私用途';
  }
  if (code === '103' || code === '104' || /privacy|auth|permission|deny|denied/i.test(msg)) {
    return '录音失败：需先同意隐私协议并授权麦克风';
  }
  return '录音失败，请检查麦克风';
}

Page({
  data: {
    card: null as WordCard | null,
    queue: [] as string[],
    idx: 0,
    loading: true,
    error: '',
    recording: false,
    recPath: '',
    playing: false,
    judged: false,
    likeIt: false,
    feedback: '',
    score: 0,
    done: false,
    hasAudio: false,
    permDenied: false,
    today: 0,
    limit: DAILY_LIMIT.pro,
    soft: false,
    softNote: SOFT_LIMIT.note,
  },

  recorder: null as any,
  player: null as any,
  alive: true,

  onLoad(this: any) {
    this.player = wx.createInnerAudioContext();
    this.player.onEnded(() => this.setData({ playing: false }));
    // RecorderManager 是全局单例且官方未提供 offStop / offError，无法移除监听：
    // 监听在模块级只注册一次，本页只登记自己的派发目标，卸载时摘除，避免对已销毁页面 setData。
    this.recorder = wx.getRecorderManager();
    bindRecorder(this.recorder);
    this.onRecStop = (res: any) => {
      if (!this.alive) return;
      this.setData({ recording: false, recPath: res.tempFilePath, judged: false });
    };
    this.onRecError = (err: any) => {
      if (!this.alive) return;
      this.setData({ recording: false });
      wx.showToast({ title: recordErrorText(err), icon: 'none' });
    };
    this.onRecInterruption = () => {
      if (!this.alive) return;
      this.setData({ recording: false });
      wx.showToast({ title: '录音被系统打断，请重新录制', icon: 'none' });
    };
    stopHandler = this.onRecStop;
    errorHandler = this.onRecError;
    interruptionHandler = this.onRecInterruption;
    const queue = pickQueue('pro', NEED, Date.now(), getProgressMap(), indexPool());
    const today = dailyCount('pro');
    this.setData({ queue, today });
    if (today >= DAILY_LIMIT.pro) {
      wx.showModal({
        title: '已达今日上限',
        content: SOFT_LIMIT.note,
        confirmText: '继续',
        cancelText: '返回',
        success: (res: any) => {
          if (res.confirm) this.setData({ soft: true });
          else safeNavigateBack();
        },
      });
    }
    this.loadCurrent();
  },

  async loadCurrent(this: any) {
    const id = this.data.queue[this.data.idx];
    if (!id) {
      this.setData({ done: true, loading: false });
      return;
    }
    try {
      const card = await cardById(id);
      if (!card) throw new Error('empty');
      this.setData({
        card,
        loading: false,
        recording: false,
        recPath: '',
        judged: false,
        likeIt: false,
        feedback: '',
        hasAudio: hasAudio(card.id),
      });
      if (loadMeta().audioEnabled && hasAudio(card.id)) this.playWord();
    } catch (err) {
      this.setData({ error: '词库分片加载失败，请重试。', loading: false });
    }
  },

  playWord(this: any) {
    const card = this.data.card;
    if (!card) return;
    if (!hasAudio(card.id)) {
      wx.showToast({ title: '该词暂无离线发音', icon: 'none' });
      return;
    }
    playWord(card.id, (reason: string) => wx.showToast({ title: '播放失败：' + reason, icon: 'none' }));
  },

  startRecord(this: any) {
    wx.getSetting({
      success: (res: any) => {
        const state = res.authSetting && res.authSetting['scope.record'];
        if (state === false) {
          this.guidePermission();
          return;
        }
        if (state === true) {
          this.doRecord();
          return;
        }
        wx.authorize({
          scope: 'scope.record',
          success: () => this.doRecord(),
          fail: () => this.guidePermission(),
        });
      },
      fail: () => this.guidePermission(),
    });
  },

  doRecord(this: any) {
    if (this.data.recording) {
      this.recorder.stop();
      return;
    }
    this.setData({ recording: true, recPath: '', judged: false, feedback: '' });
    this.recorder.start({
      duration: 15000,
      format: 'mp3',
      sampleRate: 22050,
      numberOfChannels: 1,
      encodeBitRate: 48000,
    });
  },

  guidePermission(this: any) {
    this.setData({ permDenied: true });
    wx.showModal({
      title: '需要麦克风权限',
      content: '跟读只在本机录音与回放，不上传。请在设置中允许录音后重试。',
      confirmText: '去设置',
      cancelText: '先不录',
      success: (res: any) => {
        if (!res.confirm) return;
        wx.openSetting({
          success: (r: any) => {
            if (r.authSetting && r.authSetting['scope.record']) {
              this.setData({ permDenied: false });
              this.doRecord();
            }
          },
        });
      },
    });
  },

  playRecording(this: any) {
    if (!this.data.recPath) return;
    this.player.stop();
    this.player.src = this.data.recPath;
    this.player.play();
    this.setData({ playing: true });
  },

  onSelf(this: any, e: any) {
    if (!this.data.card) return;
    const like = e.currentTarget.dataset.like === '1';
    const now = Date.now();
    const card = this.data.card;
    let p = getProgress(card.id) || createProgress(card.id, now);
    p = recordFollow(p, like);
    p.lastAt = now;
    saveProgress(p);
    markStudiedToday();
    bumpDaily('pro');
    this.setData({
      judged: true,
      likeIt: like,
      feedback: like ? '已记录：像（自评）' : '已记录：不太像（自评）',
      score: this.data.score + (like ? 1 : 0),
    });
  },

  onNext(this: any) {
    if (this.data.idx + 1 >= this.data.queue.length) {
      this.setData({ done: true });
      return;
    }
    this.setData({ idx: this.data.idx + 1 });
    this.loadCurrent();
  },

  onBack() {
    flushAll();
    safeNavigateBack();
  },

  onUnload(this: any) {
    this.alive = false;
    // RecorderManager 无法 offStop/offError/offInterruptionBegin：先摘掉分发目标再 stop，避免回调打到已卸载页面
    if (stopHandler === this.onRecStop) stopHandler = null;
    if (errorHandler === this.onRecError) errorHandler = null;
    if (interruptionHandler === this.onRecInterruption) interruptionHandler = null;
    try {
      if (this.data.recording) this.recorder.stop();
      if (this.player) this.player.destroy();
    } catch (e) {
      // ignore
    }
    this.player = null;
    this.recorder = null;
    flushAll();
  },
});
