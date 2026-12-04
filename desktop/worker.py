"""透明挂件的本机桥：额度、设置与窗口只读跟随。"""
from __future__ import annotations
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from quota_backend import fetch_quota_snapshot_v2

DATA = Path(os.environ.get("PLUGIN_DATA") or (Path.home()/".gemini/antigravity/plugin_data/neko-quota"))
_state_lock = threading.Lock()
_stdout_lock = threading.Lock()
_process_cache = {}


def load_state():
    try:
        data = json.loads((DATA/"desktop-state.json").read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save_state(patch):
    if not isinstance(patch, dict):
        raise ValueError("设置格式无效")
    clean = {}
    for key in ("all", "auto", "credits", "motion", "collapsed", "sound", "bubble", "autoUpdate"):
        if isinstance(patch.get(key), bool):
            clean[key] = patch[key]
    volume = patch.get("volume")
    if isinstance(volume, (int, float)) and not isinstance(volume, bool) and 0 <= volume <= 1:
        clean["volume"] = volume
    # [FIX 2026.11.28] 与源项目人物和气泡各自 60%～250% 的缩放范围一致。
    for key in ("scale", "bubbleScale"):
        value = patch.get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool) and .6 <= value <= 2.5:
            clean[key] = round(value, 1)
    if patch.get("side") in ("left", "right"):
        clean["side"] = patch["side"]  # [FIX 2026.11.28] 和源项目一样把朝向独立于贴边锚点保存。
    anchor = patch.get("anchor")
    if isinstance(anchor, dict) and anchor.get("v") == 2 and anchor.get("hAnchor") in ("left","right") and anchor.get("vAnchor") in ("top","bottom"):
        if all(isinstance(anchor.get(k),(int,float)) and not isinstance(anchor.get(k),bool) and 0 <= anchor[k] <= 50000 for k in ("hDist","vDist")):
            clean["anchor"] = {k:anchor[k] for k in ("v","hAnchor","hDist","vAnchor","vDist")}
    with _state_lock:
        old = load_state()
        old.update(clean)
        DATA.mkdir(parents=True, exist_ok=True)
        temp = DATA/"desktop-state.pending"
        temp.write_text(json.dumps(old,ensure_ascii=False,allow_nan=False),encoding="utf-8")
        os.replace(temp,DATA/"desktop-state.json")
    return old


def window_snapshot():
    if sys.platform == "darwin":
        return _mac_window_snapshot()
    if os.name != "nt":
        return {"running":False,"visible":False}
    user = ctypes.WinDLL("user32",use_last_error=True)
    kernel = ctypes.WinDLL("kernel32",use_last_error=True)
    user.SetProcessDpiAwarenessContext.argtypes=[wintypes.HANDLE]
    user.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
    user.GetForegroundWindow.restype=wintypes.HWND
    user.GetWindowThreadProcessId.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.DWORD)]
    user.IsWindowVisible.argtypes=[wintypes.HWND]
    user.IsIconic.argtypes=[wintypes.HWND]
    user.GetClientRect.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.RECT)]
    user.ClientToScreen.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.POINT)]
    kernel.OpenProcess.argtypes=[wintypes.DWORD,wintypes.BOOL,wintypes.DWORD]
    kernel.OpenProcess.restype=wintypes.HANDLE
    kernel.QueryFullProcessImageNameW.argtypes=[wintypes.HANDLE,wintypes.DWORD,wintypes.LPWSTR,ctypes.POINTER(wintypes.DWORD)]
    kernel.CloseHandle.argtypes=[wintypes.HANDLE]

    def is_host(pid):
        cached=_process_cache.get(pid)
        if cached and time.monotonic()-cached[0]<2:
            return cached[1]
        handle=kernel.OpenProcess(0x1000,False,pid)
        result=False
        if handle:
            try:
                size=wintypes.DWORD(32768);buffer=ctypes.create_unicode_buffer(size.value)
                result=bool(kernel.QueryFullProcessImageNameW(handle,0,buffer,ctypes.byref(size)) and Path(buffer.value).name.lower()=="antigravity.exe")
            finally:kernel.CloseHandle(handle)
        _process_cache[pid]=(time.monotonic(),result)
        return result

    foreground=user.GetForegroundWindow()
    foreground_pid=wintypes.DWORD()
    user.GetWindowThreadProcessId(foreground,ctypes.byref(foreground_pid))
    candidates=[]
    callback_type=ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)
    @callback_type
    def enum(hwnd,_param):
        if not user.IsWindowVisible(hwnd):return True
        pid=wintypes.DWORD();user.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
        if not is_host(pid.value):return True
        rect=wintypes.RECT();point=wintypes.POINT(0,0)
        if not user.GetClientRect(hwnd,ctypes.byref(rect)) or not user.ClientToScreen(hwnd,ctypes.byref(point)):return True
        width,height=rect.right-rect.left,rect.bottom-rect.top
        if width<300 or height<200:return True
        candidates.append(dict(hwnd=str(hwnd),pid=pid.value,minimized=bool(user.IsIconic(hwnd)),rect=dict(x=point.x,y=point.y,width=width,height=height),area=width*height))
        return True
    user.EnumWindows.argtypes=[callback_type,wintypes.LPARAM]
    user.EnumWindows(enum,0)
    if not candidates:return {"running":False,"visible":False,"foregroundHwnd":str(foreground)}
    candidates.sort(key=lambda v:(v["hwnd"]==str(foreground),not v["minimized"],v["area"]),reverse=True)
    target=candidates[0]
    return {"running":True,"visible":not target["minimized"],"active":is_host(foreground_pid.value),"foregroundHwnd":str(foreground),**target}


