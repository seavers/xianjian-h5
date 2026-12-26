// 原版编号对应的中文叫法，面板、资料库与指令说明共用

export const DIRECTIONS = ['下', '左', '上', '右'];
export const EQUIP_PARTS = ['头戴', '披挂', '身穿', '手持', '脚穿', '佩带'];
export const ELEMENTS = ['风', '雷', '水', '火', '土'];
export const STATUSES = ['疯魔', '定身', '昏睡', '咒封', '傀儡', '天罡战气', '金刚护体', '仙风云体', '醉仙望月'];

// 指令 0x17、0x19、0x1A 使用的角色属性编号，与存档中的排列一致
const STAT_NAMES = {
  0: '头像', 1: '战斗造型', 2: '行走造型', 3: '名字', 4: '普攻打全体', 6: '等级', 7: '体力上限', 8: '真气上限', 9: '体力', 10: '真气',
  17: '武术', 18: '灵力', 19: '防御', 20: '身法', 21: '吉运', 22: '避毒', 31: '掩护者', 64: '行走帧数', 65: '合击法术',
  68: '倒下音效', 69: '出招音效', 70: '武器音效', 71: '暴击音效', 72: '施法音效', 73: '掩护音效', 74: '濒死音效'
};
export function getStatName(statId) {
  if (statId >= 11 && statId <= 16) return `装备（${EQUIP_PARTS[statId - 11]}）`;
  if (statId >= 23 && statId <= 27) return `${ELEMENTS[statId - 23]}抗`;
  if (statId >= 32 && statId <= 63) return `仙术第 ${statId - 31} 格`;
  return STAT_NAMES[statId] ?? `属性 ${statId}`;
}

// 仙术的属性：0 无，1-5 五灵，6 毒，7 是恢复与辅助
export const getElementName = (elemental) => ['无属性', ...ELEMENTS, '毒', '辅助'][elemental] ?? `属性 ${elemental}`;

const MAGIC_TYPES = {
  0: '敌方单体', 1: '敌方全体', 2: '敌方整队', 3: '整个战场', 4: '我方单体', 5: '我方全体', 8: '变身', 9: '召唤神将'
};
export const getMagicTypeName = (type) => MAGIC_TYPES[type] ?? `类型 ${type}`;

const TOUCH_RANGE = ['脚下', '近', '中', '远', '很远'];
// 物件怎样触发脚本：1-3 走近后按确认键，4-8 碰到就触发，数字越大范围越远
export function getTriggerModeName(mode) {
  if (mode === 0) return '不触发';
  if (mode <= 3) return `按键调查（${['近', '中', '远'][mode - 1]}）`;
  return `碰到即触发（${TOUCH_RANGE[mode - 4] ?? `范围 ${mode}`}）`;
}

export function getObjectStateName(state) {
  if (state < 0) return `暂时消失（回来后${getObjectStateName(-state)}）`; // 指令 0x52 把原来的状态取负，到时再还原
  return ['隐藏', '出现', '挡路'][state] ?? `状态 ${state}`;
}
