// 剧情指令的含义：每条指令叫什么、三个参数各是什么、合起来怎么读。
// 说明文字、反向引用、参数编辑都由这一张表生成。含义以 engine/command.js 的实现为准。
//
// 每一项：编号: [名称, 参数, 说明]
//   参数  每个写作 '名称 类型'，类型见 FORMATS；没有用到的参数不写，中间空着的写 null
//   说明  {0}、{1}、{2} 处填入参数；需要视参数而变时写成函数 (a, b, c) => 说明
import { DIRECTIONS, EQUIP_PARTS, STATUSES, getObjectStateName, getStatName, getTriggerModeName } from './labels.js';
import { getObjectKind, getObjectName, getRoleName } from './objects.js';
import { getStoreName } from './stores.js';
import { getMessageText, getWordText } from './words.js';

const SELF = 0xFFFF; // 物件编号为 0 或它时，指正在执行脚本的物件自己
const toSigned = (value) => (value > 0x7FFF ? value - 0x10000 : value);
const withSign = (value) => (toSigned(value) > 0 ? `+${toSigned(value)}` : String(toSigned(value)));

const link = (kind, id, text) => ({ kind, id, text });
// 原版有几处编号落在别的种类里，此时按实际种类链接
const objectLink = (kind) => (id) => (id > 0 ? link(getObjectKind(id) ?? kind, id, getObjectName(id)) : '无');
const NAME_WORDS = [36, 37, 38, 39, 40, 41]; // 六名角色在词条表里的编号

// 每种参数怎么显示；返回文字，或指向对象的 { kind, id, text }
const FORMATS = {
  number: String,
  signed: withSign,
  count: (value) => String(value || 1),
  percent: (value) => `${value}%`,
  signedPercent: (value) => `${withSign(value)}%`,
  frames: (value) => `${value || 1} 帧`,
  item: objectLink('item'),
  magic: objectLink('magic'),
  poison: objectLink('poison'),
  enemy: objectLink('enemy'),
  object: (id) => getObjectName(id),
  team: (id) => link('team', id, `敌队 #${id}`),
  store: (id) => link('store', id, getStoreName(id)),
  scene: (id) => (id === SELF ? '当前场景' : link('scene', id, `场景 #${id}`)),
  // 四种指向脚本的参数：jump 立刻跳过去，entry 下次从那里开始，call 执行完回来，script 交给别人用
  jump: (id) => (id > 0 ? link('script', id, `#${id}`) : '结尾'), // 原版 0 号脚本就是一条“结束”
  entry: (id) => link('script', id, `#${id}`),
  call: (id) => link('script', id, `#${id}`),
  script: (id) => (id > 0 ? link('script', id, `#${id}`) : '无'),
  npc: (id) => (id === 0 || id === SELF ? '自己' : link('npc', id, `物件 #${id}`)),
  role: (index) => link('role', index, getRoleName(index)),
  member: (number) => (number === 0 || number === SELF ? '当前角色' : link('role', number - 1, getRoleName(number - 1))),
  nameWord: (wordId) => (NAME_WORDS.includes(wordId) ? link('role', wordId - NAME_WORDS[0], getWordText(wordId)) : getWordText(wordId)),
  partySlot: (index) => (index === 0 ? '队长' : `第 ${index + 1} 名队员`),
  ourSide: (toAll) => (toAll ? '全队' : '当前角色'),
  enemySide: (toAll) => (toAll ? '全体敌人' : '当前敌人'),
  direction: (value) => DIRECTIONS[value] ?? '不变',
  objectState: (value) => getObjectStateName(toSigned(value)),
  triggerMode: getTriggerModeName,
  status: (id) => STATUSES[id] ?? `状态 ${id}`,
  stat: getStatName,
  part: (value) => EQUIP_PARTS[value - 11] ?? '临时效果',
  half: (value) => (value ? '半格' : '整格'),
  message: (id) => getMessageText(id),
  avatar: (id) => (id > 0 ? `头像 #${id}` : '无头像'),
  id: (id) => `#${id}`
};

