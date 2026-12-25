# 发布管线细节

## 目录与命令

| 位置 | 用途 |
|---|---|
| `tools/release.mjs` | 唯一入口：`status` / `source` / `publish` / `release` / `verify` |
| `temp/release/source` | 从远端 `master` 拉出的干净工作树，用于隔离提交 |
| `temp/release/build` | 从远端 `master` 拉出的干净工作树，用于校验与构建 |
| `temp/release/published.json` | 最近一次发布的源码提交、资源提交、站点提交、包名 |
| `temp/release/http.txt` / `http.bin` | 线上核验用的临时下载文件 |

`temp/` 已被 `.gitignore` 忽略，随时可以整个删掉；脚本会重建工作树（`git worktree`，共享对象库，不重复下载）。

```powershell
node tools/release.mjs status                                   # 远端、本地、线上三方对照
node tools/release.mjs source --files src/a.ts docs/b.md --message "说明"
node tools/release.mjs publish                                  # 校验 + 构建 + 发布 + 核验
node tools/release.mjs publish --skip-check                      # 复用已通过的校验，只构建 Web
node tools/release.mjs release --files ... --message "说明"       # 提交推送 + 发布 + 核验
node tools/release.mjs verify                                   # 只读核验线上并打印链接
```

## 提交为什么必须隔离

根目录工作区常年落后远端几十个提交，且混着多位协作者未提交的文件。`git status` 里的 `??` 有很多其实早已在远端，本地只是索引旧；直接 `git add -A` 会把别人上线的文件当删除提交，等于回滚线上内容。

`source` 的做法：`git fetch` 对齐远端 → `git worktree add --detach temp/release/source <远端 master>` → 把 `--files` 指定路径从根目录拷入（路径不存在则删除）→ `npm run check`（或退化校验）→ 提交 → `git push origin HEAD:master`（快进，无 `--force`）。

## 站点仓库的两段提交

`dist/web`（或 `dist/web-live`）里文件分两类：

- **资源**：`assets/**`、`optimized/**`、根目录 `battle-assets-<hash>.bin`。
- **入口**：其余文件，含 `index.html`、`game.js`、`game-<hash>.js`、`style.css`、`audio-credits.txt`、`soldier-preview*` 和生成的 `version.json`。

发布顺序：

1. 用 Git Data API 为变化的资源建 blob（先按 `sha1("blob <len>\0"+内容)` 与远端树比对，只上传差异）；有变化就提交 `Publish game assets from <源码短哈希>` 并把 `main` 非强推推进到该提交，记为 `assetCommit`。
2. 入口页注入镜像：

   ```html
   <meta name="battle-assets-mirror" content="https://cdn.jsdelivr.net/gh/<站点仓库>@<assetCommit>/">
   <meta name="battle-assets-mirror-fallback" content="https://raw.githubusercontent.com/<站点仓库>/<assetCommit>/">
   ```

   写入 `version.json`：

   ```json
   {"includesUncommittedChanges":false,"bundle":"game-<16位哈希>.js","sourceCommit":"<40位>","assetCommit":"<40位>","builtAt":"<ISO>"}
   ```

3. 提交入口文件到 `main`，再核验。

推送前会重新读取 `main` 头，若已被别人推进则中止（`force:false`），不覆盖。

## 核验项

- `version.json` 的 `bundle` 与 `sourceCommit` 等于本次发布。
- 入口页含本次 `game-<hash>.js`，镜像地址含本次 `assetCommit`。
- 入口脚本可下载且字节数与本地一致；首个资源包可下载。
- 全部通过才打印 `https://809481855-source.github.io/xiaobing-sanguo-play/?v=<源码短哈希>`。

Pages 生效通常 1–3 分钟；脚本最多等 6 分钟，超时后可用 `verify` 复查，不要提前对外发链接。

## 环境与常见问题

- **Pages 404 / 创建 Pages 返回 422**：账号套餐不支持私有仓库的 Pages。站点仓库必须 public；改公开后 `POST /repos/<owner>/<repo>/pages`（`build_type=legacy`，分支 `main`，路径 `/`）。
- **`gh` 报 TLS handshake timeout**：本机 `gh` 走 API 会超时，但 `gh auth token` 可离线取到令牌；`tools/release.mjs` 用 Node `fetch` 调 API，用 `curl.exe` 读 Pages（GitHub Pages 对 Node 自带 fetch 会误回 404）。
- **`npm run check` 在微信分包体积处失败**：当前正式源码 `dist/wechat` 已超出 30 MiB 总上限，与是否本次改动无关。脚本退化为 `typecheck + test + node tools/build.mjs --web-only`，并打印原始报错；修好分包或提高上限后会自动回到完整 `check`。
- **构建产物缺 `game-<hash>.js` / 包名与哈希不符**：构建未走 `versionWebEntry`，不要发布，重跑 `node tools/build.mjs`（或 `--web-only`）。
- **回滚**：脚本在最后打印「回滚点」提交；需要回退时把 `main` 指回该提交（非强推或经确认后用 `git push --force` 明确覆盖），并重新核验 `version.json`。

## 边界

- 本 Skill 只负责提交、推送、发布与核验；玩法、数值、美术是否合格按各自 Skill 与用户要求判断。
- 用户没有明确要求推送/上线时，只做到本地提交与自检，不擅自 push 或发布。
- 不发布源码仓库内容、草稿、PSD、参考图、临时录制、凭据；`dist/wechat` 只能在微信开发者工具里上传审核，不等于 H5 链接。
