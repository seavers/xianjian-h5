// 成长表：升级所需经验，以及每个角色几级学会什么仙术
import { getObjectName, getRoleName, ROLE_COUNT } from '../../js/data/objects.js';
import { listLevelUpMagics } from '../../js/data/world.js';
import { state } from '../../js/engine/state.js';
import { React, html } from '../ui/react.js';
import { Ref } from '../ui/links.js';
import { Section } from '../ui/widgets.js';

const MAX_LEVEL = 99;
const roles = Array.from({ length: ROLE_COUNT }, (_, index) => index);

export function GrowthPage() {
  const levels = Array.from({ length: MAX_LEVEL }, (_, i) => i + 1);
  const learned = roles.map(listLevelUpMagics);
  let total = 0;
  return html`
    <div class="library-wide">
      <${Section} title="升级所需经验与学会的仙术">
        <p class="dim">每升一级：体力上限 +10～17，真气上限 +8～13，武术、灵力 +4～5，防御、身法 +2～3，吉运 +2；体力与真气回满。</p>
        <table class="table">
          <thead><tr><th class="num">等级</th><th class="num">升到这一级需要</th><th class="num">累计</th>${roles.map((index) => html`<th key=${index}>${getRoleName(index)}</th>`)}</tr></thead>
          <tbody>${levels.map((level) => {
            const needed = level === 1 ? 0 : state.levelUpExp[level - 1];
            total += needed;
            return html`
              <tr key=${level}>
                <td class="num">${level}</td><td class="num">${needed}</td><td class="num dim">${total}</td>
                ${roles.map((index) => html`<td key=${index}>${learned[index].filter((entry) => entry.level === level).map(({ magicId }) => html`
                  <span key=${magicId} class="nowrap"><${Ref} kind="magic" id=${magicId}>${getObjectName(magicId)}</${Ref}> </span>`)}</td>`)}
              </tr>`;
          })}</tbody>
        </table>
      </${Section}>
    </div>
  `;
}
