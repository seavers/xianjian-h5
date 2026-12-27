// 战场状态：体力等数值与菜单由战斗流程（battle.js）修改；动画只改站位和姿势，绘制只读取
// 双方成员数组始终是同一个对象，进入新战斗时清空重填
export const players = [];
export const enemies = [];

export const field = {
  running: false,
  battleId: 0,
  isBoss: false,            // 首领战不能逃跑
  enemyBlow: 0,             // 下一个法术把敌人吹退的力度（0x6B），负数向左上方
  sceneWave: null,          // 进入战斗前场景的水波纹，战后恢复
  hidingTime: 0,            // 我方隐身的剩余回合；负数表示刚用了隐蛊，等行动结束才生效（0x5C）
  defeated: [],             // 站位已被召唤来的同伴占用的阵亡敌人，胜利时仍要计入经验与金钱
  turn: 0,
  order: [],                // 本回合的出手顺序，见 rollTurnOrder；选择指令时为空
  orderPosition: 0,         // 正在执行 order 中的第几个
  phase: 'select',           // 'select' 选择指令 | 'action' 行动 | 'end' 结算
  showCommandUI: false,      // 是否显示左下角的指令菜单与右下角的角色状态栏

  // 指令菜单
  menuState: 'main',         // 'main' | 'magic' | 'more' | 'more_item' | 各种选择目标的状态
  activePlayerIndex: 0,      // 正在选择指令的角色
  selectedAction: 0,         // 0 攻击，1 法术，2 合击，3 更多
  selectedMoreIndex: 0,
  selectedMoreItemIndex: 0,  // 0 使用，1 投掷
  selectedMagicIndex: 0,
  magicScrollRow: 0,
  targetEnemyIndex: 0,
  targetPlayerIndex: 0,
  pendingAction: null,       // 正在选择目标的行动

  isAutoAttack: false,       // 围攻中：全队每回合都用普通攻击，直到按取消键
  wasAutoAttack: false,      // 上一回合是围攻，重复时继续围攻
  hasCooped: false           // 本回合已放出合击，其余队员不再行动
};
