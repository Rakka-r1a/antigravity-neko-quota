# Antigravity Neko Quota · 猫娘额度

[English](README.en.md) | 中文

**作者：Rakka-r1a · 源码公开，仅限非商业用途 · 二次开发和再发布保留署名与来源**

Antigravity 的 Gemini 猫娘额度挂件。启动宿主后出现在左下角，后台读取当前账号的模型剩余额度；点一下猫娘，松开才展开思考气泡。

![猫娘额度挂件，演示数据](docs/quota-demo.png)

> 截图使用明确标注的演示数据，不代表任何真实账号的额度。立绘、截图的授权与代码不同，见下方许可。

## 功能

- 无嘴巴、半闭眼的透明 Q 版半身；新版提亮发色与肤色，增加丝光发束和晶亮饰品。
- 随 Antigravity 主窗口出现、移动和隐藏；可拖动、贴左右下角，位置与朝向自动保存。
- 按下压扁并播放第一声，松手回弹并播放第二声。拖动时保持按压形态，单击松手后显示额度。音效可静音和调音量。
- 人物和气泡分别缩放至 60%–250%，保留上游横向气泡比例；宿主窗口较小时整体等比缩小。
- 点击角色显示额度，再点角色或气泡正文即可收起；台词从设置单独打开。停留约 3 秒后自动收起，设置或按压状态不会无限延长显示。
- 优先读取 Antigravity 的分组限额，翻页查看 Gemini 和 Claude / GPT 各自的五小时、每周限额。旧版宿主只返回单模型额度时会标注来源。
- 默认每 60 秒刷新；连接失败每 5 秒重试。读取失败显示连接状态或明确标注的上次数据，不生成虚构额度。
- 右键角色或点击设置按钮打开分组设置。鼠标离开面板和设置按钮约 450 毫秒后收起，返回会取消；拖动滑块时保持打开，松开后继续判断。键盘操作不会被鼠标位置打断。
- 也可在支持 MCP Apps 的 Antigravity 对话 / 侧栏中打开。

## 安装（Windows）

需要已安装并登录的 Antigravity、Python 3.10+、Node.js 22.12+ 和 Git。`python`、`npm`、`git` 应可在终端运行。

在 PowerShell 执行；目标目录必须尚不存在：

```powershell
git clone https://github.com/Rakka-r1a/antigravity-neko-quota.git "$env:USERPROFILE\.gemini\config\plugins\neko-quota"
Set-Location "$env:USERPROFILE\.gemini\config\plugins\neko-quota"
npm ci --omit=dev
npx install-electron --no
```

随后重新打开 Antigravity，确认本地插件 `neko-quota` 已启用。插件 MCP 服务启动后，挂件会跟随主窗口出现。对话中也可要求“打开猫娘额度挂件”。

仓库已包含预构建页面，普通安装不需要构建。`npx install-electron --no` 会下载 Electron 运行时。挂件可直接启动。

若只使用 MCP 页面，可以跳过 Electron 安装，并在 MCP 服务环境设置 `NEKO_DISABLE_DESKTOP=1`。可通过 `NEKO_PYTHON` 指定 Python 完整路径。

## 安装（macOS）

需要已登录的 Antigravity 2.0、Python 3.10+、Node.js 22.12+ 和 Git。Apple Silicon 和 Intel 请安装与机器架构匹配的 Node.js 和 Python。

```sh
plugin_dir="$HOME/.gemini/config/plugins/neko-quota"
mkdir -p "$(dirname "$plugin_dir")"
git clone https://github.com/Rakka-r1a/antigravity-neko-quota.git "$plugin_dir"
cd "$plugin_dir"
python3 -m venv .venv
.venv/bin/python3 -m pip install pyobjc-framework-Quartz pyobjc-framework-Cocoa
npm ci --omit=dev
npx install-electron --no
```

如果目录已存在且通过 Git 安装，先进入该目录执行 `git pull --ff-only`，再从 `python3 -m venv .venv` 开始执行剩余命令。重新打开 Antigravity 并确认插件已启用。插件加载后会优先使用目录内的 `.venv`，额度来自 Antigravity 自带的本机服务。

