import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inspectAssets, projectRoot } from './assets.mjs';

const docs = 'docs/assets.md';
const args = process.argv.slice(2);
if (args.length > 1 || (args.length && !['--json', '--write'].includes(args[0]))) {
  throw new Error('Usage: npm run assets:report -- [--json | --write]');
}
const { files } = await inspectAssets();
const bytes = items => items.reduce((sum, file) => sum + file.bytes, 0);
const size = items => `${(bytes(items) / 1024).toFixed(1)} KiB`;
const usageNames = { runtime: '发布媒体', metadata: '打包进代码的元数据', source: '保留原件／备用' };
// Classify by functional ownership rather than the broad historical battle bucket.
const labels = new Map([
  ['backgrounds', '战场背景'], ['vehicles', '战车'], ['lord', '主公'], ['items', '战斗物品'],
  ['heroes', '武将原图及头像'], ['troops', '小兵原图'], ['atlases', '运行图集'],
  ['hud', '战斗界面'], ['vfx', '技能及特效'], ['battle-other', '其他战斗资源'],
  ['login', '登录'], ['story', '剧情'], ['audio', '音频'],
]);
function category(path) {
  if (!path.startsWith('assets/battle/')) return path.split('/')[1];
  const sub = path.split('/')[2];
  if (sub === 'backgrounds') return 'backgrounds';
  if (sub === 'vehicles') return 'vehicles';
  if (sub === 'characters') return 'lord';
  if (sub === 'items') return 'items';
  if (['hero-attacks', 'hero-directions', 'hero-portraits-current'].includes(sub)) return 'heroes';
  if (['new-troops', 'troop-motion', 'troop-attacks', 'elite-enemy'].includes(sub)) return 'troops';
  if (['atlases', 'recruit-atlases'].includes(sub)) return 'atlases';
  if (sub === 'hud') return 'hud';
  if (sub === 'vfx') return 'vfx';
  return 'battle-other';
}
const groups = new Map([...labels, ...[...new Set(files.map(file => category(file.path)))].filter(group => !labels.has(group)).map(group => [group, group])]);
const subset = usage => files.filter(file => file.usage === usage);
const runtime = subset('runtime');
const rows = [...groups].map(([group, label]) => {
  const items = files.filter(file => category(file.path) === group);
  const count = usage => items.filter(file => file.usage === usage).length;
  return `| ${label} | ${items.length} | ${size(items)} | ${count('runtime')} | ${count('metadata')} | ${count('source')} |`;
});
const types = [...new Set(files.map(file => file.path.split('.').at(-1)))].sort().map(type => `${type.toUpperCase()} ${files.filter(file => file.path.endsWith('.' + type)).length} 个`).join('、');
const report = `# 游戏资源清单

本表由 \`npm run assets:report -- --write\` 生成，只统计 \`assets/\` 内的实际文件；不计根目录参考图、设计交付物、临时文件或已有的构建产物。体积为源文件大小，不含 JavaScript、HTML、Base64 开销。

共 **${files.length} 个文件 / ${size(files)}**：${types}。发布端实际打包 **${runtime.length} 个媒体文件 / ${size(runtime)}**。

| 资源 | 文件数 | 原始体积 | 发布媒体 | 打包进代码的元数据 | 保留原件／备用 |
| --- | ---: | ---: | ---: | ---: | ---: |
${rows.join('\n')}
| **合计** | **${files.length}** | **${size(files)}** | **${runtime.length}** | **${subset('metadata').length}** | **${subset('source').length}** |

## 不作为独立文件发布

| 文件 | 分类 | 体积 |
| --- | --- | ---: |
${files.filter(file => file.usage !== 'runtime').map(file => `| \`${file.path}\` | ${usageNames[file.usage]} | ${size([file])} |`).join('\n')}

## 维护方式

- \`src/resources.ts\` 是运行时媒体与 Web、微信、离线 HTML 的共享清单；新增场景资产时，先接入运行时，再更新清单并重建。
- 战车、主公和物品分别归入 \`assets/battle/vehicles/\`、\`characters/lord/\`、\`items/\`；背景、界面、技能特效分别归入 \`backgrounds/\`、\`hud/\`、\`vfx/\`。
- 原始动作图、运行时图集与平台优化图各有职责，不能只因未直接发布便删除；图集映射参见 \`assets/battle/trimmed-atlases.json\` 和 \`recruit-atlases.json\`，微信衍生图映射见 \`src/platform/wechat-image-variants.json\`。
- \`preview/\` 是设计和验收材料，\`output/\` 是过程产物，不是正式运行目录；废弃方案核实引用后清理，未确认用途的协作素材不要擅自删除。
- \`npm run assets:report -- --json\` 输出逐文件路径、分类、字节数，便于筛选和制作表格。缺失、空文件或重复的发布路径会使盘点与构建失败。
`;
if (args[0] === '--json') console.log(JSON.stringify({ total: files.length, bytes: bytes(files), runtime: { total: runtime.length, bytes: bytes(runtime) }, files }, null, 2));
else if (args[0] === '--write') {
  await mkdir(join(projectRoot, 'docs'), { recursive: true });
  await writeFile(join(projectRoot, docs), report);
  console.log(`Updated ${docs}`);
} else console.log(report);
