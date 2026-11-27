# C-NCAP 2024 / 2027 灯光计算器前端

React 18 + JSX 实现。用户在浏览器中导入 IES、切换评价版本、核对分数，并导出 Excel 或 JSON。配光文件和项目数据在用户本机处理，服务器只需提供静态文件。

## 2024 版眩光计算

在“基础近光”分配左右灯 Type A IES，按实车填写两灯安装坐标和照准角，保留眩光审核项的自动选项，点击“计算评分”。配置 ADB 的车辆还可导入“对向 50 m”工况的左右灯 IES，单独计算该工况的眩光扣分。

程序按 2024 管理规则 3.2.2.2.4.4 图 3-68，在车前 50 m 垂直面上积分。分项明细保留加权通量、权重为 1 的各格通量及合计、粗细积分差值。系统按未舍入值判断。基础近光总通量恰好为 0.260 lm、不同分格口径会改变结论、数值误差范围横跨扣分界限或配光覆盖不足时，显示待复核。ADB 对向 50 m 通量超过 0.30 lm 扣 0.4 分。

审核栏可指定分数（包括 0 分）或“待评定”，优先于自动计算。没有分配对应工况的 IES 且没有审核输入时，2024 版沿用模板默认 0 分，结果会标明来源。IES 自动计算是工程估算，正式测评的采集条件见 2024 附录 M.1.9.3.8。

## 部署现成的发布包

把部署 ZIP 解压到站点目录，使 `index.html` 与 `assets/` 位于同一层。Nginx、Apache、IIS 和其他静态托管服务都可以直接提供这些文件。服务器运行时无需安装 Node.js 或 Python。

例如，已有站点的根目录是 `/var/www/html`，要通过 `/cncap/` 访问，就将文件放成 `/var/www/html/cncap/index.html` 和 `/var/www/html/cncap/assets/`。部署在域名根路径时，将同样的文件直接放到站点根目录。页面会从所在目录加载脚本、样式和计算用的 Web Worker。

更新时先上传新包中的 `assets/`，再替换 `index.html`。资源文件名包含内容哈希；暂时保留上一个版本的资源，已打开的页面仍可启动对应的计算任务。IES 文件的 SHA-256 溯源使用浏览器 Web Crypto，线上需要保留这一字段时请使用 HTTPS。

## 从源码构建

在本目录执行以下命令。本次验证使用 Node.js 24 和 npm 11，依赖版本记录在 `package-lock.json`。

```sh
npm ci
npm test
npm run build
```

上传 **`dist/` 里面的全部内容**。本地预览服务器版，可在本目录运行 `python -m http.server 8080 --bind 127.0.0.1 --directory dist`，访问 `http://127.0.0.1:8080/`。

如果需要发给同事双击使用的离线单文件，运行 `npm run build -- ../CNCAP-2024-2027.html`。本目录的 `index.html` 也可在构建后直接打开。

## 源码位置

| 内容 | 位置 |
| --- | --- |
| React 工作台、样式 | [src/App.jsx](src/App.jsx)、[src/style.css](src/style.css) |
| 灯具录入、灯位编辑、结果表和文件操作 | [src/ui/](src/ui/) |
| IES 解析、光学测量和评分规则 | [src/engine/](src/engine/) |
| 车辆项目与计算调度 | [src/project.js](src/project.js)、[src/calculation-session.js](src/calculation-session.js) |
| 两版对照和报表导出 | [src/reports/](src/reports/) |
| 回归测试 | [tests/](tests/) |
