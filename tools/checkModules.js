// 结构检查：tsc 覆盖不到的部分
//   1. 各页面引用的脚本、样式和页面必须存在
//   2. 游戏区 js/ 不允许依赖功能区 dashboard/
//   3. 不允许循环引用
//   4. 规则、指令与脚本引擎不允许依赖界面，需要的功能经 ctx 传入
//   5. 战斗的“算”与“演”分开：规则不直接取随机数、不碰浏览器；动画与绘制不调用规则、不修改体力
//   6. 页面各管各的：play.html 开始时不加载功能区和 React，library.html 不加载游戏本体
//   7. 功能区只经 js/debug 与运行中的游戏通信，不直接调用引擎、战斗与界面
//   8. 每个页面用到的模块，getElementById 读取的 id 必须在该页面定义过
// 用法：npm run check:modules；消除历史问题后运行 npm run check:modules -- --update 收紧基线
import { existsSync, globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isUpdate, readBaseline, writeBaseline } from './baseline.js';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const files = globSync('{js,dashboard}/**/*.js')
  .map((f) => f.split(path.sep).join('/'))
  .filter((f) => !f.startsWith('js/vendor/'))
  .sort();
const sources = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));
const pages = new Map(globSync('*.html').sort().map((f) => [f, readFileSync(f, 'utf8')]));
const errors = [];

