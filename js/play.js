// play.html 的入口：只有游戏，画面随窗口自动缩放。开发者模式见 dashboard/launcher.js
import { startGame } from './app.js';
import { connectTouchPad } from './ui/input.js';
import { fitScale, initStage, setStageLayout, setStageScale } from './ui/stage.js';

const WIDE_RATIO = 1.6; // 窗口比画面更宽时，触屏按键放到画面两侧，否则放在下方

function fitWindow() {
  const section = document.getElementById('game-section');
  const [tips, pad, keys] = ['tips-bar', 'touch-pad', 'touch-keys'].map((id) => document.getElementById(id));
  const { clientWidth, clientHeight } = section;
  const isWide = clientWidth / clientHeight > WIDE_RATIO;
  section.classList.toggle('is-wide', isWide);

  // 非触屏设备上按键是隐藏的，尺寸为 0
  const besides = isWide ? pad.offsetWidth + keys.offsetWidth : 0;
  const below = isWide ? 0 : Math.max(pad.offsetHeight, keys.offsetHeight);
  const gap = parseFloat(getComputedStyle(section).rowGap);
  setStageScale(fitScale(clientWidth - besides, clientHeight - tips.offsetHeight - gap - below, window.devicePixelRatio));
}

initStage();
connectTouchPad(document.getElementById('touch-pad'));
setStageLayout(fitWindow);
startGame();
