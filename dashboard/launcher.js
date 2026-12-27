// 游玩页里的开发者模式：在当前页面展开研究工作台，游戏不中断；收起后接着玩。
// 玩家用不到的都等点了才下载。工作台的页面结构取自 studio.html，只此一份；
// 展开时把正在运行的游戏画面挪进去，收起时放回原处。
import { gameReady } from '../js/app.js';
import { setStageLayout } from '../js/ui/stage.js';
import './libraryFrame.js';

const STUDIO_PAGE = 'studio.html';
const link = /** @type {HTMLAnchorElement} */ (document.getElementById('open-studio'));
const linkText = link.textContent;
const ownStyles = [...document.querySelectorAll('link[rel="stylesheet"]')].map((style) => style.getAttribute('href'));

let studio = null;   // 下载好的工作台：{ setOpen }
let isOpen = false;
let isLoading = false;

const whenLoaded = (element) => new Promise((resolve, reject) => {
  element.addEventListener('load', resolve);
  element.addEventListener('error', () => reject(new Error(`下载失败：${element.src ?? element.href}`)));
  document.head.append(element);
});

// 样式先不生效，等展开时再换上
const loadStyle = (href) => {
  const style = Object.assign(document.createElement('link'), { rel: 'stylesheet', href, media: 'not all' });
  return whenLoaded(style).then(() => style);
};
const loadScript = (src) => whenLoaded(Object.assign(document.createElement('script'), { src, async: false })); // 按先后执行

// 两个节点互换位置
function exchange(a, b) {
  const mark = document.createComment('');
  a.replaceWith(mark);
  b.replaceWith(a);
  mark.replaceWith(b);
}

async function loadStudio() {
  const response = await fetch(STUDIO_PAGE);
  if (!response.ok) throw new Error(`下载失败：${STUDIO_PAGE}`);
  const page = new DOMParser().parseFromString(await response.text(), 'text/html');
  const attributes = (selector, name) => [...page.querySelectorAll(selector)].map((element) => element.getAttribute(name));

  const [styles] = await Promise.all([
    Promise.all(attributes('link[rel="stylesheet"]', 'href').filter((href) => !ownStyles.includes(href)).map(loadStyle)),
    Promise.all(attributes('head script[src]', 'src').map(loadScript)),
    gameReady
  ]);
  const [{ initShell }, { initOverlay }, { applySizes, initSizes }, { game }] = await Promise.all([
    import('./studio/shell.js'), import('./studio/overlay.js'), import('./studio/sizes.js'), import('../js/debug/index.js')
  ]);

  // 画面与声音按钮用游玩页现有的，工作台里只留出位置
  const overlay = /** @type {HTMLElement} */ (page.getElementById('overlay'));
  const moved = ['game-section', 'btn-sound-toggle'].map((id) => {
    const slot = document.createComment(id);
    page.getElementById(id).replaceWith(slot);
    return [document.getElementById(id), slot];
  });
  const panels = /** @type {HTMLElement[]} */ ([...page.body.children].filter((element) => !element.matches('script, #info')));
  document.getElementById('canvas-container').append(overlay);
  document.body.append(...panels);
  const playStyle = /** @type {HTMLLinkElement} */ (document.querySelector('link[href="css/play.css"]'));

  let layout = applySizes; // 现在没有在用的那套布局
  function setOpen(isShown) {
    for (const [element, slot] of moved) exchange(element, slot);
    for (const element of [overlay, ...panels]) element.hidden = !isShown;
    for (const style of styles) style.media = isShown ? 'all' : 'not all';
    playStyle.media = isShown ? 'not all' : 'all';
    document.body.classList.toggle('ui', isShown);
    layout = setStageLayout(layout);
  }

  setOpen(true);
  isOpen = true;
  initSizes();
  initShell({ onClose: close });
  initOverlay();

  function close() {
    game.run('resume'); // 正停着的话放行，否则收起后画面不动，也没有按钮可以继续
    isOpen = false;
    setOpen(false);
  }
  // 收起后又停在了断点上，重新展开，才看得到停在哪里
  game.on('update', () => {
    if (!isOpen && game.read((_state, live) => live.debug.isPaused)) open();
  });
  return { setOpen };
}

async function open() {
  if (isOpen || isLoading) return;
  if (studio) {
    isOpen = true;
    studio.setOpen(true);
    return;
  }
  isLoading = true;
  link.textContent = '正在打开…';
  try {
    studio = await loadStudio();
    link.textContent = linkText;
  } catch (error) {
    console.error(error);
    link.textContent = '打开失败，点此重试';
  } finally {
    isLoading = false;
  }
}

link.addEventListener('click', (ev) => {
  if (ev.metaKey || ev.ctrlKey || ev.shiftKey) return; // 想另开窗口的照旧
  ev.preventDefault();
  open();
});
