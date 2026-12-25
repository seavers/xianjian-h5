// 角色卡片：属性的来源、装备、仙术与造型
import { EQUIP_PARTS, getStatName } from '../../js/data/labels.js';
import { getObjectName, getRoleName } from '../../js/data/objects.js';
import { describeRole, listLevelUpMagics } from '../../js/data/world.js';
import { loadMgo, loadMgoCount, loadRgm } from '../../js/resources/pal.js';
import { FramePlayer } from '../ui/framePlayer.js';
import { openSpritePack } from '../ui/spritePack.js';
import { React, html } from '../ui/react.js';
import { Ref, useLinks } from '../ui/links.js';
import { Facts, Section, Sprite, Tag } from '../ui/widgets.js';
import { CardHead, Conditions, Meter, ObjectRef, ScriptRef, SoundButton, StatRow } from './parts.js';
import { References } from './references.js';

const LOOK_CODES = [0x65, 0x75]; // 换造型、设定队伍的指令上百条，看不出什么
const FIRST_RESISTANCE = 22; // 避毒，之后是五灵抗性

export function RoleCard({ id }) {
  const role = useLinks().useData(() => describeRole(id), [id]);
  const learnable = listLevelUpMagics(id);
  // 大多数角色没有抗性，合成一行
  const isEmpty = ({ statId, total, bonuses }) => statId >= FIRST_RESISTANCE && total === 0 && bonuses.length === 0;
  const shownStats = role.stats.filter((stat) => !isEmpty(stat));
  const emptyResistances = role.stats.filter(isEmpty);
  return html`
    <${CardHead} kind="角色" id=${id} name=${role.name} picture=${html`<${Sprite} width=${88} height=${104} imageKey=${role.avatar} image=${() => loadRgm(role.avatar)} />`}>
      <div class="row"><${Tag} tone="gold">${role.level} 级</${Tag}><${Tag}>${role.isInParty ? '在队伍里' : '不在队伍里'}</${Tag}></div>
      <div class="stack" style=${{ marginTop: '8px', gap: '3px' }}>
        <${Meter} label="体力" value=${role.hp} max=${role.maxHp} />
        <${Meter} label="真气" value=${role.mp} max=${role.maxMp} tone="mana" />
        ${role.nextExp > 0 && html`<${Meter} label="经验" value=${role.exp} max=${role.nextExp} tone="exp" />`}
      </div>
    </${CardHead}>
    ${(role.statuses.length > 0 || role.poisons.length > 0) && html`<${Conditions} statuses=${role.statuses} poisons=${role.poisons} />`}
    <${Section} title="属性与来源">
      <table class="table"><tbody>${shownStats.map((stat) => html`<${StatRow} key=${stat.statId} stat=${stat} />`)}</tbody></table>
      ${emptyResistances.length > 0 && html`<p class="dim">没有抗性：${emptyResistances.map(({ statId }) => getStatName(statId)).join('、')}</p>`}
    </${Section}>
    <${Section} title="装备">
      <${Facts} items=${role.equipments.map((itemId, part) => [EQUIP_PARTS[part], itemId ? html`<${ObjectRef} kind="item" id=${itemId} />` : html`<span class="dim">空</span>`])} />
    </${Section}>
    <${Section} title="仙术" count=${role.magics.length}>
      <div class="row">${role.magics.map((magicId) => html`<${Ref} key=${magicId} kind="magic" id=${magicId}>${getObjectName(magicId)}</${Ref}>`)}</div>
      ${role.magics.length === 0 && html`<p class="dim">还没有学会仙术</p>`}
    </${Section}>
    <${Section} title="升级时学会" count=${learnable.length}>
      <div class="row">${learnable.map(({ level, magicId }) => html`
        <span key=${magicId} class="nowrap"><span class="dim">${level} 级</span> <${ObjectRef} kind="magic" id=${magicId} /></span>`)}</div>
      ${learnable.length === 0 && html`<p class="dim">升级不会学会新仙术</p>`}
    </${Section}>
    <${Section} title="战斗与造型">
      <${Facts} items=${[
        ['普通攻击', (role.attacksAll || role.attacksTwice) && [role.attacksAll && '打敌方全体', role.attacksTwice && '连打两次'].filter(Boolean).join('，')],
        ['合击仙术', role.coopMagic > 0 && html`<${ObjectRef} kind="magic" id=${role.coopMagic} />`],
        ['濒死时由谁掩护', role.coveredBy < 6 && html`<${Ref} kind="role" id=${role.coveredBy}>${getRoleName(role.coveredBy)}</${Ref}>`],
        ['队友倒下时', role.friendDownScript > 0 && html`<${ScriptRef} id=${role.friendDownScript} />`],
        ['自己濒死时', role.dyingScript > 0 && html`<${ScriptRef} id=${role.dyingScript} />`],
        ['头像', `rgm.mkf #${role.avatar}`], ['战斗造型', `f.mkf #${role.spriteNumInBattle}`], ['行走图', `mgo.mkf #${role.tileId}`]
      ]} />
      <${FramePlayer} frameKey=${`f${role.spriteNumInBattle}`} frames=${openSpritePack('f.mkf', role.spriteNumInBattle)} width=${110} height=${100} />
      <${FramePlayer} frameKey=${`mgo${role.tileId}`} frames=${{ count: loadMgoCount(role.tileId), getFrame: (i) => loadMgo(role.tileId, i) }} width=${110} height=${100} />
    </${Section}>
    <${Section} title="音效">
      <div class="row">${role.sounds.map(({ label, id: soundId }) => html`<${SoundButton} key=${label} id=${soundId}>${label}</${SoundButton}>`)}</div>
    </${Section}>
    <${References} kind="role" id=${id} except=${LOOK_CODES} />
  `;
}
