// play.html 的入口：只有游戏，画面随窗口自动缩放
import { startGame } from './app.js';
import { fitScale, initStage, setStageScale } from './ui/stage.js';

function fitWindow() {
  const section = document.getElementById('game-section');
  const tips = document.getElementById('tips-bar');
  const gap = parseFloat(getComputedStyle(section).rowGap);
  setStageScale(fitScale(section.clientWidth, section.clientHeight - tips.offsetHeight - gap, window.devicePixelRatio));
}

initStage();
fitWindow();
window.addEventListener('resize', fitWindow);
startGame();
