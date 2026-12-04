"""猫娘额度：只读取本机 Antigravity 服务，不调用生成模型。"""
from __future__ import annotations

import datetime as dt
import ipaddress
import json
import math
import os
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path, PurePosixPath
from typing import Any

_cached_endpoint: tuple[str, str] | None = None
_discovery_at = 0.0
# _opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # old: 默认跟随重定向
# [FIX 2026.11.29] 带 CSRF 的本机请求完全拒绝重定向，避免凭据跨来源转发。
class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())


def _local_address(address: str) -> str:
    value = address if "://" in address else "http://" + address
    parsed = urllib.parse.urlsplit(value)
    host = parsed.hostname or ""
    if host != "localhost":
        try:
            if not ipaddress.ip_address(host).is_loopback:
                raise ValueError("仅允许连接本机 Antigravity 服务")
        except ValueError:
            raise ValueError("仅允许连接本机 Antigravity 服务") from None
    if parsed.scheme not in ("http", "https") or parsed.username or parsed.password or not parsed.port:
        raise ValueError("本机服务地址格式无效")
    return f"{parsed.scheme}://{parsed.netloc}"


def _quota_rpc(address: str, csrf: str, method: str) -> dict[str, Any]:
    # [FIX 2026.12.01] 两个只读接口共用本机连接和禁止重定向的规则。
    url = _local_address(address) + "/exa.language_server_pb.LanguageServerService/" + method
    req = urllib.request.Request(url, data=b"{}", headers={
        "Content-Type": "application/json", "Connect-Protocol-Version": "1", "x-codeium-csrf-token": csrf,
    }, method="POST")
    with _opener.open(req, timeout=2) as response:
        data = json.load(response)
    if not isinstance(data, dict):
        raise ValueError("本机服务未返回有效对象")
    return data


def _status(address: str, csrf: str) -> dict[str, Any]:
    data = _quota_rpc(address, csrf, "GetUserStatus")
    if not isinstance(data.get("userStatus"), dict):
        raise ValueError("本机服务未返回账号状态")
    return data


def _process_is_antigravity_ls(pid: int) -> bool:
    # [FIX 2026.11.28] 校验发现文件仍属于正在运行的语言服务，避免读取重启后的陈旧端口。
    if type(pid) is not int or not 0 < pid <= 0x7fffffff:
        return False
    if sys.platform == "darwin":
        return _mac_process_is_antigravity_ls(pid)
    if os.name != "nt":
        return False
    import ctypes
    from ctypes import wintypes
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = kernel.OpenProcess(0x1000, False, pid)
    if not handle:
        return False
    try:
        size = wintypes.DWORD(32768)
        buffer = ctypes.create_unicode_buffer(size.value)
        if not kernel.QueryFullProcessImageNameW(handle, 0, buffer, ctypes.byref(size)):
            return False
        image = buffer.value.lower()
        return "antigravity" in image and Path(image).name.startswith("language_server")
    finally:
        kernel.CloseHandle(handle)


def _mac_antigravity_server_path(image: str) -> bool:
    executable = PurePosixPath(image)
    # 把绝对路径的组件分别校验，避免仅凭进程名或命令行参数接受其他应用。
    parents = {part.casefold() for part in executable.parts[:-1]}
    known_install = bool(parents & {"antigravity.app", "antigravity ide.app", ".antigravity", "antigravity"})
    return executable.is_absolute() and known_install and executable.name.casefold() in {
        "language_server", "language_server_macos", "language_server_macos_arm",
        "language_server_macos_arm64", "language_server_macos_x64", "language-server", "agy",
    }


def _mac_process_is_antigravity_ls(pid: int) -> bool:
    # [FIX 2026.12.04] 只读取 daemon 文件指定进程的可执行路径，不扫描其他进程的参数或凭据。
    import ctypes
    try:
        proc_pidpath = ctypes.CDLL("/usr/lib/libproc.dylib").proc_pidpath
        proc_pidpath.argtypes = (ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32)
        proc_pidpath.restype = ctypes.c_int
        buffer = ctypes.create_string_buffer(4096)
        return (proc_pidpath(pid, buffer, len(buffer)) > 0
                and _mac_antigravity_server_path(os.fsdecode(buffer.value)))
    except (OSError, AttributeError):
        return False


