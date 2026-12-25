// 可以点的数值：点一下弹出小菜单，修改它或盯住它。数值的键见 js/debug/values.js
// 以 data 开头的键是原版数据表里的，改动进入补丁；其余的只改正在玩的这一局
import { describeKey, formatValue, game, getEditor } from '../../js/debug/index.js';
import { getTableEditor, isTableKey } from '../../js/data/tables.js';
import { React, html } from '../ui/react.js';
import { Button, Check, blurInput } from '../ui/widgets.js';
import { findWatch, putWatch, removeWatch } from './attention.js';
import { putChange, removeChange } from './patch.js';
import { getStudio, openObject, setStudio, useStudio } from './store.js';
import { runCommand, useGame } from './useGame.js';
import { ValueEditor } from './valueEditor.js';

const { useEffect, useLayoutEffect, useRef, useState } = React;

const MENU_WIDTH = 300;
const MARGIN = 8;

export const formatKey = (key) => {
  const { name, label } = describeKey(key);
  return [name, label].filter(Boolean).join(' ');
};

function openValueMenu(ev, keys) {
  ev.stopPropagation();
  ev.currentTarget.blur();
  const { left, bottom } = ev.currentTarget.getBoundingClientRect();
  setStudio({ valueMenu: { keys, x: Math.min(left, window.innerWidth - MENU_WIDTH - MARGIN), y: bottom + 4 } });
}
const closeValueMenu = () => setStudio({ valueMenu: null });

// 包住一个数值，让它可以点
export function Value({ k, children }) {
  const { watches, patch } = useStudio();
  const isTable = isTableKey(k);
  const isMarked = isTable ? patch.changes.some(({ key }) => key === k) : watches.some(({ key }) => key === k);
  return html`<button type="button" class=${`value ${isMarked ? (isTable ? 'is-patched' : 'is-watched') : ''}`}
    title=${isTable ? '点击修改原版数据' : '点击修改或盯住'} onClick=${(ev) => openValueMenu(ev, [k])}>${children}</button>`;
}

// 只有一支笔的入口：数值本身是链接，或一次要改几项
export function Edit({ keys }) {
  const { patch } = useStudio();
  const isPatched = patch.changes.some(({ key }) => keys.includes(key));
  return html`<button type="button" class=${`value edit ${isPatched ? 'is-patched' : ''}`} title="修改" onClick=${(ev) => openValueMenu(ev, keys)}>✎</button>`;
}

// ---- 菜单的内容 ----

// 修改原版数据：立刻进入补丁
function TableForm({ k }) {
  const { patch } = useStudio();
  const { value, original } = useGame((_state, live) => ({ value: live.getValue(k), original: live.getOriginal(k) }));
  const isPatched = patch.changes.some(({ key }) => key === k);
  return html`
    <${ValueEditor} key=${value} editor=${getTableEditor(k)} value=${value} onSubmit=${(next) => putChange(k, next)} />
    ${isPatched && html`<div class="row-tight"><span class="dim">原版：${formatValue(k, original)}</span><${Button} onClick=${() => removeChange(k)}>改回原版</${Button}></div>`}
  `;
}

// 修改这一局里的数值
function LiveForm({ k }) {
  const { value, edit, reason, editor } = useGame((state, live) => ({
    value: live.getValue(k), edit: live.getEdits().find(({ key }) => key === k) ?? null, reason: game.whyNot('setValue', { key: k }), editor: getEditor(k, state)
  }));
  const submit = async (next) => { if (await runCommand('setValue', { key: k, value: next })) closeValueMenu(); };
  return html`
    ${editor && value !== undefined && (reason ? html`<p class="dim">${reason}，才能修改</p>` : html`<${ValueEditor} key=${value} editor=${editor} value=${value} onSubmit=${submit} />`)}
    ${edit && html`<div class="row-tight"><span class="dim">改之前：${formatValue(k, edit.from)}</span>
      <${Button} disabled=${reason !== null} onClick=${() => runCommand('undoEdit', { key: k })}>撤销</${Button}></div>`}
  `;
}

const CONDITIONS = [['change', '有变化'], ['atMost', '降到'], ['atLeast', '升到']];

