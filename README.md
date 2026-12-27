# 仙剑奇侠传 HTML5

> 🎮 基于 HTML5 Canvas 的《仙剑奇侠传 DOS 版》全功能 Web 复刻

**在线体验**：[https://seavers.github.io/xianjian-h5/](https://seavers.github.io/xianjian-h5/)

| 页面 | 用途 |
|------|------|
| [play.html](https://seavers.github.io/xianjian-h5/play.html) | 只有游戏，给玩家；首页会直接转到这里。点“开发者模式”就地展开研究工作台，游戏不中断 |
| [studio.html](https://seavers.github.io/xianjian-h5/studio.html) | 研究工作台：一边玩，一边查看、追踪、修改和试验游戏内部的数据 |
| [library.html](https://seavers.github.io/xianjian-h5/library.html) | 资料库：角色、物品、敌人、脚本、图片、音乐等，不启动游戏。从上面两页打开时盖在当前页面上，游戏停在原处等着 |

---

## 项目简介

本项目使用纯 JavaScript + HTML5 Canvas 技术，从零解析《仙剑奇侠传》DOS 版的 MKF 资源文件，并通过 JS 实现了原版脚本指令的解析与驱动执行，在浏览器中完整复刻了这款经典 RPG 的游戏体验。

无需安装任何插件或模拟器，打开浏览器即可游玩。

---

## 核心特性

- ✅ **MKF 资源解析**：支持 YJ_1 / RLE 解压缩算法，完整解包原版 `.mkf` 归档文件
- ✅ **原版脚本引擎**：精确解析并执行仙剑全部脚本指令（`sss.mkf` 五大数据块）
- ✅ **地图与场景**：等角菱形 Tile 地图渲染、场景切换、多层遮挡排序
- ✅ **角色与 NPC**：精灵动画、行走移动、碰撞检测、触发交互
- ✅ **对话系统**：Big5 → 简体中文转码，支持多行对话、颜色标注、选择分支
- ✅ **ESC 菜单系统**：状态查看、道具管理、装备穿戴、系统设置
- ✅ **商店系统**：购买 / 出售完整交互流程
- ✅ **存档系统**：支持多存档位的读取与保存（localStorage）
- ✅ **战斗系统**：回合制战斗引擎，含物理攻击、法术施放、合击技、道具使用、逃跑等
- ✅ **音乐与音效**：通过 Web Audio API + OPL 合成器播放原版 RIX 背景音乐及 VOC / WAV 音效
- ✅ **移动端适配**：触屏有可滑动换向的方向盘与确认、菜单按钮，可添加至主屏幕作为 Web App 运行

---

## 技术架构

```
xianjian-h5/
├── index.html              # 首页，转到 play.html；带 debug 参数时转到 studio.html
├── play.html               # 🎮 游玩页（入口 js/play.js、dashboard/launcher.js）
├── studio.html             # 🛠️ 研究工作台（入口 dashboard/studio.js）
├── library.html            # 📚 资料库（入口 dashboard/library.js）
├── css/                    # 三个页面的共用样式、画面样式与游玩页样式
├── pal/                    # 仙剑 DOS 原版资源文件（MKF / FON / DAT 等）
├── js/
│   ├── app.js              # startGame()：资源加载、数据初始化、主循环启动
│   ├── play.js             # play.html 的入口
│   ├── data/
│   │   ├── gameTables.js    #    解析原版数据表，游戏与资料库共用
│   │   ├── words.js         #    原版文字：名称、说明、对白
│   │   ├── labels.js        #    编号的中文叫法（部位、属性、状态、触发方式等）
│   │   ├── objects.js       #    物品、仙术、敌人、毒的资料
│   │   ├── world.js         #    场景、物件、角色的资料与坐标换算
│   │   ├── stores.js        #    商店货物表
│   │   ├── instructions.js  #    每种脚本指令的含义、参数与引用的对象
│   │   ├── scriptFlow.js    #    脚本的走向：下一条、跳到哪
│   │   ├── xref.js          #    反向引用：脚本属于谁、谁用到了它、场景出入口
│   │   └── search.js        #    按名字、编号、台词搜索
│   ├── engine/             # 🎯 游戏引擎核心
│   │   ├── state.js        #    全局状态管理（角色、场景、地图坐标等）
│   │   ├── script.js       #    脚本执行引擎（线程调度、主循环驱动、场景切换），不依赖界面
│   │   ├── command.js       #    全部脚本指令（this=触发者，参数为 p1, p2, p3, ctx），不依赖界面
│   │   ├── context.js       #    组装指令的 ctx：画面、界面、音频、时钟、战斗
│   │   ├── scriptSignals.js #    指令返回给引擎的特殊信号
│   │   ├── actor.js         #    角色坐标、行走帧、触发脚本等基础操作
│   │   ├── clock.js         #    游戏时钟（主循环帧长、等待）
│   │   ├── anim.js          #    NPC / 角色精灵动画管理
│   │   ├── rng.js           #    RNG 过场动画播放器
│   │   ├── role.js          #    角色属性存取封装
│   │   ├── obstacle.js      #    坐标换算成格子、挡路判断
│   │   ├── party.js         #    队员的站位与跟随
│   │   ├── poison.js        #    中毒发作，场景与战斗共用
│   │   ├── probe.js         #    探针：向外报告正在发生什么，并允许把流程拦下
│   │   └── thread.js        #    脚本线程数据结构
│   ├── battle/             # ⚔️ 战斗系统
│   │   ├── battle.js        #    战斗流程：选指令、轮流行动、让结果生效
│   │   ├── commandInput.js  #    选指令：按键变成每个人这一回合的行动
│   │   ├── condition.js     #    队员当前能做什么（能否行动、施法、合击）
│   │   ├── field.js         #    战场状态（双方成员与指令菜单）
│   │   ├── battleView.js    #    画出当前一帧（人物、菜单、状态栏、飘字）
│   │   ├── battleAnim.js    #    动作、受击与法术特效动画
│   │   ├── victory.js       #    胜利结算（经验、升级、修行、领悟）
│   │   ├── victoryView.js   #    结算与偷窃的提示面板
│   │   └── battleData.js    #    战斗数据加载（敌人、阵型、法术、精灵帧）
│   ├── rules/              # 📐 规则（纯函数，不碰画布与全局状态）
│   │   ├── battleRules.js   #    战斗：伤害、出手顺序、目标、逃跑、异常状态
│   │   ├── battleReward.js  #    战后：升级、修行、领悟法术、休整
│   │   ├── roleStats.js     #    角色实际属性 = 基础属性 + 装备 + 战斗临时加成
│   │   ├── estimate.js      #    伤害预估：用同一套规则反复试算
│   │   └── strategy.js      #    自动出招的打法：行动、目标、救治
│   ├── ui/                 # 🖼️ 界面绘制
│   │   ├── draw.js          #    地图与场景渲染（Tile 绘制、遮挡层级）
│   │   ├── panel.js         #    通用 UI 面板（画卷贴图框架）
│   │   ├── screenStack.js   #    界面栈（菜单、商店、确认框、标题页的打开/关闭/输入/还原）
│   │   ├── talk.js          #    对话 UI（文字渲染、翻页、选项）
│   │   ├── shop.js          #    商店交互界面
│   │   ├── input.js         #    键盘 / 触摸统一输入层
│   │   ├── touchPad.js      #    触屏方向盘（按住滑动换向）
│   │   ├── stage.js         #    画面缩放与声音开关
│   │   ├── fade.js          #    画面淡入淡出过渡效果
│   │   ├── confirm.js       #    确认对话框
│   │   ├── selectRole.js    #    角色选择菜单
│   │   ├── useItemMenu.js   #    道具使用菜单
│   │   ├── dissolve.js      #    画面过渡：溶解、进入战斗的切屏、昼夜交替
│   │   ├── ending.js        #    结局：全屏图画、滚动字幕、片尾动画
│   │   └── colors.js        #    调色板颜色常量
│   ├── esc/                # 📋 ESC 系统菜单
│   │   ├── esc.js           #    ESC 主菜单（状态、道具、装备、存档等）
│   │   ├── saveData.js      #    存档格式（按原版布局转换，不碰存储）
│   │   └── archive.js       #    存档读写（服务器自带的与本机保存的）
│   ├── resources/          # 📦 资源管理
│   │   ├── loader.js        #    MKF 文件加载器（同步 XHR + ArrayBuffer）
│   │   ├── pal.js           #    图片 / 字体 / 地图 / 精灵资源解包与缓存
│   │   ├── music.js         #    OPL 合成 RIX 背景音乐播放（Web Audio API）
│   │   └── sound.js         #    VOC / WAV 音效播放
│   ├── debug/              # 🔌 调试接口（功能区与运行中的游戏通信的唯一入口）
│   │   ├── index.js         #    对外导出 game，接上真实引擎
│   │   ├── createGame.js    #    read / run / on，统一检查时机并通知变化
│   │   ├── commands.js      #    全部调试命令（传送、获得、存读档、变速等）
│   │   ├── pauser.js        #    暂停、单步、停在断点
│   │   ├── journal.js       #    日志：剧情指令、战斗、场景、命令与数值变化
│   │   ├── values.js        #    可以追踪的数值：键、读取、比较、叫法
│   │   ├── tracker.js       #    变化追踪：哪条指令、哪次行动造成的
│   │   ├── watches.js       #    盯住数值与断点的条件
│   │   ├── snapshots.js     #    快照的存放与比较
│   │   ├── patcher.js       #    补丁：套用与还原对原版数据的修改，读写补丁文件
│   │   ├── setup.js         #    开战前的布置：队伍、装备、数值
│   │   └── landing.js       #    传送落点计算
│   ├── sim/                # 🧪 批量模拟（在后台线程里跑真实的战斗代码）
│   │   ├── headless.js      #    没有页面时的替代环境，测试也用它
│   │   ├── battleSim.js     #    按种子一场场打
│   │   ├── worker.js        #    后台线程的入口
│   │   ├── simulator.js     #    启动、停止后台线程
│   │   └── summary.js       #    统计胜率、回合数、剩余体力
│   ├── utils/              # 🔧 工具库
│   │   ├── deyj.js          #    YJ_1 解压缩算法实现
│   │   ├── view.js          #    字节流读取工具（ByteArray / DataView）
│   │   ├── canvas.js        #    Canvas 辅助函数
│   │   ├── t2s.js           #    繁简中文转换
│   │   ├── dbopl.js         #    OPL3 芯片模拟器（DosBox 移植）
│   │   ├── rixplayer.js     #    RIX 音乐格式播放器
│   │   ├── timer.js         #    异步计时器
│   │   ├── number.js        #    数值转换工具
│   │   ├── page.js          #    页面跳转（回到标题页）
│   │   ├── random.js        #    可以重现的随机数
│   │   └── lang.js          #    语言工具函数
│   └── vendor/             # 📚 第三方依赖
│       ├── react.production.min.js
│       ├── react-dom.production.min.js
│       └── htm.umd.js
└── dashboard/              # 🛠️ 功能区（研究工作台与资料库）
    ├── studio.js            #    studio.html 的入口
    ├── launcher.js          #    在 play.html 里就地展开、收起研究工作台，点了才下载
    ├── studio/              #    研究工作台
    │   ├── shell.js         #      组装顶栏、工作区、检查器
    │   ├── sizes.js         #      画面倍数与各栏宽度
    │   ├── store.js         #      界面自己的状态（工作区、选中对象、选项）
    │   ├── useGame.js       #      组件读取游戏数据、执行命令
    │   ├── search.js        #      顶栏搜索：对象与命令
    │   ├── topbar.js        #      当前状态、暂停与单步、变速、存档、性能
    │   ├── timeline.js      #      时间线：发生的事、数值变化与来由
    │   ├── valueMenu.js     #      点数值弹出的菜单：修改、盯住
    │   ├── valueEditor.js   #      各种数值的编辑表单
    │   ├── patch.js         #      补丁的保存、导入与导出
    │   ├── changesPanel.js  #      改动清单，逐条撤销
    │   ├── attention.js     #      盯住与断点的保存、开关
    │   ├── snapshotPanel.js #      快照面板、自动快照
    │   ├── describeAction.js #     战斗行动的叫法
    │   ├── inspector.js     #      检查器：选中对象的卡片与操作
    │   ├── overlay.js       #      画面上的标记，点选物件
    │   ├── lab/             #      实验：对手、方案、批量模拟与结果对比、沙盒
    │   └── workspaces/      #      五个工作区：现场、队伍战斗、剧情、地图、实验
    ├── library.js           #    library.html 的入口
    ├── libraryFrame.js      #    把资料库盖在当前页面上打开，期间游戏停住
    ├── library/             #    资料库页面：列表加卡片、成长表、战斗贴图
    ├── libraryRoute.js      #    资料库网址规则（#分区/栏目/编号）
    ├── imageExplorer.js     #    图片与音乐（MKF 全量解包展示）
    ├── cards/               #    各种对象的卡片，检查器与资料库共用
    ├── places.js            #    地点书签（场景的名字与落点）
    └── ui/                  #    通用小组件、对象链接、搜索框、贴图播放
```

---

## 资源文件说明

游戏运行需要《仙剑奇侠传》DOS 版的原版资源文件，放置于 `pal/` 目录下：

| 文件 | 说明 |
|------|------|
| `gop.mkf` | 角色 / NPC 行走精灵图 |
| `mgo.mkf` | 附加动画精灵图 |
| `map.mkf` | 全部地图数据 |
| `sss.mkf` | 核心数据表（NPC、场景、道具、角色位置、脚本指令） |
| `rgm.mkf` | 角色头像图 |
| `pat.mkf` | 调色板数据 |
| `data.mkf` | 数据块（角色属性、敌人、法术、商店等） |
| `m.msg` | 对话文本（Big5 编码） |
| `rng.mkf` | 过场动画数据 |
| `fbp.mkf` | 全屏背景图 |
| `fire.mkf` | 法术特效动画 |
| `abc.mkf` | 战斗角色精灵 |
| `ball.mkf` | 战斗投掷物精灵 |
| `f.mkf` | 战场背景图 |
| `wor16.fon` | 16×16 像素 Big5 中文点阵字体 |
| `word.dat` | 词表数据 |
| `desc.dat` | 道具描述文本 |
| `midi.mkf` / `mus.mkf` | 背景音乐（RIX 格式） |
| `sounds.mkf` / `voc.mkf` | 音效文件 |

---

## 快速开始

1. 将仙剑 DOS 版原版资源文件放入 `pal/` 目录
2. 启动一个本地 HTTP 服务器（资源加载依赖 XHR，不支持 `file://` 协议）：

```bash
# 方式一：Python
python3 -m http.server 8080

# 方式二：Node.js
npx serve .
```

3. 在浏览器中打开 `http://localhost:8080`（游玩），或 `/studio.html`（研究工作台）、`/library.html`（资料库）

### 资料库网址

资料库每一页都有自己的网址，格式为 `library.html#分区/栏目/编号`，可以收藏和后退，例如：

```
http://localhost:8080/library.html#game/npc/12
http://localhost:8080/library.html#battle/enemy/399
```

### 修改数值与补丁

在研究工作台里点任何数值都可以修改，全部改动列在顶栏的“改动”里，可以逐条撤销：

- 角色、行囊、战斗中的敌人、物件状态：只改正在玩的这一局。
- 物品、仙术、敌人、敌队、商店、剧情指令的参数：改的是原版数据，合称补丁。下次打开研究工作台时自动套用，可以导出成文件再导入。存档里保存的仍是原版的值；游玩页（`play.html`）没有打开过开发者模式时不受影响。

### 战斗实验

在研究工作台的“实验”里选一队敌人，再定最多三个方案。每个方案可以换队伍、装备、数值、敌人与仙术的参数，并设定每个人的打法。

- 在游戏里打一场：自己打，或看它自动打。打输了，或方案里有改动时，打完总会回到开战之前。
- 批量模拟：每个方案最多打 10000 场，比较胜率、回合数与剩余体力。模拟在后台线程里进行，用的是同一份战斗代码，不影响正在玩的一局；种子相同，结果就完全相同。

### Debug 模式

在研究工作台的 URL 后添加 `?debug=1` 参数可直接加载存档 1 进入游戏，跳过开场动画：

```
http://localhost:8080/studio.html?debug=1
```

---

## 开发检查

游戏本身无需构建。改动代码后，建议先跑一遍检查（需要 Node.js 22 及以上）：

```bash
npm install      # 仅首次，安装类型检查工具
npm run check    # 结构检查 + 类型检查 + 测试
```

- `check:modules`：引用的文件是否存在、`js/` 是否反向依赖 `dashboard/`、有无循环引用、规则与脚本指令是否依赖了界面、战斗的计算与画面是否越界、游玩页是否混入功能区、功能区是否绕过调试接口直接操作游戏、资料库是否加载了游戏本体、各页面读取的 DOM id 是否定义过。
- `check:types`：语法、未定义变量、模块与导出是否存在，以及新增的类型错误。
- `test`：存档读写、战斗规则、调试接口、批量模拟与真实战斗是否一致、资料库网址等测试。标为 `todo` 的是已知缺陷，会显示 ✖ 但不算失败。

历史遗留问题记录在 `tools/baseline.json`，只许减少。修掉一部分后，用 `npm run check:modules -- --update` 或 `npm run check:types -- --update` 收紧。

---

## 致谢

- 仙剑奇侠传（1995）—— 大宇资讯 / SoftStar
- [SDLPal](https://github.com/sdlpal/sdlpal) —— 仙剑 DOS 版 C 语言跨平台移植项目，本项目参考了其对 MKF / 脚本 / 战斗等子系统的还原实现

---

## 许可证

本项目为个人学习研究项目，仅用于技术交流。游戏资源版权归原始版权方所有。
