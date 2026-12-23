# 🎨 画界重构 AI (Photoshop AI 局部重构插件)

![Version](https://img.shields.io/badge/Version-v2.1.1-1473e6?style=flat-square)
![Photoshop](https://img.shields.io/badge/Photoshop-CC%202015%20~%202025%2B-31A8FF?style=flat-square&logo=adobephotoshop&logoColor=white)
![Platform](https://img.shields.io/badge/Platform-Windows-0078D6?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)

一款专为 **Adobe Photoshop** 打造的轻量级 CEP 扩展插件：**圈选任意区域 → 输入中文指令 → 调用前沿生图大模型 → 无损新建图层并带羽化蒙版精准贴回原选区**。

无需切出 PS、无需手动导出裁切、不破坏原图层，专为游戏美术、原画修图、UI/平面设计师的**局部精修与二次创作**工作流打造。

---

## ✨ 核心亮点

- 🎯 **任意形状选区无损贴回**
  支持矩形、套索、魔棒、快速选择等任意形状选区；自动保存临时 Alpha 通道，生成结果自动新建图层 `画界重构_Result` 并附加可调羽化蒙版，原图零破坏。
- 🧠 **AI 语义选区 + 智能选主体 / 选背景**
  不想手动抠图？直接输入目标描述（如 `左边的神庙`、`穿红衣的女人`、`角色手里的武器`），由 AI 自动定位并在 PS 画布中框出选区。
- 🖼️ **参考图驱动（1~2 张）**
  支持点击上传、拖入图片、**全局 `Ctrl+V` 剪贴板粘贴**以及**直接从当前 PS 画布抓取**；内置 4 种参考模式（造型/物体参考、画风/材质参考、配色/光影参考、自由参考）。
- 🌐 **全图背景感知 & 一键画风识别**
  自动附带红框标注的全图缩略图，让 AI 在修改局部时精准对齐整张画的光影、透视与画风；支持一键反推整图画风与光影描述填入指令栏。
- 🧭 **内置智能引导条 + 报错一键排错**
  没填 Key、没框选区、余额不足或模型拦截时，顶部引导条自动用大白话给出原因和一键解决按钮（如一键切换模型、一键查余额）。
- 🚀 **云端自动检测 & 一键在线升级**
  打开插件自动检测新版本，点击 **`一键升级`** 1 秒热更新，升级完成后自动弹出版本更新公告弹窗，重启 PS 即生效，已保存的 Key 与设置 100% 保留。
- 🛡️ **老版本 PS 深度兼容（CC 2015 ~ 2025+）**
  内置旧版 PS 过期根证书自动兼容机制，并提供 **「弹窗输中文」** 原生输入框，彻底解决 PS CC 2018 等老版本 CEP 面板中文输入法异常问题。

---

## 🚀 快速安装（Windows）

### 方式一：手动安装（5 秒搞定）

1. 点击本仓库右上角 **`Code` → `Download ZIP`** 下载源码并解压。
2. 将解压后的文件复制到 Photoshop 扩展目录（任选其一，推荐用户目录，无需管理员权限）：
   ```text
   %APPDATA%\Adobe\CEP\extensions\apiyi-ps-inpaint\
   ```
   > 确保目录内直接包含 `CSXS\manifest.xml`、`index.html`、`main.js`、`host.jsx`、`version.json`。
3. 开启 Photoshop 加载未签名 CEP 扩展权限：按 `Win + R` 输入 `powershell` 回车，粘贴运行以下命令开启 `PlayerDebugMode`：
   ```powershell
   5..14 | ForEach-Object {
     $p = "HKCU:\Software\Adobe\CSXS.$_"
     if (-not (Test-Path $p)) { New-Item -Path $p -Force | Out-Null }
     Set-ItemProperty -Path $p -Name "PlayerDebugMode" -Value "1" -Type String
   }
   ```
4. **完全关闭并重启 Photoshop**。

### 打开插件路径

| Photoshop 版本 | 菜单路径 |
| :--- | :--- |
| **PS CC 2015 ~ PS 2021** | `窗口` → `扩展功能` → **`画界重构 AI`** |
| **PS 2022 ~ PS 2025+** | `窗口` → `扩展（旧版）` → **`画界重构 AI`** |

---

## 🔑 获取 API Key 与模型说明

本插件通过 **APIYI 中转接口**直连前沿图像编辑模型，国内网络可直接访问，按次计费，且支持在面板内实时查询余额。

1. 前往注册获取密钥：**[点击注册 APIYI 并获取 sk- 密钥 ↗](https://api.apiyi.com/register/?aff_code=Uuipn8V9oVvt)**
2. 登录后在后台 **「令牌管理」** 中新建一个 `sk-` 开头的 API Key。
3. 粘贴到插件面板的 **APIYI Key** 输入框中（自动加密保存于本地 `localStorage`，不会上传至任何第三方）。

### 预置模型

| 模型名称 | 适用场景 | 参考特点 |
| :--- | :--- | :--- |
| `gemini-3.1-flash-image-preview` | 日常局部修改、多图参考、快速出图 | 速度快、语义理解强、性价比高 |
| `gpt-image-2.6-all` | 复杂材质替换、高精度重绘、光影融合 | 细节质感优秀，自动适配 Edits / Chat 接口 |

---

## 📖 基础使用流程

1. 在 Photoshop 中打开图片，用选框/套索工具圈出要修改的区域（或使用面板内置的 **AI 语义选区**）。
2. （可选）按 `Ctrl+V` 直接粘贴 1~2 张参考图，并选择参考方式。
3. 在 **修改指令（Prompt）** 中输入想改的内容（例如：`重新设计一下神庙的造型，保持原有水下光影与画风`）。
4. 点击 **「生成并贴回选区」**，等待约 15~30 秒，即可在图层面板获得无损新图层 `画界重构_Result`（自带羽化蒙版）。

---

## ❓ 常见问题 (FAQ)

- **Q：安装完重启 PS，在扩展菜单里找不到「画界重构 AI」？**
  - 部分绿色版/精简版 PS（尤其是 PS CC 2018）不会读取 `%APPDATA%`，请把 `apiyi-ps-inpaint` 文件夹同时复制到你的 PS 安装目录下的 `Required\CEP\extensions\`，然后重启 PS。
- **Q：PS CC 2018 在输入框里打不出中文，只能粘贴？**
  - 这是 PS 2018 旧版内置浏览器与新版 Win10/11 微软拼音的底层兼容问题。直接点击指令栏右上角的 **「弹窗输中文」** 按钮，即可使用 PS 原生弹窗流畅输入中文。
- **Q：生成边缘有接缝怎么办？**
  - 适当调大 **外扩像素 (Padding)**（如 `96`~`128`）让 AI 看到更多周围画风，同时调大 **羽化像素 (Feather)**（如 `8`~`16`），或者直接用柔边画笔在新图层的蒙版上轻擦边缘。

---

## 📁 项目结构

```text
huajie-chonggou-ps/
├── CSXS/
│   └── manifest.xml    # CEP 扩展清单（兼容 PS CC 2015 ~ 2025+）
├── index.html          # 插件面板深色 UI 与更新公告弹窗
├── main.js             # 网络请求、参考图处理、AI 语义选区、云端热更新逻辑
├── host.jsx            # Photoshop ExtendScript (ES3) 选区导出与无损贴回脚本
└── version.json        # 云端版本检测与更新公告清单
```

---

## 📄 开源协议

本项目基于 [MIT License](https://opensource.org/licenses/MIT) 开源，欢迎 Star、Fork 与二次开发！
