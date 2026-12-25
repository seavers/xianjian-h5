// 进入战斗时切到“队伍战斗”，打完回到之前的工作区；锁定时不切换
import { game } from '../../js/debug/index.js';
import { getStudio, setStudio } from './store.js';

let previous = null; // 战斗前在看的工作区

export function initWorkspaceSwitch() {
  game.on('battleStart', () => {
    const { workspace, isLocked } = getStudio();
    if (isLocked || workspace === 'battle') return;
    previous = workspace;
    setStudio({ workspace: 'battle' });
  });
  game.on('battleEnd', () => {
    // 战斗中自己换到了别处，就不再打扰
    if (previous && !getStudio().isLocked && getStudio().workspace === 'battle') setStudio({ workspace: previous });
    previous = null;
  });
}
