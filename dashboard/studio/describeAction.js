// 战斗行动的叫法。names 为敌人的名字，按站位排列，省略时不写目标；没有行动时返回 null
import { getObjectName } from '../../js/data/objects.js';

export function describeAction(action, names = []) {
  if (!action) return null;
  const target = names[action.target];
  const suffix = target ? ` → ${target}` : '';
  switch (action.type) {
    case 'attack': return `攻击${suffix}`;
    case 'attackAlly': return '攻击同伴';
    case 'magic': return getObjectName(action.magicId);
    case 'coop': return '合击';
    case 'useItem': return `使用${getObjectName(action.itemId)}`;
    case 'throwItem': return `投掷${getObjectName(action.itemId)}${suffix}`;
    case 'defend': return '防御';
    case 'flee': return '逃跑';
    case 'confused': return '混乱中攻击同伴';
    case 'poison': return action.poisonId ? `回合开头（${getObjectName(action.poisonId)}）` : '回合开头';
    default: return '不行动';
  }
}