const TILE = ['X number', 'Y number', '半格 half'];
const formatTile = (_x, _y, half) => `{0}, {1}${half ? ' 半' : ''}`;
const walk = (name, who) => [name, TILE, (...tile) => `${who}走到 ${formatTile(...tile)}`];
const step = (direction) => [`向${direction}走一步`, [], `向${direction}走一步`];
const unlessScript = (scriptId, text, position) => (scriptId ? `，${text}跳到 {${position}}` : '');

const INSTRUCTIONS = {
  // ---- 流程 ----
  0x00: ['结束', [], '结束；下次仍从头执行'],
  0x01: ['结束并前进', [], '结束；下次从下一条开始'],
  0x02: ['结束并改入口', ['下次从 entry', '次数 number'], (_script, times) => (times ? '结束；下次从 {0} 开始，满 {1} 次后改为往下走' : '结束；下次从 {0} 开始')],
  0x03: ['跳转', ['目标 jump', '次数 number'], (_script, times) => (times ? '跳到 {0}，满 {1} 次后改为往下走' : '跳到 {0}')],
  0x04: ['调用', ['脚本 call', '执行者 npc'], (_script, npc) => (npc && npc !== SELF ? '由{1}执行 {0}，完成后回来' : '执行 {0}，完成后回来')],
  0x06: ['按概率跳转', ['往下走的机会 number', '否则跳到 jump'], (base, script) => (script ? `${Math.max(0, base - 1)}% 往下走，否则跳到 {1}` : `每次有 ${Math.max(0, base - 1)}% 的机会往下走`)],
  0x08: ['记住进度', [], '下次从这里的下一条开始'],
  0x0A: ['询问是或否', ['选否时跳到 jump'], '询问是或否，选否跳到 {0}'],
  0x79: ['判断队员', ['角色 nameWord', '在队伍里时跳到 jump'], '{0}在队伍里则跳到 {1}'],
  0x81: ['判断面对的物件', ['物件 npc', '距离 number', '否则跳到 jump'], '面对{0}且距离不超过 {1} 格时继续（距离大于 0 会触发它），否则跳到 {2}'],
  0x83: ['判断物件距离', ['物件 npc', '距离 number', '否则跳到 jump'], '{0}离自己超过 {1} 格则跳到 {2}'],
  0x94: ['判断物件状态', ['物件 npc', '状态 objectState', '符合时跳到 jump'], '{0}的状态为“{1}”则跳到 {2}'],
  0x95: ['判断场景', ['场景 scene', '符合时跳到 jump'], '身在{0}则跳到 {1}'],
  0xA2: ['随机往下跳', ['条数 number'], '从后面 {0} 条里随机选一条开始'],
  0xA7: ['空指令', [], '什么也不做'],

  // ---- 对话 ----
  0x3B: ['居中对白', ['文字颜色 number'], '接下来的对白显示在画面中间'],
  0x3C: ['上方对白', ['头像 avatar', '文字颜色 number'], '接下来的对白显示在上方，{0}'],
  0x3D: ['下方对白', ['头像 avatar', '文字颜色 number'], '接下来的对白显示在下方，{0}'],
  0x3E: ['提示框', ['文字颜色 number'], '接下来的文字显示在提示框里'],
  0x8E: ['收起对白', [], '收起对白'],
  0xFFFF: ['对白', ['文字 message'], '“{0}”'],

  // ---- 物件 ----
  0x0B: step('下'), 0x0C: step('左'), 0x0D: step('上'), 0x0E: step('右'),
  0x0F: ['转向', ['朝向 direction', '动作帧 number'], (direction, frame) => [direction !== SELF && '转向{0}', frame !== SELF && '用第 {1} 帧'].filter(Boolean).join('，')],
  0x10: walk('快走', '自己快步'), 0x11: walk('慢走', '自己慢慢'), 0x7C: walk('走', '自己'), 0x82: walk('飞奔', '自己飞快地'),
  0x12: ['放到队长旁边', ['物件 npc', '横向 signed', '纵向 signed'], '把{0}放到队长旁边（{1}, {2} 像素）'],
  0x13: ['放到指定位置', ['物件 npc', '横坐标 number', '纵坐标 number'], '把{0}放到像素坐标 {1}, {2}'],
  0x14: ['摆动作', ['动作帧 number'], '摆出第 {0} 帧'],
  0x16: ['让物件转向', ['物件 npc', '朝向 direction', '动作帧 number'], '{0}转向{1}，用第 {2} 帧'],
  0x24: ['改自动脚本', ['物件 npc', '自动脚本 script'], '{0}的自动脚本改为 {1}'],
  0x25: ['改触发脚本', ['物件 npc', '触发脚本 script'], '{0}的触发脚本改为 {1}'],
  0x40: ['改触发方式', ['物件 npc', '触发方式 triggerMode'], '{0}的触发方式改为“{1}”'],
  0x49: ['改物件状态', ['物件 npc', '状态 objectState'], '{0}的状态改为“{1}”'],
  0x4B: ['暂时不理会', [], '15 帧内不再追赶和触发'],
  0x4C: ['追赶队伍', ['发现距离 number', '速度 number', '无视障碍 number'], (range, speed, floats) => `离队伍 ${range || 8} 格以内就追过来，速度 ${speed || 4}${floats ? '，无视障碍' : ''}`],
  0x52: ['暂时消失', ['帧数 number'], (frames) => `消失 ${frames || 800} 帧`],
  0x6C: ['移动物件', ['物件 npc', '横向 signed', '纵向 signed'], '{0}移动 {1}, {2} 像素并迈一步'],
  0x6F: ['状态跟随', ['物件 npc', '状态 objectState'], '{0}变为“{1}”时，自己也一样'],
  0x7D: ['平移物件', ['物件 npc', '横向 signed', '纵向 signed'], '{0}平移 {1}, {2} 像素'],
  0x7E: ['改物件图层', ['物件 npc', '图层 signed'], '{0}的图层改为 {1}'],
  0x84: ['放下物品', ['物件 npc', '状态 objectState', '放不下时跳到 jump'], '把{0}放到面前，状态改为“{1}”，放不下则跳到 {2}'],
  0x87: ['播放下一帧', [], '换到下一帧动作'],
  0x9A: ['改一批物件状态', ['从物件 npc', '到物件 npc', '状态 objectState'], '{0}到{1}的状态都改为“{2}”'],

  // ---- 队伍 ----
  0x15: ['让队员转向', ['朝向 direction', '动作帧 number', '队员 partySlot'], '{2}转向{0}，用第 {1} 帧'],
  0x3F: walk('慢速乘坐', '队伍乘着自己慢慢'), 0x44: walk('乘坐', '队伍乘着自己'), 0x97: walk('快速乘坐', '队伍乘着自己飞快地'),
  0x46: ['放置队伍', TILE, (...tile) => `队伍出现在 ${formatTile(...tile)}`],
  0x65: ['换行走造型', ['角色 role', '造型 id'], '{0}的行走造型换成 {1}'],
  0x6E: ['移动队伍', ['横向 signed', '纵向 signed', '图层 number'], '队伍移动 {0}, {1} 像素'],
  0x70: walk('队伍走', '队伍'), 0x7A: walk('队伍快走', '队伍快步'), 0x7B: walk('队伍飞奔', '队伍飞快地'),
  0x75: ['设定队伍', ['第一人 member', '第二人 member', '第三人 member'], (...members) => {
    const shown = members.map((number, i) => (number ? `{${i}}` : null)).filter(Boolean);
    return shown.length ? `队伍改为${shown.join('、')}` : '队伍只留李逍遥';
  }],
  0x98: ['设定跟随者', ['造型 id', '造型 id'], (first, second) => (first ? `让造型 {0}${second ? '、{1}' : ''} 跟在队伍后面` : '不再有人跟随')],
  0xA1: ['聚到一起', [], '全队聚到队长的位置'],

  // ---- 角色属性与装备 ----
  0x17: ['装备加成', ['部位 part', '属性 stat', '数值 signed'], '{1} {2}（{0}）'],
  0x18: ['穿上装备', ['部位 part', '物品 item'], '{0}换成{1}'],
  0x19: ['增减属性', ['属性 stat', '数值 signed', '角色 member'], '{2}的{0} {1}'],
  0x1A: ['设定属性', ['属性 stat', '数值 number', '角色 member'], '{2}的{0}设为 {1}'],
  0x1B: ['增减体力', ['对象 ourSide', '数值 signed'], '{0}体力 {1}'],
  0x1C: ['增减真气', ['对象 ourSide', '数值 signed'], '{0}真气 {1}'],
  0x1D: ['增减体力与真气', ['对象 ourSide', '数值 signed'], '{0}体力与真气 {1}'],
  0x22: ['复活', ['对象 ourSide', '体力成数 number'], (_toAll, tenths) => `{0}复活，恢复 ${tenths * 10}% 体力`],
  0x23: ['卸下装备', ['角色 role', '部位 number'], (_role, part) => `{0}卸下${part ? EQUIP_PARTS[part - 1] : '全部'}装备`],
  0x55: ['学会仙术', ['仙术 magic', '角色 member'], '{1}学会{0}'],
  0x56: ['忘记仙术', ['仙术 magic', '角色 member'], '{1}忘记{0}'],
  0x5A: ['体力减半', [], '当前角色体力减半'],
  0x5F: ['倒下', [], '当前角色体力归零'],
  0x74: ['判断全队体力', ['没满时跳到 jump'], '有人体力没满则跳到 {0}'],
  0x86: ['判断已装备', ['物品 item', '件数 number', '不够时跳到 jump'], '全队装备的{0}不足 {1} 件则跳到 {2}'],
  0x8D: ['提升等级', ['级数 count'], '当前角色升 {0} 级'],

  // ---- 物品与金钱 ----
  0x1E: ['增减金钱', ['数值 signed', '不够时跳到 jump'], (_amount, script) => `金钱 {0}${unlessScript(script, '不够则', 1)}`],
  0x1F: ['获得物品', ['物品 item', '数量 count'], '获得{0} × {1}'],
  0x20: ['失去物品', ['物品 item', '数量 count', '不够时跳到 jump'], (_item, _count, script) => `失去{0} × {1}${unlessScript(script, '不够则', 2)}`],
  0x26: ['买东西', ['商店 store'], '打开{0}'],
  0x27: ['卖东西', [], '打开卖出物品的菜单'],
  0x58: ['判断物品数量', ['物品 item', '数量 number', '不够时跳到 jump'], '{0}不足 {1} 个则跳到 {2}'],
  0x8F: ['金钱减半', [], '金钱减半'],
  0x34: ['灵葫炼丹', ['没有点数时跳到 jump'], '用灵葫点数炼出丹药，没有点数则跳到 {0}'],

  // ---- 场景 ----
  0x05: ['重画画面', [null, '等待 frames'], '重画画面，等 {1}'],
  0x09: ['等待', ['帧数 number'], (frames) => `等 ${frames || 1} 帧`],
  0x38: ['离开迷宫', ['离不开时跳到 jump'], '执行当前场景的离开脚本，没有则跳到 {0}'],
  0x59: ['换场景', ['场景 scene'], '前往{0}'],
  0x62: ['驱散敌人', ['帧数 number'], '{0} 帧内敌人不追赶'],
  0x63: ['吸引敌人', ['帧数 number'], '{0} 帧内敌人从更远处追来'],
  0x6D: ['改场景脚本', ['场景 scene', '进入脚本 script', '离开脚本 script'], (_scene, enter, exit) => {
    const shown = [enter && '进入脚本改为 {1}', exit && '离开脚本改为 {2}'].filter(Boolean).join('，');
    return `{0}的${shown || '进入脚本和离开脚本都清空'}`;
  }],
  0x99: ['改场景地图', ['场景 scene', '地图 id'], '{0}的地图换成 {1}'],

  // ---- 画面 ----
  0x35: ['震屏', ['帧数 number', '幅度 number'], (frames, level) => (frames ? `震屏 {0} 帧，幅度 ${level || 4}` : '停止震屏')],
  0x36: ['选过场动画', ['动画 id'], '准备过场动画 {0}'],
  0x37: ['播放过场动画', ['起始帧 number', '结束帧 number', '速度 number'], (_start, end) => (end ? '播放过场动画，第 {0} 到 {1} 帧' : '播放过场动画，从第 {0} 帧起')],
  0x4D: ['等待按键', [], '等待按键'],
  0x4E: ['读取上次存档', [], '读取上次的存档'],
  0x4F: ['画面变红', [], '画面渐渐变红'],
  0x50: ['画面变黑', ['速度 signed'], '画面渐渐变黑'],
  0x51: ['画面变亮', ['速度 signed'], '画面渐渐变亮'],
  0x53: ['换成白天', [], '改用白天的颜色'],
  0x54: ['换成夜晚', [], '改用夜晚的颜色'],
  0x71: ['水波', ['强度 number', '每帧变化 signed'], (level) => (level ? '画面水波，强度 {0}，每帧 {1}' : '停止水波')],
  0x73: ['画面过渡', ['方式 id', '速度 number'], '用方式 {0} 过渡到新画面'],
  0x76: ['整屏图画', ['图画 number', '过渡 number'], (picture) => (picture === SELF ? '画面全黑' : `显示整屏图画 #${picture}`)],
  0x7F: ['移动镜头', ['横向 signed', '纵向 signed', '帧数 number'], (x, y, frames) => {
    if (!x && !y) return '镜头回到队伍';
    return frames === SELF ? '镜头对准格子 {0}, {1}' : `镜头每帧移动 {0}, {1} 像素，持续 ${frames || 1} 帧`;
  }],
  0x80: ['昼夜交替', ['立即 number'], '白天与夜晚互换'],
  0x85: ['停顿', ['时长 number'], (time) => `停顿 ${(time * 80 / 1000).toFixed(2)} 秒`],
  0x8B: ['换调色板', ['调色板 id'], '改用调色板 {0}'],
  0x8C: ['颜色过渡', ['颜色 id', '速度 number', '从颜色变回 number'], (_color, _delay, isFrom) => (isFrom ? '从颜色 {0} 变回画面' : '画面变成颜色 {0}')],
  0x93: ['场景过渡', ['速度 signed'], (speed) => (toSigned(speed) < 0 ? '画面变暗，场景继续活动' : '画面变亮，场景继续活动')],
  0x96: ['结局动画', [], '播放结局动画'],
  0x9B: ['淡入场景', ['速度 number'], '淡入当前场景'],
  0xA0: ['退出游戏', [], '退出游戏'],
  0xA4: ['滚动图画', ['图画 id', null, '速度 number'], '整屏图画 {0} 滚动进入'],
  0xA5: ['图画与人物', ['图画 id', '人物 number', '速度 number'], '显示整屏图画 {0}，带人物动画'],
  0xA6: ['保留画面', [], '保留当前画面，供过渡使用'],

  // ---- 声音 ----
  0x43: ['播放音乐', ['音乐 id', '方式 number'], (_music, mode) => `播放音乐 {0}${{ 1: '，只放一遍', 3: '，渐强' }[mode] ?? ''}`],
  0x45: ['设定战斗音乐', ['音乐 id'], '战斗音乐改为 {0}'],
  0x47: ['播放音效', ['音效 id'], '播放音效 {0}'],
  0x77: ['停止音乐', ['淡出时长 number'], (time) => `音乐在 ${time ? time * 3 : 2} 秒内淡出`],
  0x78: ['保留指令', [], '原版未使用'],
  0xA3: ['播放 CD 音乐', ['曲目 number', '备用音乐 id'], '播放音乐 {1}'],

  // ---- 战斗 ----
  0x07: ['战斗', ['敌队 team', '战败时跳到 jump', '逃跑时跳到 jump'], (_team, lose, flee) => `与{0}战斗${unlessScript(lose, '战败则', 1)}${unlessScript(flee, '逃跑则', 2)}`],
  0x21: ['直接伤害', ['对象 enemySide', '伤害 number'], '{0}损失 {1} 体力'],
  0x28: ['让敌人中毒', ['对象 enemySide', '毒 poison'], '{0}中{1}'],
  0x29: ['让我方中毒', ['对象 ourSide', '毒 poison'], '{0}中{1}'],
  0x2A: ['解敌人的毒', ['对象 enemySide', '毒 poison'], '解除{0}的{1}'],
  0x2B: ['解指定的毒', ['对象 ourSide', '毒 poison'], '解除{0}的{1}'],
  0x2C: ['按等级解毒', ['对象 ourSide', '最高等级 number'], '解除{0} {1} 级以下的毒'],
  0x2D: ['给我方状态', ['状态 status', '回合 number'], (_status, rounds) => (rounds > 999 ? '当前角色一直处于{0}' : '当前角色{0} {1} 回合')],
  0x2E: ['给敌人状态', ['状态 status', '回合 number', '无效时跳到 jump'], (_status, _rounds, script) => `当前敌人{0} {1} 回合${unlessScript(script, '无效则', 2)}`],
  0x2F: ['解除状态', ['状态 status'], '解除当前角色的{0}'],
  0x30: ['临时提升属性', ['属性 stat', '百分比 signedPercent', '角色 member'], '{2}的{0}在本场战斗中 {1}'],
  0x31: ['临时换战斗造型', ['造型 id'], '本场战斗中换成战斗造型 {0}'],
  0x33: ['灵葫收妖', ['收不了时跳到 jump'], '收取当前敌人的灵葫点数，收不了则跳到 {0}'],
  0x39: ['吸取体力', ['数值 number'], '从敌人身上吸取 {0} 体力'],
  0x3A: ['我方逃跑', ['逃不掉时跳到 jump'], '逃离战斗，首领战则跳到 {0}'],
  0x41: ['标记无效', [], '算作没有效果，不消耗物品'],
  0x42: ['施放仙术', ['仙术 magic', '灵力 number', '角色 member'], '施放{0}的效果'],
  0x4A: ['设定战斗背景', ['战斗背景 id'], '战斗背景改为 {0}'],
  0x57: ['真气换威力', ['仙术 magic', '倍数 number'], (_magic, times) => `耗尽真气，{0}的基础伤害为真气的 ${times || 8} 倍`],
  0x5B: ['敌人体力减半', ['最多 number'], (limit) => `当前敌人体力减半${limit ? '，至多损失 {0}' : ''}`],
  0x5C: ['隐身', ['回合 number'], '全队隐身 {0} 回合'],
  0x5D: ['判断中毒', ['毒 poison', '没中时跳到 jump'], '当前角色没中{0}则跳到 {1}'],
  0x5E: ['判断敌人中毒', ['毒 poison', '没中时跳到 jump'], '当前敌人没中{0}则跳到 {1}'],
  0x60: ['敌人倒下', [], '当前敌人体力归零'],
  0x61: ['判断有无中毒', ['没中毒时跳到 jump'], '当前角色没有中毒则跳到 {0}'],
  0x64: ['判断敌人体力', ['百分比 percent', '高于时跳到 jump'], '当前敌人体力高于 {0} 则跳到 {1}'],
  0x66: ['投掷伤害', ['效果 magic', '威力 number'], '投掷，威力 {1}，效果同{0}'],
  0x67: ['改敌人仙术', ['仙术 number', '机会 number'], (magic, rate) => {
    if (magic === SELF) return '这名敌人不再行动';
    return magic ? `这名敌人改用 {magic:${magic}}，机会 ${Math.min(10, rate || 10) * 10}%` : '这名敌人只用普通攻击';
  }],
  0x68: ['判断敌方行动', ['是则跳到 jump'], '敌方正在行动则跳到 {0}'],
  0x69: ['敌人逃跑', [], '敌人逃离战斗'],
  0x6A: ['偷窃', ['成功率 number'], (rate) => `偷取敌人的东西，${rate ? `成功率 ${Math.min(100, Math.round((rate + 1) / 11 * 100))}%` : '必定成功'}`],
  0x6B: ['吹退敌人', ['力度 signed'], '仙术画面中把敌人往后吹，力度 {0}'],
  0x88: ['金钱换威力', ['仙术 magic'], '花掉至多 5000 文，每 5 文给{0}加 2 点基础伤害'],
  0x89: ['结束战斗', ['结果 number'], '战斗到此结束'],
  0x8A: ['自动战斗', [], '接下来的战斗自动进行'],
  0x90: ['改物件表', ['对象 object', '新脚本 script', '哪个脚本 number'], (_object, _script, field) => `{0}的${['使用', '装备', '投掷'][field] ?? '其他'}脚本改为 {1}`],
  0x91: ['判断同类敌人', ['不是第一个时跳到 jump'], '不是同类敌人里的第一个则跳到 {0}'],
  0x92: ['全队发亮', ['队员 number'], '第 {0} 名队员施法，全队发亮'],
  0x9C: ['敌人分身', ['个数 count', '分不了时跳到 jump'], (_count, script) => `敌人分出 {0} 个分身${unlessScript(script, '分不了则', 1)}`],
  0x9E: ['敌人召唤', ['敌人 number', '个数 count', '召不来时跳到 jump'], (enemy, _count, script) =>
    `召唤${enemy && enemy !== SELF ? `{enemy:${enemy}}` : '同类'} × {1}${unlessScript(script, '召不来则', 2)}`],
  0x9F: ['敌人变身', ['敌人 enemy'], '敌人变成{0}']
};

