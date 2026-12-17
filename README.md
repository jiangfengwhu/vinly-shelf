# Vinyl Shelf · 小苍的黑胶书房

书籍解说模板：左侧 3D 黑胶书架 + 唱机，右侧轨道字幕。当前默认书目为 ep04《被讨厌的勇气》（开篇 v2：欢迎句 + 正文，总时长 195.15 秒）。

## 本地录制步骤

```bash
git pull
npm install
npm run dev        # http://localhost:3000
```

1. 打开页面后默认就是《被讨厌的勇气》（`src/data/books.ts` 中 `BOOK_RECORDS[0]`，无需改索引；切其他书在界面书架上点选，或把目标书移到 `BOOK_RECORDS` 第一位）。
2. 导出设置：1080p / 30fps，编码优先 H.264（MP4）；浏览器不支持 MediaRecorder 直出 MP4 时会回退 VP9，优先用最新版 Chrome。
3. 导出是实时录制：片长 195 秒，录制期间不要切后台标签页（rAF 会被节流导致掉帧）。
4. 离线逐帧模式（可选）：URL 加 `?offline=1` 绕过软件渲染 75ms 节流，宿主逐帧调用 `window.__tickOnce()` 推进画面，配合根目录 `render-seg.mjs` / `render-pipe.mjs` / `render-all.sh` 使用（需本机有 Chromium 与 ffmpeg，脚本内路径按需改）。

## ep04 数据在哪

- 书目记录与 cues 入口：`src/data/books.ts`（`courage-to-be-disliked`，audioUrl 指向 v2 音频）
- 字幕时间轴：`src/data/courageCues-v2.json`（32 条：2 条开篇欢迎句 + 原 30 条顺延 11.83s，总时长 195.15s）
- 配音：`public/audio/courage-to-be-disliked-v2.mp3`（开篇 + 正文全长）
- 封面：`public/covers/courage-to-be-disliked.jpg`（正方形裁切）
- 原始材料：`materials/ep04/`（分章稿件 `script/`、分章与欢迎句音频 `audio/`、`script.json`、`publish-pack.md` 发布包）

## 书架书目

已发期数：《人性的弱点》（ep01）、《明朝那些事儿》（ep02）、《纳瓦尔宝典》（ep03）、《被讨厌的勇气》（ep04）。
Demo 陪衬书均为真实畅销书（真实书名/作者/封面，见 `src/data/books.ts` 的 `COMPANION_BOOK_COVERS`）：原子习惯、金钱心理学、从0到1、人类简史、深度工作、设计心理学、鞋狗、沉思录、创造力、乔布斯传、作为艺术的设计、牧羊少年奇幻之旅，以及穷爸爸与富爸爸、原则、思考快与慢。
封面统一在 `public/covers/`，正方形 600×600 裁切保留主体。

## 快速导出 1080p 30fps（推荐 · 低配电脑友好）

```bash
npm run export:1080p
```

- 一条命令自动完成构建、渲染、混音（旁白 + BGM），输出到 `exports/courage-to-be-disliked-1080p-30fps.mp4`
- **为什么极快**：开场推镜（前 8.2 秒）完整渲染 3D 画面，随后只渲染 1 圈（72 帧）无缝循环的 3D 旋转黑胶，后续 5000+ 帧直接以 2D Canvas 实时叠加卡拉 OK 字幕并流式喂给 `ffmpeg`（自动启用 macOS VideoToolbox / NVENC / QSV 硬件编码），低配电脑也能提速 10–20 倍且锁定 1080p 30fps 不掉帧
- 常用参数：
  - 切书目：`npm run export:1080p -- --book=rich-dad-poor-dad`
  - 调 BGM 音量（默认 `0.38`）：`npm run export:1080p -- --bgm=0.45`
  - 自定义输出路径：`npm run export:1080p -- --out=exports/ep04.mp4`
  - 快速预览前 12 秒：`npm run export:1080p -- --duration=12`

## 其他渲染脚本

- `scripts/export-fast-1080p.mjs`：上述一键极速 1080p 30fps 导出脚本（带完整 BGM + 旁白混音）
- `render-seg.mjs` / `render-pipe.mjs` / `render-all.sh`：旧版逐帧脚本（`render-pipe.mjs` 已补齐 BGM 混音）

## BGM（导出混音）

页面预览的 BGM 是 YouTube iframe（跨域，录不进导出），导出视频混入的是仓库内真实曲目（循环播放、压在旁白下约 12dB、2 秒淡入、结尾淡出）。曲目以 base64 分片存放在 `src/assets/bgm/`（推送工具只支持 UTF-8 文本、会损坏二进制），vite 插件在内存解码并以 `/audio/bgm-backed-vibes-clean.mp3` 提供，构建时写入 `dist/audio/`。**pull 后直接 `npm run dev` 即可，零下载、零额外步骤。**BGM 加载失败时导出会弹窗报错，不再静默回退。字幕带卡拉OK变色进度（已念部分变强调色），预览与导出一致。

- 曲目：「Backed Vibes (clean)」— Kevin MacLeod (incompetech.com)
- 授权：Creative Commons Attribution 4.0（CC BY 4.0），可商用，**发布时必须署名**
- 发布简介署名文案（直接粘贴）：

  ```
  BGM: "Backed Vibes (clean)" Kevin MacLeod (incompetech.com)
  Licensed under Creative Commons: By Attribution 4.0 License
  http://creativecommons.org/licenses/by/4.0/
  ```
