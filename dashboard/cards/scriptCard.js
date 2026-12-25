// 脚本卡片：从指定编号起逐条列出，说明它属于谁、从哪里跳来、会跳去哪里
import { getInstructionName, getInstructionParams } from '../../js/data/instructions.js';
import { listScript } from '../../js/data/scriptFlow.js';
import { getIncomingJumps, getOwners, getSceneOfOwner, getUsers } from '../../js/data/xref.js';
import { state } from '../../js/engine/state.js';
import { React, html } from '../ui/react.js';
import { Edit, useLinks, useStatic } from '../ui/links.js';
import { Button, Section } from '../ui/widgets.js';
import { AnyRef, CardHead, InstructionLine, SceneRef, ScriptRef } from './parts.js';
import { Owners, ShortList } from './references.js';

const { useState } = React;
const PAGE_SIZE = 60;
const CODE = { endAndAdvance: 0x01, talk: 0xFFFF };

function ScriptLine({ id, isStart }) {
  const { code } = state.scripts[id];
  const breakpoints = useLinks().useBreakpoints();
  const isBreakpoint = breakpoints?.has('script', id);
  const hasIncoming = useStatic(() => getIncomingJumps(id).length > 0, [id]);
  const paramKeys = getInstructionParams(code).flatMap((param, i) => (param ? [`data script ${id} param${i + 1}`] : []));
  return html`
    <div class=${`script-line ${isStart ? 'is-on' : ''} ${code === CODE.talk ? 'is-talk' : ''}`}>
      ${breakpoints && html`<button type="button" class=${`breakpoint ${isBreakpoint ? 'is-on' : ''}`} title=${isBreakpoint ? '去掉断点' : '执行到这里时停下'} onClick=${(ev) => { ev.currentTarget.blur(); breakpoints.toggle('script', id); }}></button>`}
      <span class="log-id"><${ScriptRef} id=${id} /></span>
      <span class="script-mark" title=${hasIncoming ? '有别的指令跳到这里' : ''}>${hasIncoming && '↳'}</span>
      <span class="grow"><${InstructionLine} id=${id} /></span>
      ${paramKeys.length > 0 && code !== CODE.talk && html`<${Edit} keys=${paramKeys} />`}
    </div>
    ${code === CODE.endAndAdvance && html`<div class="script-break">下次触发从这里开始</div>`}
  `;
}

export function ScriptCard({ id }) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const { ids, isTruncated } = useStatic(() => listScript(id, limit), [id, limit]);
  const { owners, incoming, assigned } = useStatic(() => ({
    owners: getOwners(id), incoming: getIncomingJumps(id), assigned: getUsers('script', id)
  }), [id]);
  if (!state.scripts[id]) return html`<p class="empty">没有编号为 #${id} 的脚本</p>`;
  return html`
    <${CardHead} kind="脚本" id=${id} name=${getInstructionName(state.scripts[id].code)} />
    <${Section} title="属于谁" count=${owners.length}>
      ${owners.length === 0 && html`<p class="dim">没有找到会执行到这里的对象，可能是原版没用上的脚本</p>`}
      <${ShortList} items=${owners} count=${4} render=${(owner) => {
        const sceneId = owner.kind === 'npc' ? getSceneOfOwner(owner) : 0;
        return html`<div key=${`${owner.kind}${owner.id}${owner.label}`}><${AnyRef} kind=${owner.kind} id=${owner.id} /> <span class="dim">${owner.label}${sceneId > 0 && html`，<${SceneRef} id=${sceneId} />`}</span></div>`;
      }} />
    </${Section}>
    ${incoming.length > 0 && html`<${Section} title="从哪里跳来" count=${incoming.length}>
      <${ShortList} items=${incoming} count=${4} render=${({ scriptId, label }) => html`<div key=${scriptId}><${ScriptRef} id=${scriptId} /> <span class="dim">${getInstructionName(state.scripts[scriptId].code)}：${label}</span></div>`} />
    </${Section}>`}
    ${assigned.length > 0 && html`<${Section} title="在哪里登记" count=${assigned.length}>
      <${ShortList} items=${assigned} count=${4} render=${({ scriptId }) => html`<div key=${scriptId} class="reference"><${ScriptRef} id=${scriptId} /><div class="grow"><div><${InstructionLine} id=${scriptId} /></div><${Owners} scriptId=${scriptId} /></div></div>`} />
    </${Section}>`}
    <${Section} title="指令" count=${`${ids.length} 条`}>
      <div class="script-lines">${ids.map((lineId) => html`<${ScriptLine} key=${lineId} id=${lineId} isStart=${lineId === id} />`)}</div>
      ${isTruncated && html`<div><${Button} onClick=${() => setLimit(limit + PAGE_SIZE * 3)}>继续往下看</${Button}></div>`}
    </${Section}>
  `;
}
