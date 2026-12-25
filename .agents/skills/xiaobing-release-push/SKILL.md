---
name: xiaobing-release-push
description: 提交、推送《小兵三国》源码并发布 H5 到 GitHub Pages，核验线上后交出微信可打开的链接。任何 AI 都用同一套命令，不整树提交、不强推。
---

# 小兵三国 · 提交、推送与 H5 发布

1. **先看清状态。** 运行 `node tools/release.mjs status`：它读取远端 `master`（经 GitHub API）、本地 `origin/master`、落后/领先提交数、未提交改动数量，以及线上 `version.json`。工作区落后远端时禁止整树提交——本项目历史工作区经常落后几十个提交，直接把整棵树推送回去会删掉别人已上线的文件。
2. **只提交本轮授权的文件。** 用 `node tools/release.mjs source --files <路径…> --message "说明"`。脚本会从远端 `master` 建一个干净工作树（`temp/release/source`），只把指定文件/目录拷进去、跑校验、提交并快进推送；不会带上其他人的未提交改动。删除文件也用同样方式（路径在根目录不存在即视为删除）。不要用 `git commit -a` 或 `git add -A` 在根目录整树提交。
3. **发布前必须干净构建。** `node tools/release.mjs publish` 永远从远端 `master` 的干净工作树构建（`temp/release/build`），不拿根目录里混着别人改动的 `dist/` 发布。校验顺序是 `npm run check`；当前正式源码的微信分包超过 30 MiB 上限时，脚本会如实打印原因并退化为类型检查 + 全量测试 + Web 构建，不静默跳过。
4. **发布目标固定。** 源码仓库 `809481855-source/xiaobing-sanguo`（`master`）；H5 仓库 `809481855-source/xiaobing-sanguo-play`（`main`，只放构建产物）；入口 `https://809481855-source.github.io/xiaobing-sanguo-play/`。只发 `dist/web`/`dist/web-live`，不发源码、PSD、参考图、临时录制、凭据或离线大 HTML。仓库必须保持 **public**：当前账号的套餐不支持「私有仓库 + Pages」，私有仓库开 Pages 会返回 422，线上会 404。
5. **两段提交。** 资源（`assets/`、`optimized/`、`battle-assets-*.bin`）先提交成资源提交，再把入口页、`game-*.js`、`style.css`、`version.json` 提交到 `main`；入口页会写入指向资源提交的 jsDelivr / raw 镜像 `<meta>`，`version.json` 记录 `sourceCommit`、`assetCommit`、`bundle`、`builtAt`。原子更新用非强推的 ref 更新，远端被推进时立即中止，不覆盖。
6. **核验后再说上线。** 脚本轮询线上 `version.json`、入口页、带哈希入口脚本和资源包，全部对上才打印 `https://809481855-source.github.io/xiaobing-sanguo-play/?v=<源码短哈希>`。超时就说明「Pages 尚未切换」，不要发未经核验的链接；只推源码、只提交代码都不等于已上线。
7. **失败就停。** 类型检查、测试或构建失败时不要继续推送/发布；`npm run check` 的微信分包体积失败属于当前正式源码的已知问题，可照第 3 条退化处理，但要在汇报里写明。任何一步 abort 都要保留最后一个可用线上版本（脚本会打印回滚点提交）。
8. **微信可用性。** 交付的是可转发到微信聊天的 **H5 网页**，不是官方微信小游戏；`dist/wechat` 需要开发者工具上传审核。没有真机实测时如实说明，不把 H5 链接说成已审核发布的微信小游戏。

细节（文件分类、镜像规则、回滚、常见报错）见 [发布管线](references/pipeline.md)。
