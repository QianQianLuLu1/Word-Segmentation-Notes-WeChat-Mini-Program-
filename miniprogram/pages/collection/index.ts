import { shardList, shardCards, indexCount, pendingSeedCards, seedCardsByShard, SEED_COUNT } from '../../services/data';
import { getProgressMap } from '../../services/storage';
import type { WordCard } from '../../models/word';

interface ShardView {
  name: string;
  level: string;
  range: string;
  words: number;
  rarity: number[];
  loaded: boolean;
}

Page({
  data: {
    shards: [] as ShardView[],
    expanded: '',
    loading: '',
    error: '',
    total: indexCount(),
    owned: 0,
    seedCount: SEED_COUNT,
    seedMerged: 0,
    seedExpanded: false,
    seedList: [] as any[],
    fallbackSeed: '',
    list: [] as any[],
    selected: null as any,
  },

  onShow(this: any) {
    this.refresh();
  },

  refresh(this: any) {
    const progress = getProgressMap();
    this.setData({
      shards: shardList(),
      owned: Object.keys(progress).length,
      total: indexCount(),
      seedCount: SEED_COUNT,
      seedMerged: SEED_COUNT - pendingSeedCards().length,
    });
    if (this.data.expanded) this.loadShard(this.data.expanded, false);
    if (this.data.seedExpanded) this.setData({ seedList: this.decorate(pendingSeedCards()) });
  },

  decorate(this: any, cards: WordCard[]) {
    const progress = getProgressMap();
    return cards.map((card: WordCard) => {
      const p = progress[card.id];
      return { ...card, mastery: p ? p.mastery : 0, count: p ? p.count : 0 };
    });
  },

  onToggleSeed(this: any) {
    if (this.data.seedExpanded) {
      this.setData({ seedExpanded: false });
      return;
    }
    this.setData({
      seedExpanded: true,
      expanded: '',
      fallbackSeed: '',
      seedList: this.decorate(pendingSeedCards()),
      seedMerged: SEED_COUNT - pendingSeedCards().length,
      error: '',
    });
  },

  async onToggle(this: any, e: any) {
    const name = e.currentTarget.dataset.name;
    if (this.data.expanded === name) {
      this.setData({ expanded: '', list: [], fallbackSeed: '' });
      return;
    }
    this.setData({ seedExpanded: false });
    await this.loadShard(name, true);
  },

  onSelectSeed(this: any, e: any) {
    const id = e.currentTarget.dataset.id;
    let selected = null;
    for (const card of this.data.seedList) {
      if (card.id === id) selected = card;
    }
    this.setData({ selected });
  },

  async loadShard(this: any, name: string, expand: boolean) {
    this.setData({ loading: name, error: '' });
    try {
      const cards = await shardCards(name);
      this.setData({
        list: this.decorate(cards),
        expanded: expand ? name : this.data.expanded,
        fallbackSeed: '',
        seedMerged: SEED_COUNT - pendingSeedCards().length,
        loading: '',
        shards: shardList(),
      });
    } catch (err) {
      // 分片未就绪时退回该分片内的主包种子卡，不展示空白
      const seeds = seedCardsByShard(name);
      this.setData({
        loading: '',
        expanded: seeds.length ? name : this.data.expanded,
        fallbackSeed: seeds.length ? name : '',
        list: seeds.length ? this.decorate(seeds) : [],
        error: seeds.length
          ? `分片 ${name} 暂未下载，已展示离线种子卡 ${seeds.length} 张；完整词库联网后可加载。`
          : `分片加载失败：${name}。该分包可能尚未下载完成，请联网后再试。`,
        shards: shardList(),
      });
    }
  },

  onSelect(this: any, e: any) {
    const id = e.currentTarget.dataset.id;
    let selected = null;
    for (const card of this.data.list) {
      if (card.id === id) selected = card;
    }
    this.setData({ selected });
  },

  onClose(this: any) {
    this.setData({ selected: null });
  },

  // 详情浮层打开时吞掉遮罩上的滑动，避免列表跟着滚动（事件捕获层写法）
  onSheetTouchMove() {},
});