def _mac_select_window(windows, host_pids, foreground_pid):
    snapshot = {"running": bool(host_pids), "visible": False, "active": foreground_pid in host_pids,
                "foregroundPid": foreground_pid}
    # Core Graphics 按从前到后的顺序返回在当前空间的窗口。优先活动的 Antigravity 实例。
    candidates = []
    for window in windows:
        pid = window.get("kCGWindowOwnerPID")
        if pid not in host_pids or window.get("kCGWindowLayer") != 0:
            continue
        bounds = window.get("kCGWindowBounds") or {}
        try:
            x, y, width, height = (round(bounds[key]) for key in ("X", "Y", "Width", "Height"))
        except (TypeError, ValueError, KeyError, OverflowError):
            continue
        if width >= 300 and height >= 200:
            candidates.append((pid, {"x": x, "y": y, "width": width, "height": height}))
    if candidates:
        pid, rect = next((item for item in candidates if item[0] == foreground_pid), candidates[0])
        snapshot.update(visible=True, pid=pid, rect=rect)
    return snapshot


def _mac_window_snapshot():
    # [FIX 2026.12.04] macOS 只读取窗口位置、层级和进程，不取窗口名称或截图。
    try:
        import objc
        from AppKit import NSWorkspace
        from Foundation import NSDate, NSDefaultRunLoopMode, NSRunLoop
        import Quartz
    except ImportError:
        return {"running": False, "visible": False}

    with objc.autorelease_pool():
        NSRunLoop.currentRunLoop().runMode_beforeDate_(
            NSDefaultRunLoopMode, NSDate.dateWithTimeIntervalSinceNow_(0.001))
        workspace = NSWorkspace.sharedWorkspace()
        host_pids = set()
        for app in workspace.runningApplications():
            bundle = app.bundleURL()
            bundle_name = str(bundle.lastPathComponent()).casefold() if bundle else ""
            bundle_id = str(app.bundleIdentifier()).casefold()
            if (bundle_name in ("antigravity.app", "antigravity ide.app")
                    or bundle_id in ("com.google.antigravity", "com.google.antigravity-ide")):
                host_pids.add(app.processIdentifier())
        foreground = workspace.frontmostApplication()
        foreground_pid = foreground.processIdentifier() if foreground else None
        windows = (Quartz.CGWindowListCopyWindowInfo(
            Quartz.kCGWindowListOptionOnScreenOnly | Quartz.kCGWindowListExcludeDesktopElements,
            Quartz.kCGNullWindowID) or ()) if host_pids else ()
        return _mac_select_window(windows, host_pids, foreground_pid)


def dispatch(message):
    try:
        method=message.get("method")
        if method=="quota":result=fetch_quota_snapshot_v2()
        # [FIX 2026.11.29] 更新固定连接公开仓库，不传递账号凭据。
        elif method=="update-check":
            from update_backend import check_update
            result=check_update()
        elif method=="update-install":
            from update_backend import install_update
            result=install_update(data_root=DATA)
        elif method=="window":result=window_snapshot()
        elif method=="state":result=load_state()
        elif method=="attach":result=attach_owner(message.get("params",{}))
        elif method=="save":result=save_state(message.get("params",{}))
        else:raise ValueError("未知请求")
        output={"id":message.get("id"),"result":result}
    except Exception:
        output={"id":message.get("id"),"error":"本机挂件请求失败"}
    with _stdout_lock:
        sys.stdout.buffer.write((json.dumps(output,ensure_ascii=False,allow_nan=False)+"\n").encode("utf-8"));sys.stdout.buffer.flush()


def attach_owner(params):
    # [FIX 2026.11.28] 只修改本挂件窗口的所有者，沿用宿主堆叠顺序，不全局置顶。
    if os.name!="nt":return False
    try:own,target=int(params["own"]),int(params["target"])
    except (ValueError,TypeError,KeyError):return False
    user=ctypes.WinDLL("user32",use_last_error=True)
    user.GetWindowThreadProcessId.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.DWORD)]
    own_pid=wintypes.DWORD();user.GetWindowThreadProcessId(own,ctypes.byref(own_pid))
    if own_pid.value!=os.getppid():return False
    snapshot=window_snapshot()
    if str(target)!=snapshot.get("hwnd"):return False
    function=user.SetWindowLongPtrW if ctypes.sizeof(ctypes.c_void_p)==8 else user.SetWindowLongW
    function.argtypes=[wintypes.HWND,ctypes.c_int,ctypes.c_ssize_t]
    function.restype=ctypes.c_ssize_t
    ctypes.set_last_error(0);function(own,-8,target)
    return ctypes.get_last_error()==0


if __name__=="__main__":
    with ThreadPoolExecutor(max_workers=4) as pool:
        for line in sys.stdin.buffer:
            try:message=json.loads(line)
            except ValueError:continue
            if not isinstance(message,dict):
                continue
            # AppKit 的应用列表在主线程的 run loop 上更新；额度请求仍在后台执行。
            if sys.platform == "darwin" and message.get("method") == "window":
                dispatch(message)
            else:
                pool.submit(dispatch,message)
