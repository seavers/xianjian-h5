// 把各部分装进页面：顶栏、画面工具、工作区与检查器
import { initWorkspaceSwitch } from './workspaceSwitch.js';
import { React, ReactDOM, html } from '../ui/react.js';
import { LinkContext } from '../ui/links.js';
import { Check, ErrorBoundary } from '../ui/widgets.js';
import { Inspector } from './inspector.js';
import { formatScene } from '../places.js';
import { initAttention, useBreakpoints } from './attention.js';
import { initPatch } from './patch.js';
import { initAutoSnapshot } from './snapshotPanel.js';
import { openObject, openWorkspace, setStudio, useStudio } from './store.js';
import { Timeline } from './timeline.js';
import { Topbar } from './topbar.js';
import { useGame } from './useGame.js';
import { Edit, Value, ValueMenu } from './valueMenu.js';
import { BattleWorkspace } from './workspaces/battle.js';
import { LabWorkspace } from './workspaces/lab.js';
import { MapWorkspace } from './workspaces/map.js';
import { OverlayOptions, SceneWorkspace } from './workspaces/scene.js';
import { StoryWorkspace } from './workspaces/story.js';

const WORKSPACES = [
  { id: 'scene', label: '现场', View: SceneWorkspace },
  { id: 'battle', label: '队伍战斗', View: BattleWorkspace },
  { id: 'story', label: '剧情', View: StoryWorkspace, isFixed: true },
  { id: 'map', label: '地图', View: MapWorkspace, isFixed: true },
  { id: 'lab', label: '实验', View: LabWorkspace }
];

const Tab = ({ isOn, onClick, children }) => html`
  <button type="button" class=${`workspace-tab ${isOn ? 'is-on' : ''}`} onClick=${(ev) => { ev.currentTarget.blur(); onClick(); }}>${children}</button>`;

// 检查器作为标签时叠在工作区上面，两边都不卸载，来回切换时列表滚到哪里、筛选了什么都还在
function Workspaces() {
  const { workspace, isLocked, isInspectorSplit, isInspecting } = useStudio();
  const isCovered = isInspecting && !isInspectorSplit;
  const { View, isFixed } = WORKSPACES.find(({ id }) => id === workspace) ?? WORKSPACES[0];
  return html`
    <nav class="workspace-tabs">
      ${WORKSPACES.map(({ id, label }) => html`
        <${Tab} key=${id} isOn=${id === workspace && !isCovered} onClick=${() => openWorkspace(id)}>${label}</${Tab}>`)}
      ${!isInspectorSplit && html`<${Tab} isOn=${isCovered} onClick=${() => setStudio({ isInspecting: true })}>检查器</${Tab}>`}
      <span class="grow"></span>
      <${Check} title="不勾选时，进入战斗会自动切到“队伍战斗”，打完再切回来" checked=${isLocked} onChange=${(value) => setStudio({ isLocked: value })}>锁定</${Check}>
    </nav>
    <div class="workspace-stack">
      <div class=${`workspace-body ${isFixed ? 'is-fixed' : ''} ${isCovered ? 'is-covered' : ''}`}><${ErrorBoundary} resetKey=${workspace}><${View} /></${ErrorBoundary}></div>
      ${!isInspectorSplit && html`<div class=${`inspector-page ${isCovered ? '' : 'is-covered'}`}><${Inspector} /></div>`}
    </div>
  `;
}

const SideInspector = () => (useStudio().isInspectorSplit ? html`<${Inspector} />` : null);

const StageOptions = () => html`<${OverlayOptions} keys=${[['labels', '物件编号'], ['ranges', '触发范围']]} />`;

function Toasts() {
  const { toasts } = useStudio();
  return toasts.map(({ id, text, isBad }) => html`<div key=${id} class=${`toast ${isBad ? 'is-bad' : ''}`} role="status">${text}</div>`);
}

const links = { open: openObject, useData: useGame, formatScene, Value, Edit, useBreakpoints };

// onClose：工作台是在游玩页里展开的，顶栏提供收起的按钮
export function initShell({ onClose = null } = {}) {
  const mount = (id, View, props = {}) => ReactDOM.createRoot(document.getElementById(id)).render(html`<${LinkContext.Provider} value=${links}><${ErrorBoundary}><${View} ...${props} /></${ErrorBoundary}></${LinkContext.Provider}>`);
  mount('topbar', Topbar, { onClose });
  mount('stage-options', StageOptions);
  mount('timeline', Timeline);
  mount('workspaces', Workspaces);
  mount('inspector', SideInspector);
  mount('toasts', Toasts);
  mount('floating', ValueMenu);
  initWorkspaceSwitch();
  initPatch();
  initAttention();
  initAutoSnapshot();
}
