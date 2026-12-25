// 把调试接口接到真实的游戏引擎上，功能区统一从这里引入 game
import { obtain, performToggleScene, setRolePos } from '../engine/command.js';
import { Script } from '../engine/script.js';
import { state } from '../engine/state.js';
import { update } from '../ui/draw.js';
import { fadeIn, fadeOut } from '../ui/fade.js';
import { createGame } from './createGame.js';
import { findLanding, inspectTile } from './landing.js';

export { CommandError } from './createGame.js';

export const game = createGame({
  state,
  isScriptRunning: () => Script.isExec(),
  setRolePos,
  enterScene: performToggleScene,
  redraw: () => update(true),
  fadeOut,
  fadeIn,
  obtain,
  findLanding,
  inspectTile
});
