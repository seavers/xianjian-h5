// studio.html 的入口：游戏，加上围绕它的研究工具。从 play.html 里就地展开时不经过这里，见 launcher.js
import { startGame } from '../js/app.js';
import { initStage, setStageLayout } from '../js/ui/stage.js';
import './libraryFrame.js';
import { initOverlay } from './studio/overlay.js';
import { initShell } from './studio/shell.js';
import { applySizes, initSizes } from './studio/sizes.js';

// studio.html?debug=2 直接载入存档 2，跳过标题页
function getSaveSlot() {
  const slot = new URLSearchParams(location.search).get('debug');
  return slot === null ? null : parseInt(slot, 10) || 1;
}

initStage();
initSizes();
setStageLayout(applySizes);
startGame({
  saveSlot: getSaveSlot(),
  onReady: () => {
    initShell();
    initOverlay();
  }
});
