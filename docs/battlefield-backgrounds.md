# 战斗背景轮换与无损资源

对战、闯关通过 `BattleBackgrounds` 共用随机轮换：保留原有五张图，并加入赤壁、官渡夜战、曹营、江岸、雪地五张图。每一轮随机洗牌后依次使用全部十张；跨轮避免连续重复。选中的地图在入场前加载完成，失败时沿用既有回退策略。剧情模式沿用当前共享底图机制，章节进行中不会切图。

`assets/battle/backgrounds/extra-backgrounds.json` 记录五张用户原图名称、尺寸、SHA-256 和压缩后文件大小。原图不缩放、不裁剪、透明度和逐像素 RGBA 不变；生成有损 JPEG 不符合此批素材要求。重新导入或复核：

```powershell
py -3 tools/import-extra-backgrounds.py --source-dir "E:\工作2\小兵三国\背景\新建文件夹"
py -3 tools/import-extra-backgrounds.py --source-dir "E:\工作2\小兵三国\背景\新建文件夹" --check
py -3 tools/optimize-web-images.py --check
```

新增图单独以无损 WebP 存储，每次只预取当前需要的地图，不加入首屏批量资源包；发布时须把全部地图与对应版本一起上传。微信构建为每张地图分配独立子包。为满足总包大小约束，`src/platform/wechat-image-variants.json` 记录其他资源可用的逐像素无损 WebP；微信输出映射后缀，Web 与原始 PNG 不变。生成时校验 PNG 源文件 SHA-256 和变体指纹；更改源图后先更新 `web/optimized/manifest.json` 及微信变体映射，重新做逐像素核验和真机兼容测试，不可把失败校验改为静默回退旧图。
