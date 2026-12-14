/* Palette sampled from the reference video (ffmpeg frames + median/quantized sampling). */
window.PAL = {
  stage: { w: 1080, h: 1920 },

  bg: {
    top: '#c8e5f7',
    mid: '#f4efe9',
    bottom: '#f9d7e4',
    pink: '#ffc9dd',
    blue: '#bfe0f8',
    cream: '#fbf3e6',
    ink: '#101018',
    muted: '#6f7280',
    deep: '#1b2fe0',
    deepDark: '#141a6b',
  },

  brand: {
    blue: '#223eeb',
    blueLight: '#4a63ff',
    blueDeep: '#1b2dc8',
    star: '#f7f9ff',
  },

  rarity: {
    common: { a: '#c9ccb4', b: '#8f947c', text: '#ffffff', ink: '#7c8069' },
    rare: { a: '#6fb4ff', b: '#2f6bff', text: '#ffffff', ink: '#2f6bff' },
    epic: { a: '#b985ff', b: '#7b3cff', text: '#ffffff', ink: '#7b3cff' },
    legend: { a: '#ffb03a', b: '#ff5e8a', text: '#ffffff', ink: '#e8763f' },
  },

  gold: { light: '#ffe6a8', mid: '#f6c14b', deep: '#e09a26' },

  confetti: ['#ff4d4d', '#ff9f1c', '#ffd93d', '#6ee36e', '#2ed9c3', '#2e8bff', '#8b5cf6', '#ff5fa2'],

  rainbow: ['#ff4d4d', '#ff9f1c', '#ffd93d', '#6ee36e', '#2ed9c3', '#2e8bff', '#8b5cf6', '#ff5fa2', '#ff7ab8', '#7ce0ff'],

  cards: [
    {
      id: '#3448', word: 'serendipity', phonetic: '/ˌserənˈdɪpəti/',
      meaning: 'n. 意外发现美好事物的能力', rarity: 'legend', tag: '传说 ×3',
      head: ['#eef4b8', '#dcc368', '#c79ad6'], accent: '#ef9d24', mascot: 'star', hero: true,
    },
    {
      id: '#2298', word: 'gravity', phonetic: '/ˈɡrævəti/',
      meaning: 'n. 重力；严重性', rarity: 'rare', tag: '稀有 +1',
      head: ['#cfe0ff', '#9fb9ff', '#94a2e6'], accent: '#3f6ee8', mascot: 'drop',
    },
    {
      id: '#0520', word: 'harbor', phonetic: '/ˈhɑːbə(r)/',
      meaning: 'n. 港湾  vt. 怀有', rarity: 'common', tag: '常见',
      head: ['#e2f4c9', '#b3dd8c', '#8ec9b2'], accent: '#54a95c', mascot: 'blob',
    },
    {
      id: '#0668', word: 'mosaic', phonetic: '/məʊˈzeɪɪk/',
      meaning: 'n. 马赛克；拼贴画', rarity: 'epic', tag: '史诗 ×2',
      head: ['#fbd4f7', '#e7a4e6', '#c08fe6'], accent: '#a94fd0', mascot: 'petal',
    },
    {
      id: '#0920', word: 'ember', phonetic: '/ˈembə(r)/',
      meaning: 'n. 余烬；残存的情感', rarity: 'rare', tag: '稀有 +2',
      head: ['#ffedd2', '#ffc78f', '#ffa98c'], accent: '#e97e2b', mascot: 'triangle',
    },
  ],
};

window.LAYOUT = {
  cx: 540,
  packY: 1035,
  packW: 460,
  packH: 702,
  cardW: 292,
  cardH: 335,
  fanY: 1050,
  heroY: 1055,
};