如果 Antigravity 从 Finder 启动后提示找不到 Node，在终端运行 `command -v node`，把 `mcp_config.json` 的 `command` 改为所得的绝对路径，保留原来的 `args`，随后重开 Antigravity。

Mac 版通过 AppKit 和 Core Graphics 读取前台应用、窗口所属进程和位置，不抓取画面或窗口标题。若只使用 MCP 页面，可跳过虚拟环境、PyObjC、Electron 安装，仅保留 Node.js 和 Python，并禁用桌面挂件。

### 更新

设置中的“更新”可查看当前版本、检查新版和开关自动更新（默认关闭）。普通安装版先用固定公钥验证清单的独立 RSA-3072 / SHA-256 签名，再从固定提交逐文件下载、核对 SHA-256，全部通过后才写入插件；不下载 ZIP，不修改本机设置，旧文件备份保留在数据目录的 `updates`。安装后可点“重启挂件以加载新版”；宿主内 MCP 服务在重开 Antigravity 后刷新。更新检查或下载失败会提示重试。Git 源码目录只检查版本，避免覆盖开发改动。


已通过 Git 安装的用户在插件目录执行 `git pull --ff-only`，再按对应平台的步骤安装依赖并运行 `npx install-electron --no`，随后重新打开 Antigravity。设置保存在独立数据目录，更新代码不需要清除设置。已有非 Git 版本时不要直接覆盖本地改动，先在独立目录检查新版本。

## 预览与开发

```powershell
npm ci
npm run build
python preview.py
```

终端打印随机本机地址。浏览器打开该地址可读真实额度；地址后加 `?demo=1` 使用标注的演示数据。预览页默认收起气泡，点角色展开。普通浏览器预览不提供原生桌面拖动跟随。不要将源码 HTML 的双击打开当作完整插件预览。

```powershell
npm test
$env:CHROME_PATH = 'C:\path\to\chrome.exe'
npm run test:ui
```

`npm test` 验证额度解析、本机地址限制、设置白名单及真实 stdio MCP 协议；UI 检查用无界面 Chromium 验证按压、松开显示、自动收起、缩放、设置手势、分页和镜像。`CHROME_PATH` 也可指向 Edge。测试数据与状态均使用隔离临时目录，不写入当前用户设置。

### 结构

| 路径 | 用途 |
| --- | --- |
| `server.py` / `quota_backend.py` | stdio MCP 与本机额度读取 |
| `desktop/` / `desktop_start.py` | 透明窗口、宿主跟随、隔离桥接 |
| `src/` / `build.cjs` | 页面源码与可重复构建 |
| `ui/app-v3.html` | 内嵌立绘、音效及脚本的预构建页面 |
| `assets/` | 立绘、原创音效与署名 |

## 本机数据与隐私

- 插件仅向本机 Antigravity 的 `RetrieveUserQuotaSummary` 和 `GetUserStatus` 查询额度，不调用生成模型。
- 服务端通过宿主环境或当前语言服务的发现文件取得本机端口和 CSRF 令牌；令牌不会发给挂件页面或写进仓库。返回中仅保留模型额度、重置时间和 Credits，不包含账号名称、邮箱、订阅名称或订阅层级；带 CSRF 的本机请求完全拒绝 HTTP 重定向。
- 无遥测、账号上传或云端同步。页面资源全部内嵌。只有检查 / 安装更新时连接固定的公开 GitHub 仓库，不发送本机账号状态。
- 设置和原生窗口日志保存在 `PLUGIN_DATA`，未提供时使用 `%USERPROFILE%\.gemini\antigravity\plugin_data\neko-quota`；浏览器预览另使用自身 localStorage。
- 可用 `NEKO_ELECTRON` 指定已有 Electron，或在数据目录的 `runtime.json` 写入 `{"electron":"C:/path/to/electron.exe"}`。该私有配置不应提交到 Git。

## 兼容性与限制

原生跟随支持 Windows 和 macOS。macOS 的自动额度读取依赖 Antigravity 2.0 写入的本机服务发现文件。接口会随宿主版本变化，断开时会在页面说明。网页本身可运行在现代 Chromium。

