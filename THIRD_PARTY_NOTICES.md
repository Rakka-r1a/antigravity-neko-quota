# 上游代码与音效许可

本插件 V1.3 的固定画布坐标、思考气泡路径、独立缩放公式、按压与松开状态机、分段显隐和 5 秒展示计时，移植自 T7moris/GPT-Niang 的 widget.xaml、widget.ps1 与 runtime/ui-settings.ps1。

参考提交：6d7dd765ba4703ad5332e252f6420bdf1e88b3be

源仓库：https://github.com/T7moris/GPT-Niang

本发布版本使用原创合成音效 assets/press-pop.wav 和 assets/release-pop.wav，1.4.2 起按本仓库 PolyForm Noncommercial 1.0.0 许可提供，历史 MIT 授权保留；不包含上游音频。按下和松开分开播放，短按时松开音等待按压音结束后 60ms。

没有复制龙娘角色或图片；Gemini 派生立绘按 assets/ATTRIBUTION.md 的独立署名和许可处理。以下 MIT 许可适用于所使用的上游代码与配套非图像素材，图像不在其范围内。

MIT License

Copyright (c) 2026 T7moris
Copyright (c) 2026 GPT-Niang contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

Scope: this MIT license applies to source code and documentation. Character
and image assets are excluded; see CHARACTER-NOTICE.txt (under
gpt-niang-usage/assets in the repository).

## Bundled JavaScript dependencies

The prebuilt HTML embeds the MCP Apps SDK and its transitive modules. Their full license and notice texts are in [docs/BUNDLED_LICENSES.txt](docs/BUNDLED_LICENSES.txt), generated from the exact bundled packages. Electron is installed separately by npm and retains its own licenses.
