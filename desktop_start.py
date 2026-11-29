"""由现有 MCP 插件启动桌面跟随挂件，不建立系统自启项。"""
from __future__ import annotations
import os
import json
from pathlib import Path
import subprocess
import sys
import threading
import time


def start_companion():
    if os.name!="nt" or os.environ.get("NEKO_DISABLE_DESKTOP")=="1" or os.environ.get("ELECTRON_OZONE_PLATFORM_HINT")=="headless":
        return
    root=Path(__file__).resolve().parent
    # choices=[本机共享运行时路径]  # old: 单机固定路径
    # [FIX 2026.11.29] 优先独立依赖；共享运行时仅由本机私有配置指定，不进入发布仓库。
    private_data=Path(os.environ.get("PLUGIN_DATA") or (Path.home()/".gemini/antigravity/plugin_data/neko-quota"))
    try:
        configured=json.loads((private_data/"runtime.json").read_text(encoding="utf-8")).get("electron", "")
    except (OSError, ValueError, AttributeError):
        configured=""
    choices=[os.environ.get("NEKO_ELECTRON", ""), str(root/"node_modules/electron/dist/electron.exe"), configured]
    runtime=next((Path(p) for p in choices if p and Path(p).is_file()),None)
    if not runtime:
        print("猫娘跟随挂件：没有找到可用 Electron 运行时。",file=sys.stderr)
        return
    data=Path(os.environ.get("PLUGIN_DATA") or (Path.home()/".gemini/antigravity/plugin_data/neko-quota"))
    data.mkdir(parents=True,exist_ok=True)
    env=os.environ.copy();env["NEKO_PYTHON"]=sys.executable;env.pop("ELECTRON_RUN_AS_NODE",None)
    with (data/"desktop.log").open("ab") as log:
        # subprocess.Popen([str(runtime),str(root/"desktop/main.cjs")],cwd=str(root),env=env,  # old: 首次透明挂件
        env["NEKO_MCP_PID"] = str(os.getpid())  # [FIX 2026.11.28] 停用插件时让本挂件自行退出。
        return subprocess.Popen([str(runtime),str(root/"desktop/main.cjs")],cwd=str(root),env=env,
            stdin=subprocess.DEVNULL,stdout=log,stderr=log,
            creationflags=subprocess.CREATE_NO_WINDOW|subprocess.CREATE_NEW_PROCESS_GROUP)


def start_companion_async():
    # threading.Thread(target=start_companion,daemon=True).start()  # old: 首次透明挂件
    threading.Thread(target=supervise_companion,daemon=True).start()  # [FIX 2026.11.28] 主窗口重新打开后自动恢复，不依赖重新开聊天。


def supervise_companion():
    if os.name!="nt" or os.environ.get("NEKO_DISABLE_DESKTOP")=="1" or os.environ.get("ELECTRON_OZONE_PLATFORM_HINT")=="headless":return
    import ctypes
    from ctypes import wintypes
    kernel=ctypes.WinDLL("kernel32",use_last_error=True)
    kernel.CreateMutexW.argtypes=[ctypes.c_void_p,wintypes.BOOL,wintypes.LPCWSTR];kernel.CreateMutexW.restype=wintypes.HANDLE
    mutex=kernel.CreateMutexW(None,False,"Local\\Antigravity.NekoQuota.Supervisor")
    if ctypes.get_last_error()==183 or not mutex:return
    from desktop.worker import window_snapshot
    child=None
    while True:
        try:
            target=window_snapshot()
            if target.get("visible") and (child is None or child.poll() is not None):child=start_companion()
        except Exception:
            print("猫娘跟随挂件：等待主窗口就绪。",file=sys.stderr)
        time.sleep(2)
