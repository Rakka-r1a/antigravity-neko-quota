#!/usr/bin/env python3
"""Antigravity Neko Quota MCP Server (zero external dependencies)."""

from __future__ import annotations

import datetime as dt
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

# [FIX 2026.11.28] 保留旧实现，启用自动发现端口和零额度修正后的读取模块。
from quota_backend import fetch_quota_snapshot_v2

APP_URI = "ui://neko-quota/app.html"
PLUGIN_ROOT = Path(__file__).resolve().parent
APP_VERSION = json.loads((PLUGIN_ROOT / "package.json").read_text(encoding="utf-8"))["version"]  # [FIX 2026.11.29] 启动时固定本次实际加载的版本。


def _discover_ls_fallback() -> tuple[str | None, str | None]:
    """Best-effort discovery of local Antigravity language_server address and CSRF token on Windows."""
    if os.name != "nt":
        return None, None
    try:
        ps = (
            "Get-CimInstance Win32_Process -Filter \"Name like 'language_server%'\" "
            "| Select-Object ProcessId, CommandLine | ConvertTo-Json -Compress"
        )
        out = subprocess.check_output(
            ["powershell", "-NoProfile", "-Command", ps],
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=3,
        ).strip()
        if not out:
            return None, None
        procs = json.loads(out)
        if isinstance(procs, dict):
            procs = [procs]
        for proc in procs:
            cmd = proc.get("CommandLine") or ""
            csrf_m = re.search(r"--csrf_token[=\s]+([^\s\"]+)", cmd)
            port_m = re.search(r"--(?:server_port|extension_server_port|port)[=\s]+(\d+)", cmd)
            if csrf_m and port_m:
                return f"localhost:{port_m.group(1)}", csrf_m.group(1)
    except Exception:
        pass
    return None, None


def _get_ls_credentials() -> tuple[str, str]:
    addr = os.environ.get("ANTIGRAVITY_LS_ADDRESS", "").strip()
    csrf = os.environ.get("ANTIGRAVITY_CSRF_TOKEN", "").strip()
    if not addr or not csrf:
        f_addr, f_csrf = _discover_ls_fallback()
        addr = addr or f_addr or "localhost:5387"
        csrf = csrf or f_csrf or ""
    return addr, csrf


def _format_countdown(reset_iso: str | None, now: dt.datetime) -> str:
    if not reset_iso:
        return "未知重置时间"
    try:
        target = dt.datetime.fromisoformat(reset_iso.replace("Z", "+00:00"))
        delta = target - now
        total_sec = int(delta.total_seconds())
        if total_sec <= 0:
            return "即将重置"
        days, rem = divmod(total_sec, 86400)
        hours, rem = divmod(rem, 3600)
        minutes, _ = divmod(rem, 60)
        parts: list[str] = []
        if days > 0:
            parts.append(f"{days} 天")
        if hours > 0 or days > 0:
            parts.append(f"{hours} 小时")
        if days == 0:
            parts.append(f"{minutes} 分")
        return " ".join(parts) + "后重置"
    except Exception:
        return "未知重置时间"


def _group_label(labels: list[str]) -> str:
    has_gemini = any("gemini" in x.lower() for x in labels)
    has_claude = any("claude" in x.lower() for x in labels)
    has_gpt = any("gpt" in x.lower() for x in labels)
    parts: list[str] = []
    if has_gemini:
        parts.append("Gemini")
    if has_claude:
        parts.append("Claude")
    if has_gpt:
        parts.append("GPT")
    if parts:
        return " / ".join(parts)
    return labels[0] if labels else "模型配额"


