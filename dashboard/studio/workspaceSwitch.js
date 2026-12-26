// 进入战斗时切到“队伍战斗”，打完回到之前的工作区；锁定时不切换
import { game } from '../../js/debug/index.js';
import { getStudio, openWorkspace, setStudio } from './store.js';

let previous = null; // 战斗前在看什么 { workspace, isInspecting }

function showBattle() {
  const { workspace, isLocked, isInspecting } = getStudio();
  if (isLocked) return;
  previous = { workspace, isInspecting };
  openWorkspace('battle');
}

export function initWorkspaceSwitch() {
  if (game.read((_state, live) => live.battle !== null)) showBattle(); // 打到一半才展开工作台
  game.on('battleStart', showBattle);
  game.on('battleEnd', () => {
    // 战斗中自己换到了别处，就不再打扰；正看着卡片的，只换掉它下面的工作区
    const { workspace, isLocked, isInspecting } = getStudio();
    if (previous && !isLocked && workspace === 'battle') setStudio(isInspecting ? { workspace: previous.workspace } : previous);
    previous = null;
  });
}
