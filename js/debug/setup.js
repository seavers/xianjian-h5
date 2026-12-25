// 开战前的布置：把一组修改套用到当前这一局上，沙盒与批量模拟共用。
// 键与 values.js 相同，另外还可以换队伍（party）与换装备（role 0 equip3）；换装备不动行囊
import { EQUIP_PARTS } from '../data/labels.js';
import { checkValue, getTableEditor, isTableKey } from '../data/tables.js';
import { setRoleGroup } from '../engine/command.js';
import { getEquipPart } from '../rules/roleStats.js';
import { getObjectName, listObjects } from '../data/objects.js';
import { CommandError } from './errors.js';
import { describeKey, getEditor, writeValue } from './values.js';

const EQUIP_KEY = /^role (\d) equip(\d)$/;
const PARTY_SIZE = 3;
const FLAG = { equipable: 2, firstRole: 64 };

// 这名角色的这个部位能装备哪些物品
export function canEquip(itemId, roleIndex, part, state) {
  const flags = state.items[itemId]?.flags ?? 0;
  return (flags & FLAG.equipable) !== 0 && (flags & (FLAG.firstRole << roleIndex)) !== 0 && getEquipPart(itemId, state) === part;
}

// 布置时可以改一名角色的哪些项
export const ROLE_FIELDS = [
  ...EQUIP_PARTS.map((_, part) => `equip${part}`), 'level', 'maxHp', 'hp', 'maxMp', 'mp', 'attackStrength', 'magicStrength', 'defense', 'dexterity', 'fleeRate', 'magics', 'poisons'
];

// 布置里的一项怎样编辑；changes 是同一份布置里的其他修改，体力的上限可能已经改过
export function getSetupEditor(key, changes, state) {
  if (isTableKey(key)) return getTableEditor(key);
  const equip = key.match(EQUIP_KEY);
  if (equip) {
    const items = listObjects('item').filter((id) => canEquip(id, Number(equip[1]), Number(equip[2]), state));
    return { type: 'select', options: [[0, '无'], ...items.map((id) => [id, getObjectName(id)])] };
  }
  const editor = getEditor(key, state);
  const limitKey = key.replace(/ hp$/, ' maxHp').replace(/ mp$/, ' maxMp');
  const limit = limitKey === key ? undefined : changes.find((change) => change.key === limitKey)?.value;
  return limit === undefined ? editor : { ...editor, max: limit };
}

const parseParty = (value) => String(value).split(',').map(Number);

function check({ key, value }, state) {
  if (key === 'party') {
    const ids = parseParty(value);
    const isValid = ids.length >= 1 && ids.length <= PARTY_SIZE && new Set(ids).size === ids.length && ids.every((id) => state.roles[id]);
    if (!isValid) throw new CommandError(`队伍应为 1～${PARTY_SIZE} 名不同的角色`);
    return;
  }
  const equip = key.match(EQUIP_KEY);
  if (equip) {
    if (value !== 0 && !canEquip(value, Number(equip[1]), Number(equip[2]), state)) throw new CommandError(`${describeKey(key).name}不能在这个部位装备${getObjectName(value)}`);
    return;
  }
  const editor = getEditor(key, state);
  if (!editor || key.startsWith('enemy ')) throw new CommandError(`不能布置：${key}`);
  const reason = checkValue(editor, value);
  if (reason) throw new CommandError(`${describeKey(key).name}的“${describeKey(key).label || '数量'}”${reason}`);
}

// 先换人、换装备、改上限，再改其余的：体力不能超过上限，属性要按换好的装备折算
const getOrder = ({ key }) => (key === 'party' ? 0 : EQUIP_KEY.test(key) ? 1 : / max[HM]p$/.test(key) ? 2 : 3);

// 对原版数据表的修改不在此列，交给补丁
export function applySetup(changes, state) {
  const steps = changes.filter(({ key }) => !isTableKey(key)).sort((a, b) => getOrder(a) - getOrder(b));
  for (const change of steps) {
    check(change, state);
    const { key, value } = change;
    const equip = key.match(EQUIP_KEY);
    if (key === 'party') setRoleGroup(...[0, 1, 2].map((i) => (parseParty(value)[i] ?? -1) + 1));
    else if (equip) state.roles[Number(equip[1])].equipments = { ...state.roles[Number(equip[1])].equipments, [equip[2]]: value };
    else writeValue(key, value, state, null);
  }
}
