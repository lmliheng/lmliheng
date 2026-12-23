# profile-cards · 主页 README 的动态卡片

自己部署在 Vercel 的一个小服务，取代原来的两套第三方方案，并加上 SwanLab 实验曲线：

| 卡片 | 原来 | 现在 |
| --- | --- | --- |
| 最近在做什么 | `scripts/update_readme.py` 每天跑一次 Actions，把 markdown 表格重新生成一遍（内容最旧能差一天） | `/api/activity` 请求时现算 |
| 贡献图 | `yoshi389111/github-profile-3d-contrib` 生成 SVG 推到 `output-3d-contrib` 分支 | `/api/contrib` 请求时现画 |
| 实验 loss 曲线 | SwanLab 没有贴图/嵌入入口 | `/api/swanloss` 读取预生成快照（每 30 分钟从 SwanLab 刷新） |

## 接口

| 接口 | 说明 |
| --- | --- |
| `GET /api/activity?user=lmliheng` | 最近活跃的 3 个仓库、各自默认分支最新提交、相对时间，右上角是过去 7 天的汇总 |
| `GET /api/contrib?user=lmliheng` | 贡献热力格（53 周 × 7 天）+ 底部数字面板：**贡献 / 提交 / PR / 星标 / 仓库** |
| `GET /api/contrib?user=lmliheng&style=3d` | 同一份数据的 3D 等距柱状图版本（旧的立体样式，留着备用） |
| `GET /api/swanloss?user=lmliheng&project=Adelie&metric=loss` | lmliheng/Adelie 的 loss 曲线快照：多条实验共用一张图，颜色沿用 SwanLab 配色，图例标出各自 step 范围；`?theme=light|dark` 可选 |

接口都返回 `image/svg+xml`：

- 深浅色由 SVG 内部的 `prefers-color-scheme` 切换，一个 URL 就自适应；也可以用 `?theme=light|dark` 强制。
- 缓存 `max-age=60, s-maxage=300, stale-while-revalidate=86400`，再叠加进程内 5 分钟缓存，所以刷新很快，也不会打爆 GraphQL 配额。
- 载入时有 CSS 动画：活跃卡逐行滑入，贡献图按周次一列列冒出来。动效在 `<img>` 里也会播（Chromium/Firefox/Safari）。
- 数字面板的口径写在卡片底部：贡献 = 提交 + PR + issue + 评审（GitHub 个人页的口径），星标是全部公开仓库 `stargazerCount` 之和。

## 数据来源

- `/api/activity`、`/api/contrib`：一次 GraphQL 请求取齐：仓库列表（按最近推送排序）、每个仓库默认分支的最新提交、过去一年贡献日历与各类贡献计数、全部公开仓库的星标 / fork 合计。需要环境变量 `GH_TOKEN`（只读就够的 PAT）。没有 token 时接口会返回一张说明文字的小卡片，而不是让 README 出现碎图标。
- `/api/swanloss`：**不是请求时实时拉 SwanLab**。GitHub 的 Camo 图片代理只等几秒，而 SwanLab 接口偶尔要 5–8 秒，会导致 README 上出现破图；所以由 `scripts/refresh-swanloss.js` 预渲染三份 SVG（auto/light/dark）写进 `data/swanloss.js`，接口只是 `require` 后直接返回，毫秒级。
  - 刷新：`.github/workflows/refresh-swanloss.yml` 每 30 分钟跑一次脚本，和线上现有 SVG 不同才重新部署（`service/scripts/deploy.js`）；`deploy-service.yml` 在部署前也会顺手刷新一次。
  - 数据来自 SwanLab 公共接口（`/api/views/.../experiments` + `/api/house/metrics/scalar`），不需要 token。`swanlab.cn` 有两个 A 记录且偶尔 522/很慢，`lib/swanlab.js` 做了多 IP 轮换、gzip 和 9 秒总预算；项目 view 索引为 `1zoc72`、cuid `54swgnjyyppr1gyo8zmlz`（`HINTS` 里硬编码，失效时自动回查 `/api/project`）。

## 部署

```bash
VERCEL_TOKEN=xxx VERCEL_PROJECT=profile-cards node scripts/deploy.js
```

走 Vercel 的 Deployments API，不依赖 Vercel CLI：每次是一个新的不可变部署，项目生产域名自动指过去。
`.github/workflows/deploy-service.yml` 在 `service/**` 有推送时自动跑同一条命令，并在部署后 curl 三个接口校验内容。

## 本地预览

```bash
node scripts/refresh-swanloss.js   # 刷新 loss 曲线快照 data/swanloss.js
GH_TOKEN=xxx node dev/render.js    # 把几种组合落到 dev/out/*.svg
```

然后把 `dev/out/*.svg` 拖进浏览器，或 `python3 -m http.server` 起一个静态服务看。
