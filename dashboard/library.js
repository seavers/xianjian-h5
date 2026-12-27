// library.html 的入口：下载原版资源、解析数据表，然后显示资料。不启动游戏。
import { loadGameTables } from '../js/data/gameTables.js';
import { ready } from '../js/resources/loader.js';
import { ImageExplorerApp } from './imageExplorer.js';
import { GrowthPage } from './library/growthPage.js';
import { ObjectPage } from './library/objectPage.js';
import { PositionPage, SpritePage } from './library/spritePages.js';
import { OBJECT_PAGES, emptyVisit, formatRoute, parseRoute, visit } from './libraryRoute.js';
import { formatScene, usePlaces } from './places.js';
import { DEFAULT_LINKS, LinkContext } from './ui/links.js';
import { React, ReactDOM, html } from './ui/react.js';
import { SearchBox, searchEntries } from './ui/searchBox.js';
import { FLASH_FILE } from './ui/spritePack.js';

const { useEffect, useMemo, useReducer, useSyncExternalStore } = React;

// 盖在游戏上打开时，自己所在的 iframe 元素；单独打开时为 null。约定见 libraryFrame.js
const host = window.frameElement;
const onToggle = (listener) => {
  host?.addEventListener('library-toggle', listener);
  return () => host?.removeEventListener('library-toggle', listener);
};
const isShown = () => !host || !/** @type {HTMLElement} */ (host).hidden;
if (host) {
  const button = document.getElementById('library-close');
  button.hidden = false;
  button.addEventListener('click', () => host.dispatchEvent(new Event('library-close')));
  document.body.classList.add('is-embedded');
}

const objects = (label, kind) => ({ label, View: (props) => html`<${ObjectPage} key=${kind} kind=${kind} ...${props} />` });
const sprites = (label, file) => ({ label, View: (props) => html`<${SpritePage} key=${file} file=${file} ...${props} />` });

const SECTIONS = {
  game: { label: '游戏资料', tabs: {
    role: objects('角色', 'role'), npc: objects('物件', 'npc'), item: objects('物品', 'item'), script: objects('脚本', 'script'),
    scene: objects('场景', 'scene'), shop: objects('商店', 'store'), growth: { label: '成长', View: GrowthPage }
  } },
  battle: { label: '战斗资料', tabs: {
    enemy: objects('敌人', 'enemy'), team: objects('敌队', 'team'), magic: objects('仙术', 'magic'), poison: objects('毒', 'poison'),
    pos: { label: '敌人站位', View: PositionPage }, abc: sprites('敌人贴图', 'abc.mkf'), f: sprites('角色战斗贴图', 'f.mkf'),
    fire: sprites('仙术特效', 'fire.mkf'), data10: sprites('刀光与闪光', FLASH_FILE)
  } },
  image: { label: '图片与音乐', tabs: {
    rgm: { label: '头像' }, mgo: { label: '人物动作' }, fbp: { label: '整屏图画' }, gop: { label: '地图图块' }, pic: { label: '界面与效果' }, ball: { label: '物品图标' },
    msg: { label: '对白' }, wor16: { label: '点阵字库' }, word: { label: '名称表' }, rng: { label: '过场动画' },
    music: { label: '音乐' }, sounds: { label: '系统音效' }, sound: { label: '游戏音效' }, palette: { label: '调色板' }
  } }
};

const go = (section, tab, id) => { location.hash = formatRoute(section, tab, id); };
const openHash = (visited, hash) => visit(visited, parseRoute(hash));

// 卡片里的链接跳到对应的页面；这里的数据不会变，取一次即可
const links = { ...DEFAULT_LINKS, open: (kind, id) => go(...OBJECT_PAGES[kind], id), useData: (read, deps) => useMemo(read, deps), formatScene };

const search = (text) => searchEntries(text, links.open);

function LibraryApp() {
  const [visited, open] = useReducer(openHash, openHash(emptyVisit, location.hash));
  usePlaces();
  const isVisible = useSyncExternalStore(onToggle, isShown); // 收起后停掉正在试听的音乐
  useEffect(() => {
    const onHashChange = () => open(location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const { section } = visited;
  const { tab, ids } = visited.pages[section];
  const { tabs } = SECTIONS[section];
  const { View } = tabs[tab];
  return html`
    <nav id="library-nav">
      <h1>仙剑奇侠传 资料库</h1>
      ${Object.entries(SECTIONS).map(([key, { label }]) => html`<a key=${key} href=${formatRoute(key)} class=${section === key ? 'is-on' : ''}>${label}</a>`)}
      <${SearchBox} search=${search} placeholder="搜索名字、编号、台词" />
      ${!host && html`<a href="play.html" target="_blank">开始游戏</a>
      <a href="studio.html" target="_blank">研究工作台</a>`}
    </nav>
    <nav class="library-tabs">${Object.entries(tabs).map(([key, { label }]) => html`<a key=${key} href=${formatRoute(section, key)} class=${tab === key ? 'is-on' : ''}>${label}</a>`)}</nav>
    ${View && html`<${LinkContext.Provider} value=${links}><${View} id=${ids[tab]} onOpen=${(id) => go(section, tab, id)} /></${LinkContext.Provider}>`}
    <${ImageExplorerApp} isActive=${section === 'image' && isVisible} ...${visited.pages.image} go=${(imageTab, id) => go('image', imageTab, id)} />
  `;
}

ready(() => {
  loadGameTables();
  document.getElementById('info').style.display = 'none';
  ReactDOM.createRoot(document.getElementById('library-root')).render(html`<${LibraryApp} />`);
});
