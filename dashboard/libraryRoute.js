// 资料库的网址规则：library.html#分区/栏目/编号，例如 #game/npc/12。
// 每一页都有自己的网址，因此可以收藏、后退，也能从开发页面直接打开。

// 各分区的栏目，第一个为默认栏目
export const SECTIONS = {
  game: ['role', 'npc', 'item', 'script', 'scene', 'shop', 'growth'],
  battle: ['enemy', 'team', 'magic', 'poison', 'pos', 'abc', 'f', 'fire', 'data10'],
  image: ['rgm', 'mgo', 'fbp', 'gop', 'pic', 'ball', 'msg', 'wor16', 'word', 'rng', 'music', 'sounds', 'sound', 'palette']
};

// 每种对象所在的分区与栏目，资料库与检查器用它互相跳转
export const OBJECT_PAGES = {
  role: ['game', 'role'], npc: ['game', 'npc'], item: ['game', 'item'], script: ['game', 'script'], scene: ['game', 'scene'], store: ['game', 'shop'],
  enemy: ['battle', 'enemy'], team: ['battle', 'team'], magic: ['battle', 'magic'], poison: ['battle', 'poison']
};

export function formatRoute(section, tab, id) {
  return '#' + [section, tab, id].filter((part) => part !== undefined && part !== null).join('/');
}

// 无法识别的分区回到第一个分区；无法识别的栏目、编号为 null
export function parseRoute(hash) {
  const [section, tab, id] = hash.replace(/^#/, '').split('/');
  if (!Object.hasOwn(SECTIONS, section)) return { section: 'game', tab: null, id: null };
  if (!SECTIONS[section].includes(tab)) return { section, tab: null, id: null };
  return { section, tab, id: /^\d{1,6}$/.test(id) ? Number(id) : null };
}

// 浏览记录：当前分区，以及各分区停留的栏目和各栏目选中的编号，切走再切回来时保持原样
export const emptyVisit = {
  section: 'game',
  pages: Object.fromEntries(Object.entries(SECTIONS).map(([section, tabs]) => [section, { tab: tabs[0], ids: {} }]))
};

// 打开一个网址后的浏览记录；网址没写的部分沿用之前的
export function visit(previous, { section, tab, id }) {
  const page = previous.pages[section];
  const next = {
    tab: tab ?? page.tab,
    ids: id === null ? page.ids : { ...page.ids, [tab]: id }
  };
  return { section, pages: { ...previous.pages, [section]: next } };
}
