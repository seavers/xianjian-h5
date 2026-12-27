// 资料库盖在当前页面上打开，不另开窗口。游戏停在原处，关掉后接着玩。
// 资料库仍是独立的 library.html，放在 iframe 里：它用的是原版数据，按键与网址也不和游戏相互影响。
// 两边的约定：资料库里点了“返回游戏”，会在 iframe 元素上触发 library-close；这边显示或收起时触发 library-toggle。
import { setGameHeld } from '../js/app.js';

const LINK = 'a[href^="library.html"]';
let frame = null; // 第一次打开时创建，收起后留着，再打开时还在之前看的那一页

function setOpen(isOpen) {
  if (!frame || frame.hidden === !isOpen) return;
  frame.hidden = !isOpen;
  setGameHeld(isOpen);
  frame.dispatchEvent(new Event('library-toggle'));
  if (isOpen) frame.focus();
  else window.focus(); // 按键交还给游戏
}

function open(href) {
  if (!frame) {
    frame = Object.assign(document.createElement('iframe'), { id: 'library-frame', title: '资料库', src: href, hidden: true });
    frame.addEventListener('library-close', () => setOpen(false));
    document.body.append(frame);
  } else if (href.includes('#')) {
    frame.src = href; // 只有 # 后面不同，资料库不会重新载入
  }
  // 多记一条浏览记录，按后退键时关掉资料库，而不是离开页面、丢掉进度
  if (!history.state?.isLibraryOpen) history.pushState({ isLibraryOpen: true }, '');
  setOpen(true);
}

window.addEventListener('popstate', (ev) => setOpen(ev.state?.isLibraryOpen === true));

document.addEventListener('click', (ev) => {
  const link = /** @type {HTMLAnchorElement} */ (/** @type {Element} */ (ev.target).closest(LINK));
  if (!link || ev.metaKey || ev.ctrlKey || ev.shiftKey) return; // 想另开窗口的照旧
  ev.preventDefault();
  link.blur();
  open(link.getAttribute('href'));
});
