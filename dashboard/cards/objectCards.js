// 物品、仙术、敌人、敌队与毒的卡片
import { loadEnemyTeam } from '../../js/battle/battleData.js';
import { EQUIP_PARTS, getElementName, getMagicTypeName, getStatName } from '../../js/data/labels.js';
import { ROLE_COUNT, describeEnemy, describeItem, describeMagic, describePoison, getObjectName, getRoleName } from '../../js/data/objects.js';
import { loadBall } from '../../js/resources/pal.js';
import { getEnemyStats } from '../../js/rules/battleRules.js';
import { loadStores } from '../../js/data/stores.js';
import { listLevelUpMagics } from '../../js/data/world.js';
import { FramePlayer } from '../ui/framePlayer.js';
import { React, html } from '../ui/react.js';
import { openSpritePack } from '../ui/spritePack.js';
import { Ref, useLinks } from '../ui/links.js';
import { Facts, Section, Sprite, Tag } from '../ui/widgets.js';
import { References } from './references.js';
import { CardHead, Elements, ObjectRef, ScriptRef, SoundButton, signed } from './parts.js';

const percent = (tenths) => `${tenths * 10}%`;

// ---- 物品 ----

const EQUIP_CODES = [0x18]; // 装备自己的脚本，不算被用到

function Equipment({ equip }) {
  const { part, roles, bonuses, effects } = equip;
  return html`
    <${Section} title="装备">
      <${Facts} items=${[
        ['部位', EQUIP_PARTS[part]],
        ['谁能装备', roles.length ? html`<span class="row">${roles.map((index) => html`<${Ref} key=${index} kind="role" id=${index}>${getRoleName(index)}</${Ref}>`)}</span>` : '没有人'],
        ['加成', bonuses.length > 0 && html`<span class="row">${bonuses.map(({ statId, value }, i) => html`<${Tag} key=${i} tone=${value > 0 ? 'good' : 'bad'}>${getStatName(statId)} ${signed(value)}</${Tag}>`)}</span>`, { wide: true }],
        ['普通攻击', (effects.attackAll || effects.dualAttack) && [effects.attackAll && '打敌方全体', effects.dualAttack && '连打两次'].filter(Boolean).join('，')],
        ['合击时使用', effects.cooperativeMagic > 0 && html`<${ObjectRef} kind="magic" id=${effects.cooperativeMagic} />`],
        ['每回合生效', effects.poisons.length > 0 && effects.poisons.map((id) => html`<${ObjectRef} key=${id} kind="poison" id=${id} />`)],
        ['战斗造型', effects.battleSprite > 0 && `#${effects.battleSprite}`]
      ]} />
    </${Section}>
  `;
}

export function ItemCard({ id }) {
  const item = useLinks().useData(() => describeItem(id), [id]);
  return html`
    <${CardHead} kind="物品" id=${id} name=${item.name} picture=${html`<${Sprite} width=${56} imageKey=${item.imageId} image=${() => loadBall(item.imageId)} />`}>
      <div class="row">${item.flags.map((label) => html`<${Tag} key=${label}>${label}</${Tag}>`)}</div>
    </${CardHead}>
    ${item.desc && html`<p class="note pre">${item.desc}</p>`}
    <${Section} title="资料">
      <${Facts} items=${[
        ['买入价', `${item.price} 文`], ['卖出价', `${item.sellPrice} 文`],
        ['使用脚本', item.useScr > 0 && html`<${ScriptRef} id=${item.useScr} />`],
        ['装备脚本', item.equScr > 0 && html`<${ScriptRef} id=${item.equScr} />`],
        ['投掷脚本', item.dropScr > 0 && html`<${ScriptRef} id=${item.dropScr} />`]
      ]} />
    </${Section}>
    ${item.equip && html`<${Equipment} equip=${item.equip} />`}
    <${References} kind="item" id=${id} except=${EQUIP_CODES} />
  `;
}

// ---- 仙术 ----

export function MagicCard({ id }) {
  const magic = useLinks().useData(() => { const { config, ...rest } = describeMagic(id); return { ...rest, config: { ...config } }; }, [id]);
  const { config } = magic;
  const learners = Array.from({ length: ROLE_COUNT }, (_, index) => index)
    .flatMap((index) => listLevelUpMagics(index).filter(({ magicId }) => magicId === id).map(({ level }) => ({ index, level })));
  return html`
    <${CardHead} kind="仙术" id=${id} name=${magic.name}>
      <div class="row">${magic.flags.map((label) => html`<${Tag} key=${label}>${label}</${Tag}>`)}</div>
    </${CardHead}>
    ${magic.desc && html`<p class="note pre">${magic.desc}</p>`}
    <${Section} title="资料">
      <${Facts} items=${[
        ['消耗真气', config.wCostMP], ['基础伤害', config.wBaseDamage], ['属性', getElementName(config.wElemental)], ['作用范围', getMagicTypeName(config.wType)],
        ['施法时（付出代价）', magic.equScr > 0 && html`<${ScriptRef} id=${magic.equScr} />`], ['命中后（产生效果）', magic.useScr > 0 && html`<${ScriptRef} id=${magic.useScr} />`],
        ['仙术配置', `#${magic.configId}`], ['震屏', config.wShake > 0 && config.wShake], ['水波', config.wWave > 0 && config.wWave]
      ]} />
    </${Section}>
    ${learners.length > 0 && html`<${Section} title="谁会学到">
      <div class="row">${learners.map(({ index, level }) => html`<span key=${index} class="nowrap"><${Ref} kind="role" id=${index}>${getRoleName(index)}</${Ref}> <span class="dim">${level} 级</span></span>`)}</div>
    </${Section}>`}
    <${Section} title="特效" actions=${config.wSound > 0 && html`<${SoundButton} id=${config.wSound}>音效</${SoundButton}>`}>
      <${FramePlayer} frameKey=${`fire${config.wEffect}`} frames=${openSpritePack('fire.mkf', config.wEffect)} width=${200} height=${150} speed=${100} />
      <p class="dim">fire.mkf #${config.wEffect}</p>
    </${Section}>
    <${References} kind="magic" id=${id} hidden=${['谁升级时学会']} />
  `;
}

// ---- 敌人 ----

export const loadEnemyImage = (configId) => openSpritePack('abc.mkf', configId).getFrame(0);

const ENEMY_SOUNDS = [['wAttackSound', '攻击'], ['wActionSound', '行动'], ['wMagicSound', '施法'], ['wDeathSound', '倒下'], ['wCallSound', '叫声']];

const toFighter = (config) => ({
  level: config.wLevel, attackStrength: config.wAttackStrength, defense: config.wDefense, dexterity: config.wDexterity, wMagicStrength: config.wMagicStrength
});

export function EnemyCard({ id }) {
  const { name, configId, config, useScr, equScr, dropScr } = useLinks().useData(() => {
    const { config: source, ...rest } = describeEnemy(id);
    return { ...rest, config: { ...source, wElemResistance: [...source.wElemResistance] } };
  }, [id]);
  const stats = getEnemyStats(toFighter(config));
  const levelPart = (total, own) => html`<b>${total}</b> <span class="dim">＝ ${own} ＋ 等级 ${total - own}</span>`;
  return html`
    <${CardHead} kind="敌人" id=${id} name=${name} picture=${html`<${Sprite} width=${88} height=${88} imageKey=${configId} image=${() => loadEnemyImage(configId)} />`}>
      <div class="row"><${Tag} tone="gold">${config.wLevel} 级</${Tag}>${config.wDualMove > 0 && html`<${Tag} tone="bad">每回合行动两次</${Tag}>`}</div>
    </${CardHead}>
    <${Section} title="能力">
      <${Facts} items=${[
        ['体力', config.wHealth], ['攻击', levelPart(stats.attack, config.wAttackStrength)], ['灵力', levelPart(stats.magic, config.wMagicStrength)],
        ['防御', levelPart(stats.defense, config.wDefense)], ['身法', levelPart(stats.speed, config.wDexterity)],
        ['物理抗性', config.wPhysicalResistance > 1 ? `物理伤害 ÷ ${config.wPhysicalResistance}` : '无'], ['毒抗性', `${config.wPoisonResistance} / 10`],
        ['五灵抗性（0 受双倍伤害，5 正常，10 免疫）', html`<${Elements} values=${config.wElemResistance} />`, { wide: true }]
      ]} />
    </${Section}>
    <${Section} title="招式与掉落">
      <${Facts} items=${[
        ['施放仙术', config.wMagic > 0 && config.wMagicRate > 0 ? html`<${ObjectRef} kind="magic" id=${config.wMagic} /> <span class="dim">${percent(Math.min(10, config.wMagicRate))}</span>` : '不会'],
        ['普攻附带', config.wAttackEquivItem > 0 && html`<${ObjectRef} kind="item" id=${config.wAttackEquivItem} /> <span class="dim">${percent(Math.min(10, config.wAttackEquivItemRate))}</span>`],
        ['可以偷到', config.nStealItem > 0 && (config.wStealItem > 0 ? html`<${ObjectRef} kind="item" id=${config.wStealItem} /> × ${config.nStealItem}` : `${config.nStealItem} 文钱`)],
        ['经验', config.wExp], ['金钱', `${config.wCash} 文`], ['灵葫点数', config.wCollectValue > 0 && config.wCollectValue]
      ]} />
    </${Section}>
    <${Section} title="脚本">
      <${Facts} items=${[
        ['回合开始', useScr > 0 && html`<${ScriptRef} id=${useScr} />`], ['战斗胜利', equScr > 0 && html`<${ScriptRef} id=${equScr} />`],
        ['轮到行动', dropScr > 0 && html`<${ScriptRef} id=${dropScr} />`], ['敌人配置', `#${configId}`]
      ]} />
    </${Section}>
    <${Section} title="造型与音效">
      <${FramePlayer} frameKey=${`abc${configId}`} frames=${openSpritePack('abc.mkf', configId)} width=${200} height=${150} />
      <div class="row">${ENEMY_SOUNDS.filter(([key]) => config[key] > 0).map(([key, label]) => html`<${SoundButton} key=${key} id=${config[key]}>${label}</${SoundButton}>`)}</div>
    </${Section}>
    <${References} kind="enemy" id=${id} />
  `;
}

// ---- 敌队 ----

export function TeamCard({ id }) {
  const members = useLinks().useData(() => loadEnemyTeam(id).map((objId) => {
    const { configId, config } = describeEnemy(objId);
    return { objId, configId, level: config.wLevel, hp: config.wHealth, exp: config.wExp, cash: config.wCash };
  }), [id]);
  const sum = (key) => members.reduce((total, member) => total + member[key], 0);
  return html`
    <${CardHead} kind="敌队" id=${id} name=${`敌队 #${id}`}>${members.length === 0 && html`<p class="dim">这一队没有敌人</p>`}</${CardHead}>
    <${Section} title="成员" count=${members.length}>
      <table class="table"><tbody>
        ${members.map(({ objId, configId, level, hp }, i) => html`
          <tr key=${i}>
            <td><span class="row-tight"><${Sprite} width=${48} imageKey=${configId} image=${() => loadEnemyImage(configId)} /><${ObjectRef} kind="enemy" id=${objId} /></span></td>
            <td class="num">${level} 级</td><td class="num">体力 ${hp}</td>
          </tr>`)}
      </tbody></table>
    </${Section}>
    <${Section} title="合计"><${Facts} items=${[['体力', sum('hp')], ['经验', sum('exp')], ['金钱', `${sum('cash')} 文`]]} /></${Section}>
    <${References} kind="team" id=${id} />
  `;
}

// ---- 毒 ----

export function PoisonCard({ id }) {
  const poison = useLinks().useData(() => describePoison(id), [id]);
  return html`
    <${CardHead} kind="毒" id=${id} name=${getObjectName(id)} />
    <${Section} title="资料">
      <${Facts} items=${[
        ['毒性等级', poison.level],
        ['每回合对我方', poison.playerScript > 0 && html`<${ScriptRef} id=${poison.playerScript} />`],
        ['每回合对敌方', poison.enemyScript > 0 && html`<${ScriptRef} id=${poison.enemyScript} />`]
      ]} />
    </${Section}>
    <${References} kind="poison" id=${id} />
  `;
}

// ---- 商店 ----

export function StoreCard({ id }) {
  const items = useLinks().useData(() => (loadStores()[id] ?? []).map(describeItem).map(({ id: itemId, imageId, price, flags }) => ({ itemId, imageId, price, flags })), [id]);
  return html`
    <${CardHead} kind="商店" id=${id} name=${`商店 #${id}`}>${items.length === 0 && html`<p class="dim">没有货物</p>`}</${CardHead}>
    <${Section} title="货物" count=${items.length}>
      <table class="table"><tbody>
        ${items.map(({ itemId, imageId, price, flags }, i) => html`
          <tr key=${i}>
            <td><span class="row-tight"><${Sprite} width=${32} imageKey=${imageId} image=${() => loadBall(imageId)} /><${ObjectRef} kind="item" id=${itemId} /></span></td>
            <td class="dim">${flags.filter((label) => label !== '用后消耗').join('、')}</td><td class="num nowrap">${price} 文</td>
          </tr>`)}
      </tbody></table>
    </${Section}>
    <${References} kind="store" id=${id} />
  `;
}
