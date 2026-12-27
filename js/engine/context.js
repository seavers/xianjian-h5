// 组装指令的 ctx：把画面、界面、音频、时钟、战斗交给脚本引擎。
// 这里是脚本与界面唯一的交汇处，指令与引擎都不反过来 import 它们，因此可以脱离浏览器测试。
import * as battle from '../battle/battle.js';
import { loadArchive } from '../esc/archive.js';
import { playMusic, stopMusic } from '../resources/music.js';
import { playSound } from '../resources/sound.js';
import { Confirm } from '../ui/confirm.js';
import { clearWithEffect, crossFade } from '../ui/dissolve.js';
import { canWalk, checkNeedDraw, update } from '../ui/draw.js';
import { playEnding, scrollFbp, showFbp } from '../ui/ending.js';
import { fadeColor, fadeIn, fadeOut, fadeScreenToRed, resetFade } from '../ui/fade.js';
import { heldDirection } from '../ui/heldDirection.js';
import { Shop } from '../ui/shop.js';
import { Talk } from '../ui/talk.js';
import { returnToTitle } from '../utils/page.js';
import { clock } from './clock.js';
import { playRng } from './rng.js';

export const services = {
  screen: { update, canWalk, checkNeedDraw, clearWithEffect, crossFade, fadeIn, fadeOut, fadeColor, resetFade, fadeToRed: fadeScreenToRed, playRng, showFbp, scrollFbp, playEnding },
  input: heldDirection,
  ui: { talk: Talk, shop: Shop, confirm: Confirm },
  audio: { playMusic, stopMusic, playSound },
  clock,
  battle,
  loadArchive,
  returnToTitle
};
