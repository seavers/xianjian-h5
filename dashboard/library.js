// library.html 的入口：下载原版资源、解析数据表，然后显示资料。不启动游戏。
import { loadGameTables } from '../js/data/gameTables.js';
import { ready } from '../js/resources/loader.js';
import { BattleDataApp } from './battleDataUI.js';
import { GameDataApp } from './gameData/components.js';
import { React, ReactDOM, html } from './gameData/ui-helper.js';
import { ImageExplorerApp } from './imageExplorer.js';
import { emptyVisit, formatRoute, parseRoute, visit } from './libraryRoute.js';

const { useEffect, useReducer } = React;

const VIEWS = {
  game: { label: '📚 游戏资料', View: GameDataApp },
  battle: { label: '⚔️ 战斗资料', View: BattleDataApp },
  image: { label: '🖼️ 图片与音乐', View: ImageExplorerApp }
};

const openHash = (visited, hash) => visit(visited, parseRoute(hash));

function LibraryApp() {
  const [visited, open] = useReducer(openHash, openHash(emptyVisit, location.hash));

  useEffect(() => {
    const onHashChange = () => open(location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return html`
    <nav id="library-nav">
      <h1>仙剑奇侠传 资料库</h1>
      ${Object.entries(VIEWS).map(([section, { label }]) => html`
        <a key=${section} href=${formatRoute(section)} class=${visited.section === section ? 'active' : ''}>${label}</a>
      `)}
      <a class="nav-exit" href="play.html" target="_blank">🎮 开始游戏</a>
      <a href="studio.html" target="_blank">🛠️ 开发者模式</a>
    </nav>
    ${Object.entries(VIEWS).map(([section, { View }]) => html`
      <${View}
        key=${section}
        isActive=${visited.section === section}
        ...${visited.pages[section]}
        go=${(tab, id) => { location.hash = formatRoute(section, tab, id); }}
      />
    `)}
  `;
}

ready(() => {
  loadGameTables();
  document.getElementById('info').style.display = 'none';
  ReactDOM.createRoot(document.getElementById('library-root')).render(html`<${LibraryApp} />`);
});