默认贴左下角指的是 **Antigravity 主窗口的客户区**，不是全桌面永久置顶。多实例宿主目前优先当前可见 / 活动主窗口，不提供账号或窗口选择器。修改运行中的原生代码后需要重新打开插件 / 宿主才生效。

## 来源与许可

- **1.4.2 起，作者拥有权利的原创代码、文档、标志和合成音效：PolyForm Noncommercial 1.0.0**，仅授予非商业用途权利，见 [LICENSE](LICENSE) 和 [官方原文](licenses/PolyForm-Noncommercial-1.0.0.txt)。二次开发和再发布必须保留 Required Notice 中的作者 **Rakka-r1a**、仓库来源及上游署名。
- 这是非商业用途的**源码公开项目**，不宣称符合 OSI 的开放源代码定义。1.4.1 及以前的 MIT 授权不追溯撤销，见 [历史 MIT 许可](LICENSE-MIT-legacy.txt)。第三方已有许可保持不变。
- 固定画布、气泡路径、独立缩放和交互参考并移植自 [T7moris/GPT-Niang](https://github.com/T7moris/GPT-Niang)，参考提交 `6d7dd765ba4703ad5332e252f6420bdf1e88b3be`。保留其 MIT 声明，未复制龙娘立绘或音频。见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- **猫娘立绘及含立绘截图：CC BY-NC-SA 4.0**。角色设计参考 ZipZipPipe，Q 版来源 ApprenTice；本图为 AI 辅助派生版本，并非 Google 官方形象。请保留署名、非商业使用、二创同协议；见 [assets/ATTRIBUTION.md](assets/ATTRIBUTION.md)。
- 预构建页面所包含依赖的完整许可见 [docs/BUNDLED_LICENSES.txt](docs/BUNDLED_LICENSES.txt)。

### 二次开发署名格式

再发布须保留 [NOTICE](NOTICE)、适用许可及上游版权声明。可在衍生仓库 README / 软件说明中使用：

```text
本项目基于 Rakka-r1a 的 Antigravity Neko Quota 二次开发。
原仓库：https://github.com/Rakka-r1a/antigravity-neko-quota
二次开发作者：<你的名称>
主要修改：<修改内容>
本版本原创部分遵循 PolyForm Noncommercial 1.0.0，立绘遵循 CC BY-NC-SA 4.0。
上游布局与交互：T7moris/GPT-Niang；角色设计参考：ZipZipPipe；Q版参考：ApprenTice。
```

## 1.4.3 安全修正

- 移除页面及 MCP 文本/结构化结果中的账号身份与订阅名称；MCP 边界再次筛选。
- 本机额度请求拒绝 301、302、303、307、308 重定向，避免 CSRF 头跨来源转发。
- 更新清单增加独立 RSA-3072 / SHA-256 签名，已安装程序固定公钥，缺签或篡改时拒绝更新。公钥见 [docs/update-signing-public.json](docs/update-signing-public.json)。私钥只保存在维护者本机，不在仓库或 GitHub 中。
- 更新中途失败时恢复旧文件，把本次新增文件与残留临时文件移出安装目录，保留在数据目录的 `updates/<commit>/failed-*`；不删除用户原文件。更新回执写入失败也回滚。
- 版本号统一由 `package.json` 提供，前端和 MCP 不再分别维护当前版本。

**信任边界：**1.4.2 及以前的客户端不验证签名。首次升级到 1.4.3 仍需确认来源可信；安装并重启后，后续更新才受固定公钥保护。私钥泄露、首次下载源被替换或本机程序被篡改不在此签名机制能独立解决的范围内。本次回归不等于完整第三方安全审计。

### 维护者签名发布

维护者将 `NEKO_SIGNING_KEY` 指向仓库外的私钥 PEM，再运行 `npm run build`，提交一起生成的 `update-manifest.json` 与 `update-manifest.sig`。没有私钥时仍可做本地开发构建，但不得将未签名清单当作自动更新发布。Fork 维护者需自行管理签名密钥与信任公钥，不能冒用上游签名身份。
