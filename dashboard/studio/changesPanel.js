// 改动清单：对这一局的修改，与对原版数据的修改（补丁），都可以逐条撤销
import { describeKey, formatValue, game } from '../../js/debug/index.js';
import { React, html } from '../ui/react.js';
import { AnyRef } from '../cards/parts.js';
import { Ref } from '../ui/links.js';
import { Button, Check, Popover, Section } from '../ui/widgets.js';
import { clearChanges, exportPatch, importPatch, removeChange, setPatchEnabled, toggleChange } from './patch.js';
import { useStudio } from './store.js';
import { runCommand, useGame } from './useGame.js';
import { Value } from './valueMenu.js';

const { useRef } = React;

// 改的是谁的哪一项
function Subject({ k }) {
  const { owner, name, label } = describeKey(k);
  return html`${owner && (name ? html`<${Ref} ...${owner}>${name}</${Ref}>` : html`<${AnyRef} ...${owner} />`)} <span class="dim">${label}</span>`;
}

function Edits() {
  const edits = useGame((_state, live) => live.getEdits().map((edit) => ({ ...edit, now: live.getValue(edit.key), reason: game.whyNot('undoEdit', edit) })));
  const undoAll = async () => {
    for (const { key } of edits) if (!await runCommand('undoEdit', { key })) return;
  };
  return html`
    <${Section} title="这一局" count=${edits.length} actions=${edits.length > 1 && html`<${Button} onClick=${undoAll}>全部撤销</${Button}>`}>
      ${edits.map(({ key, from, to, now, reason }) => html`
        <div key=${key} class="row-tight">
          <span class="grow"><${Subject} k=${key} /> <${Value} k=${key}>${formatValue(key, from)} → ${formatValue(key, to)}</${Value}>${now !== to && html` <span class="dim">（现在 ${formatValue(key, now)}）</span>`}</span>
          <${Button} title=${reason ?? `改回 ${formatValue(key, from)}`} disabled=${reason !== null} onClick=${() => runCommand('undoEdit', { key })}>撤销</${Button}>
        </div>`)}
      ${edits.length === 0 && html`<p class="dim">没有改过。点任何数值都可以改</p>`}
    </${Section}>
  `;
}

function Patch() {
  const { patch: { isEnabled } } = useStudio();
  const changes = useGame((_state, live) => live.getPatch().changes);
  const fileRef = useRef(null);
  const onFile = (ev) => {
    const [file] = ev.target.files;
    ev.target.value = ''; // 之后还能再选同一个文件
    if (file) importPatch(file);
  };
  return html`
    <${Section} title="原版数据" count=${changes.length} actions=${html`<${Check} checked=${isEnabled} onChange=${setPatchEnabled}>启用</${Check}>`}>
      ${changes.map(({ key, value, original, isOn, isActive }) => html`
        <div key=${key} class="row-tight">
          <input type="checkbox" title="单独启用或停用" checked=${isOn} onChange=${(ev) => { ev.target.blur(); toggleChange(key); }} />
          <span class="grow" style=${{ opacity: isActive ? 1 : 0.5 }}><${Subject} k=${key} /> <${Value} k=${key}>${formatValue(key, original)} → ${formatValue(key, value)}</${Value}>
            ${isEnabled && isOn && !isActive && html` <span class="dim">没有生效：剧情已经改过它</span>`}</span>
          <${Button} title="改回原版" onClick=${() => removeChange(key)}>撤销</${Button}>
        </div>`)}
      ${changes.length === 0 && html`<p class="dim">没有改过。在物品、仙术、敌人、敌队、商店和脚本的卡片里，点数值或 ✎ 修改</p>`}
      <div class="row-tight">
        <${Button} disabled=${changes.length === 0} onClick=${exportPatch}>导出文件</${Button}>
        <${Button} onClick=${() => fileRef.current.click()}>导入文件</${Button}>
        <input ref=${fileRef} type="file" accept=".json,application/json" hidden onChange=${onFile} />
        <span class="grow"></span>
        ${changes.length > 0 && html`<${Button} tone="danger" onClick=${clearChanges}>全部撤销</${Button}>`}
      </div>
      <p class="dim">下次打开时自动套用；存档里保存的仍是原版的值</p>
    </${Section}>
  `;
}

export function ChangesPanel() {
  const { patch } = useStudio();
  const editCount = useGame((_state, live) => live.getEdits().length);
  const total = editCount + patch.changes.length;
  return html`<${Popover} label=${total > 0 ? `改动 ${total}` : '改动'} isOn=${total > 0}><div class="changes-panel"><${Edits} /><${Patch} /></div></${Popover}>`;
}
