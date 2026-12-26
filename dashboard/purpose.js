// 物件做什么用，写成几句短话。现场的物件列表与资料库共用
import { getObjectName } from '../js/data/objects.js';
import { describePurpose } from '../js/data/xref.js';

const MAX_TALK_LENGTH = 12;
function listFirst(items, format, unit) {
  const first = format(items[0]);
  if (items.length === 1) return first;
  return `${first}${/\d$/.test(first) ? ' ' : ''}等 ${items.length} ${unit}`;
}
const cut = (text) => (text.length > MAX_TALK_LENGTH ? `${text.slice(0, MAX_TALK_LENGTH)}…` : text);

// 触发它会带来什么，没有这些时为空数组
function listEffects({ items, money, stores, isBuying, magics, teams, scenes }, formatScene) {
  return [
    items.length > 0 && `得到${listFirst(items, getObjectName, '种')}`,
    money.length > 0 && `得到 ${listFirst(money, (amount) => `${amount} 文`, '笔')}`,
    stores.length > 0 && `买东西：${listFirst(stores, (id) => `商店 #${id}`, '家')}`,
    isBuying && '收购物品',
    magics.length > 0 && `学会${listFirst(magics, getObjectName, '种')}`,
    teams.length > 0 && `战斗：敌队 #${teams[0]}`,
    scenes.length > 0 && `通往${listFirst(scenes, formatScene, '处')}`
  ].filter(Boolean);
}

// 没有上面那些时，退而求其次：它让什么发生变化，或者说了什么
function describeRest({ isMoving, changes, talk, isChangingSelf }) {
  if (isMoving) return '带队伍移动';
  if (changes.length > 0) return `改变${listFirst(changes, (id) => `物件 #${id}`, '个')}`;
  if (talk) return `“${cut(talk)}”`;
  return isChangingSelf ? '自己发生变化' : '';
}

/**
 * formatScene 把场景编号写成名字，见 places.js
 * @returns {{ speaker: string, effects: string[] }}
 */
export function describeUse(npcId, formatScene = (sceneId) => `场景 #${sceneId}`) {
  const purpose = describePurpose(npcId);
  const effects = listEffects(purpose, formatScene);
  const rest = effects.length === 0 && !purpose.speaker ? describeRest(purpose) : '';
  return { speaker: purpose.speaker, effects: rest ? [rest] : effects };
}
