# 实装、自检与发布

## 实装位置：以当前代码为准

| 工作 | 首选入口（相对项目根目录） |
|---|---|
| 攻速、蓄力、半宽、爆发半径、分裂和轨道 | `src/battle/combat/hero-skill-rules.ts`、`skill-presets.ts` |
| 出手挂点与方向、飞行与碰撞、真实命中事件 | `src/battle/combat/hero-skill-origin.ts`、`weapons.ts`、`hero-projectile.ts`、`core.ts` |
| 序列播放、光带、拖尾、命中效果与图层 | `src/battle/hero-skill-sequence.ts`、`hero-skill-fx.ts`、`hero-flight-fx.ts`、`attack-fx.ts`、`skill-impact-fx.ts`、`field.ts` |
| 美术来源与跨端打包 | `assets/battle/vfx/hero-skill-sequences.json`、`tools/import-hero-skill-sequences.py`、`src/resources.ts`、`src/battle/art.ts` |
| 当前规则速查 | `docs/hero-skill-vfx.md`；遇到不一致，以本轮要求与当前共享实现为准 |

两个模式都以 `createPlayerCombatSetup` 初始化我方并运行 `CombatCore`。不能在 `src/challenge/` 另抄武将规则。更新首发、触发、分支和淡出时，让模拟负责数值和真实命中，画面只消费事件；画面的帧率/加载/层级不应决定谁扣血。暂停按战斗时钟冻结；没有目标/结算/切换场景时不要残留旧回调、伪命中或无限弹体。

### 命中与反馈

先按[击中后的设计流程](hit-design-workflow.md)确定接触点、主爆和余光；这里列实际接入的位置与回归约束。

- 连续扫掠位移的整段，不能只看下一帧终点；用主体的有效半宽及目标半径计算命中。张飞的持续连锁由 `thunder-channel.ts` 按真实链路和脉冲结算，不按电弧沿线扫掠；诸葛亮的卫星沿各自轨迹可擦伤。普通贯穿一次只对同一单位结算一次；真正爆发以碰撞点为中心，并共用明确的可见尺寸与伤害半径。不要让已预测在本步倒下的敌人吃掉后续弹道。装饰尾光不当作未命中的伤害来源。
- 吕布和诸葛亮分支不再次分裂、不选原主目标，不把同一余敌算作三人；目标不足时少发，不虚构命中。诸葛亮卫星保持原轨道位置再分流，吕布分支伤害为主击的 50%。详细的其他现有倍率以配置为准，不因美术修改自动重做全局数值。
- 先优先处理攻击或靠近己方战车的威胁，无紧急威胁时武将按小兵 → 武将 → 战车索敌；区分「瞄准优先级」和「实际碰到途经单位」。双方使用同一规则，不能因为范围、扩散或远射被动跳过小兵而先打战车。友军不扣血。

### 发射口与退场

- 普通释放由 `collectAttacks` 在发射成功时记录 `muzzle`；张飞的持续连锁由 `advanceThunderChannels` 在开始时记录。坐标共用真实武器挂点并按人物前后层绘制；`resolveHeroWave` 记录无伤害的 `dissolve`。未命中退出画主体余光和路径残粒，触敌终止保留尾迹、交给实际命中负责爆点。张飞用近端发射闪光、随目标更新的连锁电弧和断电余辉，不新增飞行物；持续期间的脉冲和目标变化以共享战斗实现为准。
- `hero-skill-sequences.json` 中 `lifecycle` 登记两张各含九行四帧的 Studio 源图衍生图集；`tools/import-hero-skill-lifecycle.py` 负责切分、对齐挂点、按武将调色和打包。用 `tests/hero-skill-lifecycle.test.ts` 验证实际释放、空放退出、视觉与伤害隔离。

### 资源接入

先预览再换资源。项目 importer 当前 `BASE` 按已审过的历史任务目录和帧段映射，**不是任意新图集通用导入器**；换角色时核对相应映射，保持未改角色的图集与来源 ID。用临时输出目录比对，再更新 `assets/battle/vfx/` 和 manifest。确认 runtime 资源清单、微信战斗分包与离线版登记完整。网页版如现有构建使用核心资源包，应保证武将技能图先于实际战斗到位，不因为动作图集渐进加载丢失技能画面。WebP 变体必须验证与 PNG 的 RGBA 像素一致。

## 自检清单

- 原图：打开实际图集，看透明、帧序、轴心、方向、颜色、间隔。代表场景至少展示近远、斜向/反向、爆发与消散；看多个武将特效叠加后血条或跳字仍可读。
- 玩法：用双方场景验「同一路径多个敌人都命中」「外侧和友军不命中」「不能先打低优先级战车」。验侧缘、多弹同一帧、原目标死亡后已有弹仍独立飞、分裂打三个不同目标/目标不足、吕布半伤、貂蝉 1 秒、紫电两种距离、诸葛亮三小球独立位置和伤害。对战与闯关均跑共享回归；至少一次实际渲染检查，不能只用画稿或截图代替伤害记录。
- 常用命令：`npm.cmd run check`（类型、测试、Web/微信/离线构建）。必要时用 `node --test tests/hero-skill-rules.test.ts tests/hero-projectile.test.ts tests/hero-cast-fx.test.ts tests/hero-skill-vfx.test.ts tests/thunder-channel.test.ts` 先定位；换 PNG 后用 `py -3 tools/optimize-web-images.py`（Windows 使用 Python 3/Pillow）及 `--check`，有新增媒体再跑 `npm.cmd run assets:report -- --write`。构建绿不代表真机或微信正式审核通过；反馈测试范围和未验证环节。

## 仅在明确授权后上线

- 源码既有远端为 `809481855-source/xiaobing-sanguo`（项目历史使用 `master`）；现有 H5 试玩仓库为 `809481855-source/xiaobing-sanguo-play`。推送前读实际远端和分支，不盲写、强推或把同事未提交的血量/时间/UI 改动一起发。工作区有混合改动时，隔离目前授权并能通过检查的一组改动，从这份源码提交再构建。
- Web 仅发布构建好的 `dist/web`，不要发布源码仓库、临时预览、参考图、凭据或离线大 HTML。保持现有 GitHub Pages 试玩入口 `https://809481855-source.github.io/xiaobing-sanguo-play/`；保留带哈希的核心资源包和现行加载/回退约定。如果使用 jsDelivr 回退，URL 固定到包含该**同一份**资源包的已推送提交，不能指到旧包；核对返回体和内容哈希。
- 验证源码远端的提交、Pages 构建状态、在线版本号/资源包并打开实测进战斗。若只推了源码、站点还未更新或外网加载失败，分别如实报告。`dist/wechat` 是可导入的构建产物，不能用 H5 链接或构建成功代替官方账号上传、审核、发布。