def _discover_from_daemon() -> list[tuple[str, str]]:
    # [FIX 2026.11.28] Antigravity 2.35 的令牌通过环境传递，不再出现在进程参数中。
    directory = Path.home() / ".gemini" / "antigravity" / "daemon"
    try:
        files = sorted(directory.glob("hub_*.json"), key=lambda file: file.stat().st_mtime, reverse=True)
    except OSError:
        return []
    candidates = []
    for file in files[:50]:
        try:
            data = json.loads(file.read_text(encoding="utf-8"))
            port, token = data.get("httpPort"), data.get("csrfToken")
            if (isinstance(port, int) and not isinstance(port, bool) and 0 < port < 65536
                    and isinstance(token, str) and token and _process_is_antigravity_ls(data.get("pid"))):
                candidates.append((f"127.0.0.1:{port}", token))
        except (OSError, ValueError, AttributeError):
            continue
    return candidates


def _discover() -> list[tuple[str, str]]:
    candidates = _discover_from_daemon()
    if candidates:
        return candidates
    # [FIX 2026.11.28] 按实际监听端口发现服务；扩展服务端口不等于语言服务端口。
    if os.name != "nt":
        return []
    script = (
        "Get-CimInstance Win32_Process -Filter \"Name like 'language_server%'\" "
        "| Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"
    )
    options = {"creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0)}
    try:
        out = subprocess.check_output(["powershell", "-NoProfile", "-Command", script],
            stderr=subprocess.DEVNULL, timeout=6, **options)
        processes = json.loads(out.decode("utf-8-sig")) if out.strip() else []
        if isinstance(processes, dict):
            processes = [processes]
        if not processes:
            return []
        netstat = subprocess.check_output(["netstat", "-ano", "-p", "tcp"],
            stderr=subprocess.DEVNULL, timeout=4, **options).decode("ascii", errors="ignore")
        ports: dict[int, list[str]] = {}
        for line in netstat.splitlines():
            fields = line.split()
            if len(fields) == 5 and fields[0] == "TCP" and fields[2].endswith(":0"):
                try:
                    ports.setdefault(int(fields[4]), []).append(fields[1].rsplit(":", 1)[1])
                except ValueError:
                    continue
        candidates = []
        for proc in processes:
            cmd = proc.get("CommandLine") or ""
            if "antigravity" not in cmd.lower():
                continue
            token = re.search(r'--csrf_token(?:=|\s+)["\']?([^\s"\']+)', cmd)
            if not token:
                continue
            direct = re.search(r"--(?:server_port|port)(?:=|\s+)(\d+)", cmd)
            proc_ports = ([direct.group(1)] if direct else []) + ports.get(proc["ProcessId"], [])
            for port in dict.fromkeys(proc_ports):
                if port != "0":
                    candidates.append((f"127.0.0.1:{port}", token.group(1)))
        return candidates
    except (OSError, ValueError, subprocess.SubprocessError):
        return []


def countdown(reset: str, now: dt.datetime) -> str:
    try:
        target = dt.datetime.fromisoformat(reset.replace("Z", "+00:00"))
        if target.tzinfo is None:
            target = target.replace(tzinfo=dt.timezone.utc)
        minutes = max(0, math.ceil((target - now).total_seconds() / 60))
        if not minutes:
            return "等待额度更新"
        days, rem = divmod(minutes, 1440)
        hours, mins = divmod(rem, 60)
        return (f"{days} 天 {hours} 小时" if days else f"{hours} 小时 {mins} 分" if hours else f"{mins} 分") + "后重置"
    except (ValueError, TypeError):
        return "未知重置时间"


def normalize_status(raw: dict[str, Any], now: dt.datetime | None = None) -> dict[str, Any]:
    now = now or dt.datetime.now(dt.timezone.utc)
    us = raw.get("userStatus") or {}
    plan = us.get("planStatus") or {}
    models, pools = [], {}
    for cfg in (us.get("cascadeModelConfigData") or {}).get("clientModelConfigs") or []:
        quota = cfg.get("quotaInfo")
        if not isinstance(quota, dict) or not quota:
            continue
        # [FIX 2026.11.28] protobuf JSON 会省略数值零；有重置时间时将省略值解释为耗尽。
        value = quota.get("remainingFraction", 0 if quota.get("resetTime") else None)
        try:
            frac = float(value)
            if not math.isfinite(frac):
                continue
        except (TypeError, ValueError):
            continue
        frac = min(1.0, max(0.0, frac))
        label = str(cfg.get("label") or "未命名模型")
        model_id = str((cfg.get("modelOrAlias") or {}).get("model") or label)
        reset = str(quota.get("resetTime") or "")
        item = dict(label=label, modelId=model_id, remainingFraction=frac,
            remainingPercent=round(frac * 100, 1), resetTime=reset, resetCountdown=countdown(reset, now))
        models.append(item)
        # [FIX 2026.11.28] 同值只作显示合并，不能据此断言模型共享真实配额池。
        family = next((name for name in ("Gemini", "Claude", "GPT") if name.lower() in label.lower()), label)
        pools.setdefault((family, frac, reset), []).append(item)
    groups = [dict(title=family, modelCount=len(items), modelsPreview=", ".join(i["label"] for i in items),
        remainingFraction=frac, remainingPercent=round(frac*100, 1), resetTime=reset,
        resetCountdown=countdown(reset, now), grouping="same-values")
        for (family, frac, reset), items in pools.items()]
    groups.sort(key=lambda x: (x["remainingFraction"], x["title"]))
    return dict(ok=True, fetchedAt=now.isoformat(), account=dict(
        # name=us.get("name"), planName=(plan.get("planInfo") or {}).get("planName"),  # old: 返回身份与订阅
        # tierName=(us.get("userTier") or {}).get("name"),  # old: 返回订阅层级
        # [FIX 2026.11.29] 页面与 MCP 只接收额度所需 Credits，不包含姓名和订阅身份。
        promptCredits=plan.get("availablePromptCredits"), flowCredits=plan.get("availableFlowCredits")),
        groups=groups, models=models)


# [FIX 2026.12.01] 直接使用宿主额度汇总中的窗口和配额池，不按旧模型的数值猜测分组。
_QUOTA_BUCKETS = {
    "gemini-5h": ("Gemini", "5h"),
    "gemini-weekly": ("Gemini", "weekly"),
    "3p-5h": ("Claude / GPT", "5h"),
    "3p-weekly": ("Claude / GPT", "weekly"),
    "gemini-argon-wtu-weekly": ("Gemini 4 Argon", "weekly"),
}


def _summary_rows(raw: dict[str, Any], now: dt.datetime) -> list[dict[str, Any]]:
    response = raw.get("response")
    groups = response.get("groups") if isinstance(response, dict) else None
    if not isinstance(groups, list):
        return []
    rows = {}
    for group in groups:
        buckets = group.get("buckets") if isinstance(group, dict) else None
        if not isinstance(buckets, list):
            continue
        for bucket in buckets:
            if not isinstance(bucket, dict) or bucket.get("disabled", False) is not False:
                continue
            bucket_id = bucket.get("bucketId")
            mapping = _QUOTA_BUCKETS.get(bucket_id) if isinstance(bucket_id, str) else None
            if not mapping or bucket.get("window") != mapping[1]:
                continue
            fraction = bucket.get("remainingFraction")
            if type(fraction) not in (int, float) or not 0 <= fraction <= 1:
                continue
            title, window = mapping
            reset = bucket.get("resetTime")
            reset = reset if isinstance(reset, str) else ""
            rows.setdefault(bucket_id, dict(
                title=title, window=window, remainingFraction=fraction,
                remainingPercent=math.floor(fraction * 100 + .5), resetTime=reset,
                resetCountdown=countdown(reset, now),
            ))
    return [rows[key] for key in _QUOTA_BUCKETS if key in rows]


def _read_snapshot(address: str, token: str) -> dict[str, Any]:
    now = dt.datetime.now(dt.timezone.utc)
    try:
        groups = _summary_rows(_quota_rpc(address, token, "RetrieveUserQuotaSummary"), now)
    except (OSError, ValueError):
        groups = []
    try:
        snapshot = normalize_status(_status(address, token), now)
    except (OSError, ValueError):
        if not groups:
            raise
        snapshot = normalize_status({}, now)
    if groups:
        snapshot["groups"] = groups
    snapshot["quotaSource"] = "summary" if groups else "legacy"
    return snapshot


def fetch_quota_snapshot_v2() -> dict[str, Any]:
    global _cached_endpoint, _discovery_at
    explicit = (os.environ.get("ANTIGRAVITY_LS_ADDRESS", "").strip(), os.environ.get("ANTIGRAVITY_CSRF_TOKEN", "").strip())
    candidates = ([explicit] if all(explicit) else [])
    if _cached_endpoint and _cached_endpoint not in candidates:
        candidates.append(_cached_endpoint)
    for address, token in candidates:
        try:
            # result = normalize_status(_status(address, token))  # old: 从单模型旧接口推导分组
            result = _read_snapshot(address, token)
            _cached_endpoint = (address, token)
            return result
        except (OSError, ValueError):
            pass
    if time.monotonic() - _discovery_at > 10:
        _discovery_at = time.monotonic()
        for address, token in _discover():
            if (address, token) in candidates:
                continue
            try:
                # result = normalize_status(_status(address, token))  # old: 发现新端口后也只读单模型
                result = _read_snapshot(address, token)
                _cached_endpoint = (address, token)
                return result
            except (OSError, ValueError):
                continue
    return dict(ok=False, error="未连接到 Antigravity。请打开并登录 Antigravity，然后点击刷新。",
        fetchedAt=dt.datetime.now(dt.timezone.utc).isoformat(), groups=[], models=[])
