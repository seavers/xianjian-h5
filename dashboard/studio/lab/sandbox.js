// 沙盒战斗进行中的提示：打完会怎样，换成自动或自己打，或者不打了
import { html } from '../../ui/react.js';
import { Button } from '../../ui/widgets.js';
import { runCommand, useGame } from '../useGame.js';
import { getPlayingStrategies } from './experiment.js';

export function SandboxBar() {
  const sandbox = useGame((_state, live) => live.sandbox && { ...live.sandbox });
  if (!sandbox) return null;
  const { isAuto, willReturn } = sandbox;
  return html`
    <div class="note row" style=${{ marginBottom: '12px' }}>
      <span class="grow">沙盒战斗。${willReturn ? '打完会回到开战之前' : '打赢或逃走的结果会留下'}</span>
      <${Button} isOn=${isAuto} title="从下一次选择指令起生效" onClick=${() => runCommand('setAutoPlay', { strategies: isAuto ? null : getPlayingStrategies() })}>${isAuto ? '正在自动出招' : '自动出招'}</${Button}>
      <${Button} onClick=${() => runCommand('stopBattle', {}, '这一击打完就停')}>不打了</${Button}>
    </div>
  `;
}
