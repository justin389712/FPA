# Fund Performance Analysis — GitHub Pages + Actions + Cloudflare Worker 部署指南

本仓库同时支持：
1. **GitHub Pages + GitHub Actions（自动更新内置默认基金池）**：手机和桌面浏览器打开即用，无需安装 Python，每个交易日收盘后自动刷新默认基金与基准净值。
2. **Cloudflare Worker 免费云端代理（随时实时拉取任意新基金/基准）**：与本地版体验一致，在网页中随时输入任意 **Yahoo Ticker / ISIN / FT Markets 代码 / 国内 6 位基金与 ETF 代码** 实时抓取，并自动保存在当前设备的浏览器本地存储（`localStorage`）中。

---

## 第一步：部署到 GitHub Pages（约 2 分钟）

1. 在 GitHub 新建一个仓库（例如 `fund-analysis-dashboard`，Public 或 Private 均可，免费账号使用 GitHub Pages 建议选 Public）。
2. 将本压缩包解压后的**全部文件和文件夹**（包含隐藏文件夹 `.github/`、`index.html`、`cloud-config.json`、`scripts/`、`cloudflare-worker/`）上传并推送到 `main` 分支。
3. 在仓库页面进入 **Settings → Pages**：
   - **Source** 选择 `Deploy from a branch`
   - **Branch** 选择 `main` 和 `/ (root)`，点击 **Save**。
4. 等待 1 分钟，打开生成的 `https://<你的用户名>.github.io/<仓库名>/`，手机和电脑即可直接访问！
5. **开启每日自动更新**：进入仓库的 **Actions** 标签页，启用 `Daily Refresh Fund Analysis Dashboard`（也可以随时点击 **Run workflow** 立即手动更新）。

---

## 第二步：配置 Cloudflare Worker 免费实时抓取（约 3 分钟，可选但强烈推荐）

完成此步骤后，在手机或任意电脑打开 GitHub Pages 网址，即可随时输入任意新基金/基准实时拉取 Yahoo Finance、FT Markets 与天天基金数据：

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/)（免费账号即可，每天 10 万次免费请求，无需绑卡）。
2. 左侧菜单点击 **Workers & Pages → Create → Create Worker**，命名如 `fund-analysis-api`，点击 **Deploy**。
3. 点击 **Edit code**，清空默认代码，将本仓库中 `cloudflare-worker/worker.js` 的全部内容粘贴进去，点击右上角 **Deploy**。
4. 复制生成的 Worker 网址（形如 `https://fund-analysis-api.xxxxx.workers.dev`）。
5. 回到 GitHub 仓库，编辑根目录下的 `cloud-config.json`，填入你的 Worker 网址并提交：
   ```json
   {
     "apiBaseUrl": "https://fund-analysis-api.xxxxx.workers.dev"
   }
   ```
6. 刷新 GitHub Pages 网页，点击右上角 **Data Import**，看到 **Cloud Live-Fetch Proxy · Connected** 即可随时在手机和电脑上实时导入任意新基金与基准！