// 说明里直接写出的对象，用于“0 表示特殊含义”的参数：0x67 的仙术、0x9E 的敌人
const SPECIAL_PARAMS = { 0x67: { 0: 'magic' }, 0x9E: { 0: 'enemy' } };

const parsedParams = new Map();
// 一条指令的参数：[{ label, type } | null]，下标与参数位置一致
export function getInstructionParams(code) {
  if (!parsedParams.has(code)) {
    parsedParams.set(code, (INSTRUCTIONS[code]?.[1] ?? []).map((text) => {
      if (!text) return null;
      const split = text.lastIndexOf(' ');
      return { label: text.slice(0, split), type: text.slice(split + 1) };
    }));
  }
  return parsedParams.get(code);
}

const formatCode = (code) => `0x${code.toString(16).toUpperCase().padStart(2, '0')}`;
export const getInstructionName = (code) => INSTRUCTIONS[code]?.[0] ?? `未知指令 ${formatCode(code)}`;
export const isKnownInstruction = (code) => Object.hasOwn(INSTRUCTIONS, code);
export const listInstructionCodes = () => Object.keys(INSTRUCTIONS).map(Number);

// 把一个参数写成可以显示的内容：文字，或 { kind, id, text }
export const formatParam = (type, value) => FORMATS[type](value);

