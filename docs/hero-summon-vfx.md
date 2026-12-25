# 武将召唤与升级特效

## 召唤成功：原动势翡翠光柱

只在真实开战部署或招募上场时记录 `heroSummonedAt`；对战、闯关和剧情用同一个战斗事件和播放器。刷新卡牌、解锁空栏位及复活不播绿色召唤光。召唤数值、武将可行动时点、其他战斗特效不变。

- 以用户提供的 `huaban-6689628944.gif` 为逐帧来源。提取原有柱形光场、斜切卷光、外扩双环和菱形碎光，换成翡翠绿；不重新描画粒子、改变尺度关系或重排动势。原 GIF 为合成图，没有独立透明光效层；使用时间差和颜色分离近似恢复光效的透明度，不把原灰色背景和静态标识带入战场。
- 从原动画最暗的起势帧开始，保留全部 40 帧和原 30 毫秒间隔，在场内一次播放 1.2 秒。脚下同样锚定 `heroSlotFootprint`，透明光带可绕到角色面前，血条、等级和名字仍在 HUD 独立前景。解锁后立即招募时，召唤光替代黄色底环。
- `py -3.12 tools/import-hero-summon-reference.py <参考GIF>` 预烘焙 `assets/battle/hud/hero-summon-fx.png`（需要 Pillow 和 NumPy）。透明 RGBA，单帧 128×160，局部脚点 (64,117)，每行 8 帧。每次渲染单个召唤只需一次贴图绘制，无 GIF 实时解码、Canvas 模糊或粒子更新。重导后运行 `py -3.12 tools/optimize-web-images.py --only assets/battle/hud/hero-summon-fx.png` 更新无损 Web 变体。

## 武将升级：保留原金色扫光

只有升级卡实际成功才记录 `heroUpgradedAt`。升级或按既有规则复活仍使用原金色扫光和 .71 秒节奏；若召唤与升级接近，同栏位优先播放金色升级光，不叠播。解锁空位的黄色提示是另一套效果。

金色图集保留原始像素和帧序，来自旧版 VFX Studio 翡翠环（任务 `f393a4e8c85e4d088724136b6918d241`）的换色。若需重建旧金色图集，用 `tools/import-hero-summon-vfx.py <Studio任务目录> --output <临时PNG>` 裁出旧版绿环，再用 `tools/recolor-hero-upgrade-vfx.py <临时PNG>` 换色，不要覆盖新版翡翠光柱。
