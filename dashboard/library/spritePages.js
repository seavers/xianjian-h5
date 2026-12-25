// 战斗素材：贴图包与敌人站位
import { loadEnemyPos } from '../../js/battle/battleData.js';
import { React, html } from '../ui/react.js';
import { FramePlayer } from '../ui/framePlayer.js';
import { countPacks, openSpritePack } from '../ui/spritePack.js';
import { Facts, Section, Sprite } from '../ui/widgets.js';
import { VirtualList } from '../ui/virtualList.js';

const ROW_HEIGHT = 36;

export function SpritePage({ file, id, onOpen }) {
  const count = countPacks(file);
  const packId = Math.min(id ?? 0, count - 1);
  const pack = openSpritePack(file, packId);
  return html`
    <div class="library-page">
      <aside class="library-list">
        <${VirtualList} count=${count} rowHeight=${ROW_HEIGHT} focusIndex=${packId} renderRow=${(index) => html`
          <button key=${index} type="button" class=${`library-row ${index === packId ? 'is-on' : ''}`} style=${{ height: `${ROW_HEIGHT}px` }} onClick=${() => onOpen(index)}>
            <${Sprite} width=${30} imageKey=${`${file}${index}`} image=${() => openSpritePack(file, index).getFrame(0)} /><span class="library-name">贴图包 #${index}</span>
          </button>`} />
      </aside>
      <article class="library-card"><div>
        <${Section} title=${`贴图包 #${packId}`} count=${`${pack.count} 帧`}>
          <${FramePlayer} key=${`${file}${packId}`} frameKey=${`${file}${packId}`} frames=${pack} width=${320} height=${220} />
        </${Section}>
        <${Section} title="全部帧">
          <div class="row">${Array.from({ length: pack.count }, (_, i) => html`
            <figure key=${`${packId}-${i}`} class="library-frame"><${Sprite} width=${80} imageKey=${`${file}${packId}-${i}`} image=${() => pack.getFrame(i)} /><figcaption class="dim">${i}</figcaption></figure>`)}</div>
        </${Section}>
      </div></article>
    </div>
  `;
}

export function PositionPage() {
  // 原表按“第几个敌人、共几个敌人”排列，这里换成按总数分组
  const table = loadEnemyPos();
  const positions = table.map((_, total) => table.slice(0, total + 1).map((slot) => slot[total]));
  return html`
    <div class="library-wide">
      ${positions.map((row, i) => html`
        <${Section} key=${i} title=${`敌人有 ${i + 1} 个时的站位`}>
          <div class="battle-positions">${row.map(({ x, y }, slot) => html`<span key=${slot} style=${{ left: `${x}px`, top: `${y}px` }}>${slot + 1}</span>`)}</div>
          <${Facts} items=${row.map(({ x, y }, slot) => [`第 ${slot + 1} 个`, `${x}, ${y}`])} />
        </${Section}>`)}
    </div>
  `;
}
