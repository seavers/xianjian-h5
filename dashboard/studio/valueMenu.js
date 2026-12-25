// 可以点的数值：点一下弹出小菜单，盯住它。数值的键见 js/debug/values.js
import { describeKey, formatValue } from '../../js/debug/index.js';
import { React, html } from '../ui/react.js';
import { Button, Check, blurInput } from '../ui/widgets.js';
import { findWatch, putWatch, removeWatch } from './attention.js';
import { getStudio, openObject, setStudio, useStudio } from './store.js';
import { useGame } from './useGame.js';

const { useEffect, useRef, useState } = React;

const MENU = { width: 270, height: 230 };

export const formatKey = (key) => {
  const { name, label } = describeKey(key);
  return [name, label].filter(Boolean).join(' ');
};

function openValueMenu(ev, key) {
  ev.stopPropagation();
  ev.currentTarget.blur();
  const { left, bottom } = ev.currentTarget.getBoundingClientRect();
  setStudio({ valueMenu: { key, x: Math.min(left, window.innerWidth - MENU.width - 8), y: Math.min(bottom + 4, window.innerHeight - MENU.height - 8) } });
}
const closeValueMenu = () => setStudio({ valueMenu: null });

// 包住一个数值，让它可以点
export function Value({ k, children }) {
  const { watches } = useStudio();
  const isWatched = watches.some(({ key }) => key === k);
  return html`<button type="button" class=${`value ${isWatched ? 'is-watched' : ''}`} title=${`${formatKey(k)}：点击盯住`} onClick=${(ev) => openValueMenu(ev, k)}>${children}</button>`;
}

const CONDITIONS = [['change', '有变化'], ['atMost', '降到'], ['atLeast', '升到']];

function WatchForm({ valueKey, current }) {
  const watch = findWatch(valueKey);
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
    putWatch({ key: valueKey, when, value: when === 'change' ? null : value, isPausing });
    closeValueMenu();
  };
  return html`
    <form class="stack" onSubmit=${submit}>
      <div class="row-tight">
        <span class="dim nowrap">盯住：</span>
        <select class="input" value=${when} onChange=${(ev) => setWhen(ev.target.value)}>
          ${CONDITIONS.filter(([id]) => isNumber || id === 'change').map(([id, label]) => html`<option key=${id} value=${id}>${label}</option>`)}
        </select>
        ${when !== 'change' && html`<input class="input" type="number" value=${text} onChange=${(ev) => setText(ev.target.value)} />`}
      </div>
      <${Check} checked=${isPausing} onChange=${setIsPausing}>到时候让游戏停下</${Check}>
      <div class="row-tight">
        <button class="btn is-primary" type="submit" disabled=${!isValid}>${watch ? '改好了' : '盯住'}</button>
        ${watch && html`<${Button} onClick=${() => { removeWatch(valueKey); closeValueMenu(); }}>不再盯</${Button}>`}
      </div>
    </form>
  `;
}

function Menu({ menu }) {
  const ref = useRef(null);
  const { key, x, y } = menu;
  const current = useGame((_state, live) => live.getValue(key));
  const { owner } = describeKey(key);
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
    <div class="popover value-menu" ref=${ref} style=${{ left: `${x}px`, top: `${y}px`, width: `${MENU.width}px` }}>
      <div class="row-tight"><b>${formatKey(key)}</b><span class="gold">${formatValue(key, current)}</span><span class="grow"></span>
        ${owner && html`<${Button} tone="plain" onClick=${() => { closeValueMenu(); openObject(owner.kind, owner.id); }}>看卡片</${Button}>`}</div>
      <${WatchForm} valueKey=${key} current=${current} />
    </div>
  `;
}

export function ValueMenu() {
  const { valueMenu } = useStudio();
  return valueMenu && html`<${Menu} key=${`${valueMenu.key} ${valueMenu.x} ${valueMenu.y}`} menu=${valueMenu} />`;
}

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
          <button type="button" class="value" title="改条件或不再盯" onClick=${(ev) => openValueMenu(ev, watch.key)}><span class="dim">${formatKey(watch.key)}</span> <b>${formatValue(watch.key, values[watch.key])}</b></button>
          ${watch.when !== 'change' && html`<span class="dim">${describeCondition(watch)}</span>`}${watch.isPausing && html`<span title="满足条件时让游戏停下">⏸</span>`}
          <button type="button" class="value" title="不再盯" onClick=${() => removeWatch(watch.key)}>×</button>
        </span>`)}
    </div>
  `;
}
