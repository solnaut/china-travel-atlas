# 山河寻味

基于 Vite、React、TypeScript 与 Tailwind CSS 的离线中国旅行与美食图鉴。可在全国地图上探索各省景点和美食，按天编辑逛吃行程，记录去过的地方，并通过 JSON 备份照片、笔记、足迹和行程。

## 一键双击启动与打包分享（npm run package）

在 Windows 上执行 `npm run package`，然后将 `release/山河寻味/` 整个文件夹压缩分享。收到后先解压，再双击 `山河寻味.exe`，默认浏览器会打开离线地图。接收方无需安装 Node.js、Python 或第三方运行库，也无需管理员权限。如主入口被系统拦截，可双击同目录的 `一键启动-山河寻味.bat`，关闭它的窗口即可停止服务。项目根目录也有同名快捷启动批处理，优先打开已打包的程序，然后尝试从 `dist/` 启动备用服务。

主程序可通过右下角托盘打开、复制地址或退出。首次默认使用 `http://127.0.0.1:18620/`，端口占用时会在 18621–18635 中选择一个可用端口。首次选中的端口会随 Windows 用户保留，两个入口和随后的分发版本共用这个地址。以后端口被占用时，关闭占用程序后再打开即可继续使用原地址。

足迹、笔记、个人照片、行程和自定义宝藏保存在当前浏览器个人资料中。请使用原浏览器和原地址。迁移开发预览的数据，或在更换设备、浏览器、个人资料及清理浏览器数据前，打开「我的足迹与备份」并点「导出个人数据 JSON」，然后在新环境点「从 JSON 恢复数据」。打包文件夹分享的是图鉴，个人数据通过 JSON 文件单独迁移。

已有最新构建时可执行 `npm run package -- --skip-build`。打包后执行 `npm run test:portable` 可用本机 Chrome 或 Edge 实测两个启动入口和离线页面。

## 本地运行

使用 Node.js 22.15 或更高版本。首次准备依赖时执行 `npm ci`，随后开发预览、测试和构建可在离线环境中运行。

```sh
npm run dev
npm run typecheck
npm test
npm run build
npm run preview
```

构建后可执行 `npm run test:browser`，脚本会启动生产预览并以无头 Chromium 验证主要流程。Windows 默认使用本机 Chrome 或 Edge，也可用 `ATLAS_CHROMIUM_PATH` 指定 Chromium 可执行文件。

开发预览与构建产物均通过本机 HTTP 服务访问，所有页面、样式、脚本和图片文件同源加载。位于 `public/media/` 的照片随构建复制。用户上传的照片由浏览器压缩至长边最多 720 像素，并随个人数据保存在本机浏览器。预算按旺季大门票、必花附加费及人均餐饮估算。顺路排序按站点直线距离计算。

## 地图与图鉴

- `src/data/provinces.ts` 提供 34 个省级行政区，与 [阿里云 DataV 省级 GeoJSON](https://geo.datav.aliyun.com/areas_v3/bound/100000_full.json) 的行政区代码及名称匹配。地图另含原始数据附带的 `100000_JD` 南海要素。处理过程保留三位小数，并修复相交的多边形环。此图用于旅行地图概览。
- `src/data/regions/` 按八个大区组织景点和美食。坐标表示景区地点或菜品代表商圈。价格是人民币参考；港澳台采用折算值。票价、加购项目、演出和开放区域按实际公告执行。评分与热度是供本地图鉴使用的编辑值。
- `src/data/routes.ts` 提供分天停靠点和人均当地开销区间。地图、图鉴关联和本地图片由 `src/data/index.ts` 统一导出。
- 票务参考可查 [故宫博物院](https://www.dpm.org.cn/subject_booking/)、[九寨沟景区](https://www.jiuzhai.com/intelligent-service/tickets) 和 [杭州灵隐飞来峰免票通告](https://www.hzzx.gov.cn/cshz/content/2025-11/19/content_9126907.htm)。

## 开发期刷新

```sh
npm run prepare:geo
npm run fetch:media
npm run fetch:media -- southwest hmt
```

刷新脚本需要联网。地图脚本也接受本地原始文件路径，如 `npm run prepare:geo -- path/to/100000_full.json`。图片脚本复用已缓存文件，优先尝试 Wikipedia 条目上 640 像素的自由许可缩略图。候选图经过文件签名校验和离线缓存，缺图时组件使用同主题的 SVG 插画。已登记图片的文件页、来源条目、可获取的作者与许可信息见 [图片来源](public/media/credits.json)。文件页保留完整的署名和许可证条款。