// 步骤 1：页面里的 src、href
for (const [page, html] of pages) {
  for (const [, spec] of html.matchAll(/\s(?:src|href)=['"]([^'"#?]+)/g)) {
    if (!/^https?:/.test(spec) && !existsSync(spec)) errors.push(`${page} 引用了不存在的文件：${spec}`);
  }
}

// 步骤 2：收集依赖；静态 import 用于判断循环，动态 import 只参与方向与页面检查
const staticDeps = new Map();
const allDeps = new Map();
for (const [file, text] of sources) {
  const resolve = (spec) => path.posix.join(path.posix.dirname(file), spec);
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  staticDeps.set(file, ast.statements
    .filter((s) => (ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) && s.moduleSpecifier)
    .map((s) => resolve(s.moduleSpecifier.text))
    .filter((dep) => sources.has(dep)));
  allDeps.set(file, ts.preProcessFile(text).importedFiles.map(({ fileName }) => resolve(fileName)).filter((dep) => sources.has(dep)));

  if (file.startsWith('js/')) {
    for (const { fileName } of ts.preProcessFile(text).importedFiles) {
      if (resolve(fileName).startsWith('dashboard/')) errors.push(`${file} 不允许依赖功能区：${fileName}`);
    }
  }
}

// 从 start 出发，沿依赖能到达的全部文件，默认只看静态依赖
function reachableFrom(start, deps = staticDeps) {
  const seen = new Set();
  const stack = [...deps.get(start)];
  while (stack.length > 0) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    stack.push(...deps.get(file));
  }
  return seen;
}

// 步骤 3：能沿依赖走回自己的文件即处于循环中
for (const file of files) {
  if (reachableFrom(file).has(file)) errors.push(`${file} 处于循环引用中`);
}

// 步骤 4：脚本与规则层直接或间接都不能依赖界面
const HEADLESS = /^js\/(rules\/|battle\/(victory|field)\.js|engine\/(command|script|actor|anim|clock)\.js)/;
const PRESENTATION = /^js\/(ui\/|esc\/|battle\/(battle|battleView|battleAnim|victoryView)\.js|app\.js)/;
for (const file of files.filter((f) => HEADLESS.test(f))) {
  for (const dep of reachableFrom(file)) {
    if (PRESENTATION.test(dep)) errors.push(`${file} 不允许依赖界面：${dep}（应经 ctx 调用，见 js/engine/context.js）`);
  }
}

// 步骤 5：战斗的“算”与“演”互不越界
const CALCULATION = /^js\/(rules\/|battle\/victory\.js)/;
const ANIMATION = /^js\/battle\/(battleView|battleAnim|victoryView)\.js/;
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
for (const [file, text] of sources) {
  const code = stripComments(text);
  if (CALCULATION.test(file)) {
    const found = code.match(/Math\.random|\b(?:document|window|setTimeout|Date\.now)\b/);
    if (found) errors.push(`${file} 是规则层，不允许使用 ${found[0]}（随机数由参数 rng 传入）`);
  }
  if (ANIMATION.test(file)) {
    if (staticDeps.get(file).some((dep) => CALCULATION.test(dep))) errors.push(`${file} 是画面层，不允许调用规则`);
    if (/\.(?:hp|mp)\s*(?:[-+*/]?=(?!=)|\+\+|--)/.test(code)) errors.push(`${file} 是画面层，不允许修改体力或真气`);
  }
}

// 每个页面实际会用到的模块；deps 为 staticDeps 时是一打开就下载的那些
const collectPageFiles = (deps) => new Map([...pages].map(([page, html]) => {
  const entries = [...html.matchAll(/<script type="module" src="([^"]+)"/g)].map((m) => m[1]).filter((f) => sources.has(f));
  return [page, new Set(entries.flatMap((entry) => [entry, ...reachableFrom(entry, deps)]))];
}));
const pageFiles = collectPageFiles(allDeps);

// 步骤 6：玩家不必下载调试面板，点了“开发者模式”才由 launcher.js 下载；资料库不能把游戏跑起来
const PAGE_FORBIDDEN = {
  'play.html': { loaded: collectPageFiles(staticDeps), files: /^dashboard\/(?!(?:launcher|libraryFrame)\.js$)/, html: /vendor\/react/, reason: '开始时只加载游戏，不加载功能区和 React' },
  'library.html': { loaded: pageFiles, files: /^js\/(app|play|ui\/input|esc\/.*|debug\/.*|battle\/battle)(\.js)?$/, reason: '只放资料，不加载游戏本体' }
};
for (const [page, forbidden] of Object.entries(PAGE_FORBIDDEN)) {
  const loaded = forbidden.loaded.get(page) ?? new Set();
  if (loaded.size === 0) errors.push(`${page} 不存在，或没有入口模块`);
  for (const file of loaded) {
    if (forbidden.files.test(file)) errors.push(`${page} ${forbidden.reason}：${file}`);
  }
  if (forbidden.html?.test(pages.get(page))) errors.push(`${page} ${forbidden.reason}`);
}

// 步骤 7：功能区是外接的调试器。资料与规则可以直接读，运行中的游戏只能经 game.read / run / on
const LIVE_GAME = /^js\/(engine\/(script|command|context|anim|clock|probe|actor)|battle\/(battle|field|battleView|battleAnim|victory|victoryView)|esc\/.*|ui\/(?!stage\.js).*)(\.js)?$/;
const STATE = 'js/engine/state.js';
for (const file of files.filter((f) => f.startsWith('dashboard/'))) {
  for (const dep of allDeps.get(file)) {
    if (LIVE_GAME.test(dep)) errors.push(`${file} 不允许直接使用 ${dep}（应经 js/debug 的 game）`);
    if (dep === STATE && /^dashboard\/studio(\.js|\/)/.test(file)) errors.push(`${file} 不允许直接读 state（应使用 useGame）`);
  }
}

// 步骤 8：读取了但在该页面从未定义的 DOM id（面板按钮失效的主要原因）
const idsIn = (text, pattern) => [...text.matchAll(pattern)].map((m) => m[1]);
const EMBEDDED = { 'play.html': 'studio.html' }; // 运行时会把另一个页面的内容放进来
const missingIds = [];
for (const [page, html] of pages) {
  const texts = new Map([[page, html], ...[...pageFiles.get(page)].map((file) => [file, sources.get(file)])]);
  const definedIds = new Set([...texts.values(), pages.get(EMBEDDED[page]) ?? ''].flatMap((text) => idsIn(text, /\bid\s*[:=]\s*['"]([\w-]+)['"]/g)));
  for (const [file, text] of texts) {
    for (const id of idsIn(text, /getElementById\(\s*['"]([\w-]+)['"]/g)) {
      if (!definedIds.has(id)) missingIds.push(`${page} ${file}#${id}`);
    }
  }
}

const current = { missingIds: [...new Set(missingIds)].sort() };
if (isUpdate && errors.length === 0) {
  writeBaseline('modules', current);
  console.log(`✓ 结构基线已更新：未定义的 id ${current.missingIds.length} 个`);
  process.exit(0);
}

const baseline = { missingIds: [], ...readBaseline('modules') };
for (const id of current.missingIds) if (!baseline.missingIds.includes(id)) errors.push(`${id} 读取了从未定义的 id`);

if (errors.length > 0) {
  console.error('✗ 结构检查失败：');
  errors.forEach((e) => console.error('  ' + e));
  process.exit(1);
}
console.log(`✓ 结构检查通过（未定义的 id ${current.missingIds.length} 个）`);
if (current.missingIds.length < baseline.missingIds.length) {
  console.log('  历史问题减少了，请运行 npm run check:modules -- --update 收紧基线');
}
