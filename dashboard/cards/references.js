// 反向引用：谁用到了这个对象。各种卡片共用
import { getInstructionName } from '../../js/data/instructions.js';
import { getFacts, getOwners, getSceneOfOwner, getUsers } from '../../js/data/xref.js';
import { state } from '../../js/engine/state.js';
import { React, html } from '../ui/react.js';
import { useStatic } from '../ui/links.js';
import { Button, Section } from '../ui/widgets.js';
import { AnyRef, InstructionLine, SceneRef, ScriptRef } from './parts.js';

const { useState } = React;
const SHOWN_COUNT = 6;

// 先显示前几条，其余的点一下再展开
export function ShortList({ items, count = SHOWN_COUNT, isInline = false, render }) {
  const [isOpen, setIsOpen] = useState(false);
  const shown = isOpen ? items : items.slice(0, count);
  const more = items.length > count && !isOpen && html`<${Button} tone="plain" onClick=${() => setIsOpen(true)}>还有 ${items.length - count} 项</${Button}>`;
  return html`<div class=${isInline ? 'row' : 'reference-list'}>${shown.map(render)}${more}</div>`;
}

// 一段脚本属于谁。同一段脚本常被许多物件共用，只写出第一个
export function Owners({ scriptId }) {
  const owners = useStatic(() => getOwners(scriptId), [scriptId]);
  if (owners.length === 0) return html`<span class="dim">没有找到触发它的对象</span>`;
  const [owner] = owners;
  const sceneId = owner.kind === 'npc' ? getSceneOfOwner(owner) : 0;
  return html`<span class="dim"><${AnyRef} kind=${owner.kind} id=${owner.id} />${owner.kind === 'npc' || owner.kind === 'scene' ? ' 的' : '的'}${owner.label}${sceneId > 0 && html`，<${SceneRef} id=${sceneId} />`}${owners.length > 1 && `，等 ${owners.length} 处`}</span>`;
}

const ScriptUse = ({ scriptId }) => html`
  <div class="reference">
    <${ScriptRef} id=${scriptId} />
    <div class="grow"><div><${InstructionLine} id=${scriptId} /></div><${Owners} scriptId=${scriptId} /></div>
  </div>
`;

// 只属于这个对象自己的脚本，例如人物对话时让自己转身
function isOwnScript(scriptId, kind, id) {
  const owners = getOwners(scriptId);
  return owners.length > 0 && owners.every((owner) => owner.kind === kind && owner.id === id);
}

function groupBy(items, getKey) {
  const groups = new Map();
  for (const item of items) {
    const key = getKey(item);
    if (groups.has(key)) groups.get(key).push(item);
    else groups.set(key, [item]);
  }
  return [...groups];
}

// except 为不列出的指令编号，hidden 为不列出的数据表引用：卡片别处已经用更清楚的方式写明了
export function References({ kind, id, except = [], hidden = [] }) {
  const { facts, users, ownCount, isUnused } = useStatic(() => {
    const [allFacts, allUsers] = [getFacts(kind, id), getUsers(kind, id)];
    const others = allUsers.filter(({ scriptId }) => !isOwnScript(scriptId, kind, id));
    return {
      facts: groupBy(allFacts.filter(({ label }) => !hidden.includes(label)), ({ label }) => label),
      users: groupBy(others.filter(({ scriptId }) => !except.includes(state.scripts[scriptId].code)), ({ scriptId }) => getInstructionName(state.scripts[scriptId].code)),
      ownCount: allUsers.length - others.length, isUnused: allFacts.length + allUsers.length === 0
    };
  }, [kind, id]);
  return html`
    ${facts.map(([label, items]) => html`
      <${Section} key=${label} title=${label} count=${items.length}>
        <${ShortList} items=${items} count=${12} isInline=${true} render=${(item) => html`<${AnyRef} key=${`${item.kind}${item.id}`} kind=${item.kind} id=${item.id} />`} />
      </${Section}>`)}
    ${users.map(([name, items]) => html`
      <${Section} key=${name} title=${`脚本：${name}`} count=${items.length}>
        <${ShortList} items=${items} render=${({ scriptId }) => html`<${ScriptUse} key=${scriptId} scriptId=${scriptId} />`} />
      </${Section}>`)}
    ${ownCount > 0 && html`<p class="dim">它自己的脚本里还提到自己 ${ownCount} 次</p>`}
    ${isUnused && html`<${Section} title="被谁用到"><p class="dim">没有脚本或数据表直接提到它</p></${Section}>`}
  `;
}