// 一条指令的说明，按顺序排列的片段：文字，或指向对象的 { kind, id, text }
export function describeInstruction({ code, param1, param2, param3 }) {
  const values = [param1, param2, param3];
  const entry = INSTRUCTIONS[code];
  if (!entry) return [`${getInstructionName(code)}（${values.join('，')}）`];
  const params = getInstructionParams(code);
  const text = typeof entry[2] === 'function' ? entry[2](...values) : entry[2];
  return addSpaces(text.split(/(\{[^}]+\})/).filter((part) => part !== '').map((part) => {
    if (!part.startsWith('{')) return part;
    const [type, id] = part.slice(1, -1).split(':');
    return id === undefined ? formatParam(params[Number(type)].type, values[Number(type)]) : formatParam(type, Number(id));
  }));
}

const toText = (part) => (typeof part === 'string' ? part : part.text);

// 编号与汉字相邻时隔开：“物件 #84 放到”
function addSpaces(parts) {
  return parts.flatMap((part, i) => {
    const pair = i > 0 ? `${toText(parts[i - 1]).at(-1) ?? ''}${toText(part)[0] ?? ''}` : '';
    return /^([\w%][\u4e00-\u9fff]|[\u4e00-\u9fff][\w#+-])$/.test(pair) ? [' ', part] : [part];
  });
}

export const toPlainText = (parts) => parts.map(toText).join('');

// 一条指令提到的对象：[{ kind, id, label, type }]，label 为它在指令里的作用
export function listReferences({ code, param1, param2, param3 }) {
  const values = [param1, param2, param3];
  return getInstructionParams(code).flatMap((param, i) => {
    if (!param) return [];
    const type = SPECIAL_PARAMS[code]?.[i] ?? param.type;
    if (values[i] === SELF && ['magic', 'enemy'].includes(type)) return [];
    const shown = formatParam(type, values[i]);
    return typeof shown === 'object' ? [{ kind: shown.kind, id: shown.id, label: param.label, type }] : [];
  });
}