def fetch_quota_snapshot() -> dict[str, Any]:
    addr, csrf = _get_ls_credentials()
    now = dt.datetime.now(dt.timezone.utc)
    url = f"http://{addr}/exa.language_server_pb.LanguageServerService/GetUserStatus"
    req = urllib.request.Request(
        url,
        data=b"{}",
        headers={
            "Content-Type": "application/json",
            "x-codeium-csrf-token": csrf,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
    except urllib.error.URLError as exc:
        return {
            "ok": False,
            "error": f"无法连接本地 Antigravity 服务 ({addr}): {exc.reason}",
            "fetchedAt": now.isoformat(),
            "groups": [],
            "models": [],
        }
    except Exception as exc:
        return {
            "ok": False,
            "error": f"读取额度失败: {exc}",
            "fetchedAt": now.isoformat(),
            "groups": [],
            "models": [],
        }

    us = raw.get("userStatus") or {}
    plan_status = us.get("planStatus") or {}
    plan_info = plan_status.get("planInfo") or {}
    user_tier = us.get("userTier") or {}

    account = {
        "name": us.get("name") or "Antigravity 用户",
        "planName": plan_info.get("planName") or "Standard",
        "tierName": user_tier.get("name") or "",
        "promptCredits": plan_status.get("availablePromptCredits"),
        "flowCredits": plan_status.get("availableFlowCredits"),
    }

    configs = (us.get("cascadeModelConfigData") or {}).get("clientModelConfigs") or []
    models: list[dict[str, Any]] = []
    pools: dict[tuple[float, str], list[dict[str, Any]]] = {}

    for cfg in configs:
        label = cfg.get("label") or "Unknown"
        model_id = ((cfg.get("modelOrAlias") or {}).get("model")) or ""
        q = cfg.get("quotaInfo") or {}
        if "remainingFraction" not in q:
            continue
        frac = float(q["remainingFraction"])
        pct = round(frac * 100, 1)
        reset_time = q.get("resetTime") or ""
        item = {
            "label": label,
            "modelId": model_id,
            "remainingFraction": frac,
            "remainingPercent": pct,
            "resetTime": reset_time,
            "resetCountdown": _format_countdown(reset_time, now),
        }
        models.append(item)
        pool_key = (round(frac, 4), reset_time)
        pools.setdefault(pool_key, []).append(item)

    groups: list[dict[str, Any]] = []
    for (frac, reset_time), items in pools.items():
        labels = [x["label"] for x in items]
        groups.append(
            {
                "title": _group_label(labels),
                "modelCount": len(items),
                "modelsPreview": ", ".join(labels[:3]) + ("..." if len(labels) > 3 else ""),
                "remainingFraction": frac,
                "remainingPercent": round(frac * 100, 1),
                "resetTime": reset_time,
                "resetCountdown": _format_countdown(reset_time, now),
            }
        )

    # Sort groups so lowest remaining percentage appears first (most urgent at top)
    groups.sort(key=lambda g: (g["remainingFraction"], g["title"]))

    return {
        "ok": True,
        "fetchedAt": now.isoformat(),
        "account": account,
        "groups": groups,
        "models": models,
    }


def _read_app_html() -> str:
    override = os.environ.get("NEKO_QUOTA_APP_HTML", "").strip()
    # path = Path(override) if override else (PLUGIN_ROOT / "ui" / "app.html")  # old: V1.0
    # path = Path(override) if override else (PLUGIN_ROOT / "ui" / "app-v2.html")  # old: V1.2
    path = Path(override) if override else (PLUGIN_ROOT / "ui" / "app-v3.html")  # [FIX 2026.11.28] 对照源代码移植的固定画布与独立缩放。
    return path.read_text(encoding="utf-8")


def _build_summary_text(snapshot: dict[str, Any]) -> str:
    if not snapshot.get("ok"):
        return f"猫娘额度查询失败: {snapshot.get('error', '未知错误')}"
    acc = snapshot.get("account") or {}
    # lines = [f"当前账号: {acc.get('name')} ({acc.get('planName')})"]  # old: 身份进入 AI 上下文
    lines = ["Antigravity 剩余额度"]  # [FIX 2026.11.29] 文本结果不携带姓名或订阅名称。
    if acc.get("promptCredits") is not None:
        lines.append(
            f"Credits: Prompt {acc.get('promptCredits')} / Flow {acc.get('flowCredits')}"
        )
    for g in snapshot.get("groups") or []:
        # lines.append(f"- {g['title']} ({g['modelCount']}个模型): 剩余 {g['remainingPercent']}% ({g['resetCountdown']})")  # old: 所有行都来自单模型额度
        window = {"5h": "5 小时", "weekly": "每周"}.get(g.get("window"))
        label = f"{g['title']} · {window}" if window else f"{g['title']}（模型明细）"
        lines.append(f"- {label}: 剩余 {g['remainingPercent']}% ({g['resetCountdown']})")
    return "\n".join(lines)


def _handle_request(msg: dict[str, Any]) -> dict[str, Any] | None:
    method = msg.get("method")
    msg_id = msg.get("id")
    params = msg.get("params") or {}

    # Notifications have no id and expect no response
    if msg_id is None:
        return None

    if method == "initialize":
        proto = params.get("protocolVersion") or "2025-06-18"
        return {
            "jsonrpc": "2.0",
            "id": msg_id,
            "result": {
                "protocolVersion": proto,
                "capabilities": {
                    "tools": {},
                    "resources": {},
                },
                "serverInfo": {
                    "name": "neko-quota",
                    # "version": "1.0.0",  # old: V1.0
                    # "version": "1.1.0",  # old: V1.1
                    # "version": "1.2.0",  # old: V1.2
                    # "version": "1.3.0",  # old: 原版音效与设置定位
                    # "version": "1.3.1",  # old: 设置离开不关闭
                    # "version": "1.4.3",  # old: 分散维护版本号
                    "version": APP_VERSION,  # [FIX 2026.11.29] 统一读取包版本。
                },
            },
        }

    if method == "ping":
        return {"jsonrpc": "2.0", "id": msg_id, "result": {}}

    if method == "tools/list":
        tools = [
            {
                "name": "open_neko_quota",
                "title": "猫娘额度",
                "description": "打开猫娘剩余额度挂件，展示当前 Antigravity 各模型配额百分比、重置倒计时与 Credits。",
                "inputSchema": {
                    "type": "object",
                    "properties": {},
                    "additionalProperties": False,
                },
                "_meta": {
                    "ui": {"resourceUri": APP_URI},
                    "com.google.antigravity/ui": {
                        "entrypoints": [
                            {"type": "aux_pane", "title": "猫娘额度"},
                            {"type": "global", "title": "猫娘额度"},
                        ]
                    },
                },
            },
            {
                "name": "refresh_quota",
                "title": "刷新额度",
                "description": "获取并刷新当前 Antigravity 账号的模型剩余额度与重置时间。",
                "inputSchema": {
                    "type": "object",
                    "properties": {},
                    "additionalProperties": False,
                },
                "_meta": {
                    "ui": {"visibility": ["app", "model"]},
                },
            },
        ]
        # [FIX 2026.11.28] 隔离页面不能依赖 localStorage，设置随插件保存并跨重启恢复。
        for tool_name, title, properties in [
            ("check_widget_update", "检查挂件更新", {}),
            ("install_widget_update", "安装挂件更新", {}),
            ("get_widget_settings", "读取挂件设置", {}),
            ("save_widget_settings", "保存挂件设置", {"settings":{"type":"object"}}),
        ]:
            tools.append({"name":tool_name,"title":title,"inputSchema":{"type":"object","properties":properties,"additionalProperties":False},"_meta":{"ui":{"visibility":["app"]}}})
        return {"jsonrpc": "2.0", "id": msg_id, "result": {"tools": tools}}

    if method == "resources/list":
        return {
            "jsonrpc": "2.0",
            "id": msg_id,
            "result": {
                "resources": [
                    {
                        "uri": APP_URI,
                        "name": "Neko Quota Widget",
                        "mimeType": "text/html;profile=mcp-app",
                    }
                ]
            },
        }

    if method == "resources/read":
        uri = params.get("uri")
        if uri != APP_URI:
            return {
                "jsonrpc": "2.0",
                "id": msg_id,
                "error": {"code": -32602, "message": f"Unknown resource: {uri}"},
            }
        try:
            html = _read_app_html()
        except Exception as exc:
            return {
                "jsonrpc": "2.0",
                "id": msg_id,
                "error": {"code": -32603, "message": f"Failed to read UI HTML: {exc}"},
            }
        return {
            "jsonrpc": "2.0",
            "id": msg_id,
            "result": {
                "contents": [
                    {
                        "uri": APP_URI,
                        "mimeType": "text/html;profile=mcp-app",
                        "text": html,
                        "_meta": {"ui": {"prefersBorder": False}},
                    }
                ]
            },
        }

    if method == "tools/call":
        name = params.get("name")
        # [FIX 2026.11.29] 更新工具仅向应用开放，固定仓库来源。
        if name in ("check_widget_update", "install_widget_update"):
            from update_backend import check_update, install_update
            result=check_update() if name=="check_widget_update" else install_update()
            return {"jsonrpc":"2.0","id":msg_id,"result":{"content":[],"structuredContent":result}}
        if name in ("get_widget_settings", "save_widget_settings"):
            from desktop.worker import load_state, save_state
            try:
                state = load_state() if name == "get_widget_settings" else save_state((params.get("arguments") or {}).get("settings", {}))
                return {"jsonrpc":"2.0","id":msg_id,"result":{"content":[],"structuredContent":state}}
            except Exception:
                return {"jsonrpc":"2.0","id":msg_id,"result":{"content":[{"type":"text","text":"挂件设置暂时无法保存"}],"isError":True}}
        if name not in ("open_neko_quota", "refresh_quota"):
            return {
                "jsonrpc": "2.0",
                "id": msg_id,
                "error": {"code": -32602, "message": f"Unknown tool: {name}"},
            }
        # snapshot = fetch_quota_snapshot()  # old: V1.0
        snapshot = fetch_quota_snapshot_v2()  # [FIX 2026.11.28] 不再回落到昨天的固定端口。
        # [FIX 2026.11.29] MCP 边界再次筛选，防止后端未来新增身份字段时传进模型上下文。
        if isinstance(snapshot.get("account"), dict):
            snapshot = {**snapshot, "account": {key: snapshot["account"][key] for key in ("promptCredits", "flowCredits") if key in snapshot["account"]}}
        return {
            "jsonrpc": "2.0",
            "id": msg_id,
            "result": {
                "content": [{"type": "text", "text": _build_summary_text(snapshot)}],
                "structuredContent": snapshot,
                "isError": not snapshot.get("ok", False),
            },
        }

    return {
        "jsonrpc": "2.0",
        "id": msg_id,
        "error": {"code": -32601, "message": f"Method not found: {method}"},
    }


def main() -> None:
    # [FIX 2026.11.28] MCP 随宿主加载时启动透明跟随挂件，不依赖用户先打开额度页面。
    from desktop_start import start_companion_async
    start_companion_async()
    stdin = sys.stdin.buffer
    stdout = sys.stdout.buffer
    while True:
        raw_line = stdin.readline()
        if not raw_line:
            break
        line = raw_line.decode("utf-8", errors="replace").strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        resp = _handle_request(msg)
        if resp is not None:
            payload = (json.dumps(resp, ensure_ascii=False) + "\n").encode("utf-8")
            stdout.write(payload)
            stdout.flush()


if __name__ == "__main__":
    main()