function WatchForm({ k, current }) {
  const watch = findWatch(k);
  const isNumber = typeof current === 'number' || current === undefined;
  const [when, setWhen] = useState(watch?.when ?? 'change');
  const [text, setText] = useState(String(watch?.value ?? current ?? 0));
  const [isPausing, setIsPausing] = useState(watch?.isPausing ?? false);
  const value = Number(text);
  const isValid = when === 'change' || (text !== '' && Number.isInteger(value));
  const submit = (ev) => {
    ev.preventDefault();
    blurInput();
    if (!isValid) return;
    putWatch({ key: k, when, value: when === 'change' ? null : value, isPausing });
    closeValueMenu();
  };
  return html`
    <form class="stack menu-part" onSubmit=${submit}>
      <div class="row-tight">
        <span class="dim nowrap">盯住它，</span>
        <select class="input" value=${when} onChange=${(ev) => setWhen(ev.target.value)}>
          ${CONDITIONS.filter(([id]) => isNumber || id === 'change').map(([id, label]) => html`<option key=${id} value=${id}>${label}</option>`)}
        </select>
        ${when !== 'change' && html`<input class="input" type="number" value=${text} onChange=${(ev) => setText(ev.target.value)} />`}
        <span class="dim nowrap">时提示</span>
      </div>
      <${Check} checked=${isPausing} onChange=${setIsPausing}>并让游戏停下</${Check}>
      <div class="row-tight">
        <button class="btn" type="submit" disabled=${!isValid}>${watch ? '改条件' : '盯住'}</button>
        ${watch && html`<${Button} onClick=${() => { removeWatch(k); closeValueMenu(); }}>不再盯</${Button}>`}
      </div>
    </form>
  `;
}

function Entry({ k }) {
  const current = useGame((_state, live) => live.getValue(k));
  const isTable = isTableKey(k);
  return html`
    <div class="row-tight"><b>${formatKey(k)}</b><span class="grow"></span><span class="gold">${formatValue(k, current)}</span></div>
    ${isTable ? html`<${TableForm} k=${k} />` : html`<${LiveForm} k=${k} /><${WatchForm} k=${k} current=${current} />`}
  `;
}

function Menu({ menu }) {
  const ref = useRef(null);
  const [top, setTop] = useState(menu.y);
  const { keys, x } = menu;
  const { owner } = describeKey(keys[0]);
  // 内容高低不一，放好后再往上收，保证整个菜单都在窗口里
  useLayoutEffect(() => { setTop(Math.max(MARGIN, Math.min(menu.y, window.innerHeight - ref.current.offsetHeight - MARGIN))); }, []);
  useEffect(() => {
    const onPointerDown = (ev) => { if (!ref.current?.contains(ev.target)) closeValueMenu(); };
    const onKeyDown = (ev) => {
      if (ev.key !== 'Escape') return;
      ev.stopPropagation();
      closeValueMenu();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);
  return html`
    <div class="popover value-menu" ref=${ref} style=${{ left: `${x}px`, top: `${top}px`, width: `${MENU_WIDTH}px` }}>
      ${keys.map((key) => html`<${Entry} key=${key} k=${key} />`)}
      <div class="row-tight dim">${isTableKey(keys[0]) ? '修改原版数据，进入补丁' : '只改这一局'}<span class="grow"></span>
        ${owner && html`<${Button} tone="plain" onClick=${() => { closeValueMenu(); openObject(owner.kind, owner.id); }}>看卡片</${Button}>`}</div>
    </div>
  `;
}

export function ValueMenu() {
  const { valueMenu } = useStudio();
  return valueMenu && html`<${Menu} key=${`${valueMenu.keys} ${valueMenu.x} ${valueMenu.y}`} menu=${valueMenu} />`;
}

// ---- 正在盯住的 ----

const describeCondition = ({ when, value }) => (when === 'change' ? '' : `${when === 'atMost' ? '≤' : '≥'} ${value}`);

// 正在盯着的数值与它们的现值，一直显示在时间线上方
export function WatchList() {
  const { watches } = useStudio();
  const values = useGame((_state, live) => Object.fromEntries(getStudio().watches.map(({ key }) => [key, live.getValue(key)])));
  if (watches.length === 0) return null;
  return html`
    <div class="watch-list">
      ${watches.map((watch) => html`
        <span key=${watch.key} class="watch">
          <button type="button" class="value" title="修改、换条件或不再盯" onClick=${(ev) => openValueMenu(ev, [watch.key])}><span class="dim">${formatKey(watch.key)}</span> <b>${formatValue(watch.key, values[watch.key])}</b></button>
          ${watch.when !== 'change' && html`<span class="dim">${describeCondition(watch)}</span>`}${watch.isPausing && html`<span title="满足条件时让游戏停下">⏸</span>`}
          <button type="button" class="value" title="不再盯" onClick=${() => removeWatch(watch.key)}>×</button>
        </span>`)}
    </div>
  `;
}
