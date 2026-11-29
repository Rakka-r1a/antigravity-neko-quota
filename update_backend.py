"""公开仓库更新：固定来源、固定提交、校验完整文件后再应用；不下载压缩包。"""
from __future__ import annotations
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import threading
import urllib.request

ROOT = Path(__file__).resolve().parent
REPOSITORY = "Rakka-r1a/antigravity-neko-quota"
_lock = threading.Lock()
# [FIX 2026.11.29] 更新只允许触及插件文件，不触及用户数据、Git 元数据或系统运行时。
ROOT_FILES = {"server.py", "quota_backend.py", "desktop_start.py", "update_backend.py", "preview.py",
    "plugin.json", "mcp_config.json", "package.json", "package-lock.json", "LICENSE", "NOTICE", "LICENSE-MIT-legacy.txt", "THIRD_PARTY_NOTICES.md"}
SUB_FILES = {"desktop/main.cjs", "desktop/preload.cjs", "desktop/geometry.cjs", "desktop/worker.py",
    "ui/app-v3.html", "assets/logo.svg", "assets/press-pop.wav", "assets/release-pop.wav",
    "assets/ATTRIBUTION.md", "docs/BUNDLED_LICENSES.txt", "licenses/PolyForm-Noncommercial-1.0.0.txt"}


def version(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d+\.\d+\.\d+", value):
        raise ValueError("版本格式无效")
    return tuple(map(int, value.split(".")))


def current_version(root=ROOT):
    return json.loads((root/"package.json").read_text(encoding="utf-8"))["version"]


def allowed_file(name):
    return isinstance(name, str) and (name in ROOT_FILES or name in SUB_FILES
        or re.fullmatch(r"assets/gemini-bust-v[0-9]+\.png", name) is not None)


def _read(url, maximum):
    request=urllib.request.Request(url, headers={"User-Agent":"Antigravity-Neko-Quota-Updater", "Accept":"application/vnd.github+json"})
    with urllib.request.urlopen(request, timeout=20) as response:
        data=response.read(maximum+1)
    if len(data)>maximum:
        raise ValueError("更新文件超过大小限制")
    return data


def _remote_manifest():
    ref=json.loads(_read(f"https://api.github.com/repos/{REPOSITORY}/git/ref/heads/main", 65536))
    commit=ref["object"]["sha"]
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("提交格式无效")
    data=json.loads(_read(f"https://raw.githubusercontent.com/{REPOSITORY}/{commit}/update-manifest.json", 65536))
    validate_manifest(data)
    return commit, data


def validate_manifest(manifest):
    version(manifest.get("version"))
    files=manifest.get("files")
    if not isinstance(files, dict) or not 1<=len(files)<=64 or not {"package.json", "server.py", "ui/app-v3.html"}.issubset(files):
        raise ValueError("更新清单不完整")
    for name,digest in files.items():
        if not allowed_file(name) or not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{64}", digest):
            raise ValueError("更新清单存在不允许的文件")


def _describe(commit, manifest, root):
    current=current_version(root);latest=manifest["version"]
    available=version(latest)>version(current);checkout=(root/".git").exists()
    message=(f"发现新版 {latest}" if available else f"已是最新版本 {current}")
    if checkout:
        message+="；源码目录请使用 git pull --ff-only 更新"
    return dict(ok=True,currentVersion=current,latestVersion=latest,available=available,
        canInstall=not checkout,commit=commit,message=message)


def check_update(root=ROOT):
    try:
        commit,manifest=_remote_manifest()
        return _describe(commit,manifest,root)
    except Exception:
        return dict(ok=False,currentVersion=current_version(root),message="暂时无法检查更新，请检查 GitHub 网络连接后重试")


def _target(root, name):
    if not allowed_file(name):
        raise ValueError("不允许的更新路径")
    target=root.joinpath(*PurePosixPath(name).parts)
    # 防止插件目录中预先存在的符号链接将写入导向目录外。
    if not target.resolve().is_relative_to(root.resolve()):
        raise ValueError("更新路径超出插件目录")
    return target


def apply_manifest(root, data_root, commit, manifest, fetch):
    """下载函数可注入供隔离验收；公开桥接不会接受自定义地址或清单。"""
    validate_manifest(manifest)
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("提交格式无效")
    if (root/".git").exists():
        return dict(ok=False,message="源码目录请使用 git pull --ff-only 更新",canInstall=False)
    if version(manifest["version"])<=version(current_version(root)):
        return _describe(commit,manifest,root)
    files=manifest["files"]
    def download(item):
        name,digest=item;payload=fetch(name)
        if len(payload)>16*1024*1024 or hashlib.sha256(payload).hexdigest()!=digest:
            raise ValueError("更新文件校验失败")
        return name,payload
    with ThreadPoolExecutor(max_workers=4) as pool:
        payloads=dict(pool.map(download,files.items()))
    if sum(map(len,payloads.values()))>48*1024*1024:
        raise ValueError("更新总大小超过限制")
    if json.loads(payloads["package.json"].decode("utf-8"))["version"]!=manifest["version"]:
        raise ValueError("更新版本不一致")
    directory=data_root/"updates"/commit
    staged=directory/"download";previous=directory/"previous"
    targets={name:_target(root,name) for name in files}
    for name,payload in payloads.items():
        path=staged/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(payload)
    backups={}
    for name,target in targets.items():
        if target.exists():
            backups[name]=target.read_bytes();path=previous/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(backups[name])
    applied=[]
    try:
        # 版本标记最后写入；下载或校验失败绝不修改安装目录。
        for name in sorted(files,key=lambda name:name=="package.json"):
            target=targets[name];target.parent.mkdir(parents=True,exist_ok=True)
            pending=target.with_name(target.name+".neko-update-pending")
            pending.write_bytes(payloads[name]);os.replace(pending,target);applied.append(name)
    except Exception:
        for name in reversed(applied):
            if name in backups:targets[name].write_bytes(backups[name])
        raise
    # 不删除旧版本文件或备份，不触及本机设置与日志。
    data_root.mkdir(parents=True,exist_ok=True)
    (data_root/"installed-update.json").write_text(json.dumps({"version":manifest["version"],"commit":commit}),encoding="utf-8")
    return dict(ok=True,installed=True,available=False,canInstall=True,latestVersion=manifest["version"],
        currentVersion=manifest["version"],message="更新已安装；重启挂件加载新版，宿主内 MCP 服务在重开 Antigravity 后刷新")


def install_update(root=ROOT, data_root=None):
    if not _lock.acquire(blocking=False):
        return dict(ok=False,message="已有更新正在进行，请稍候")
    try:
        commit,manifest=_remote_manifest()
        data_root=data_root or Path(os.environ.get("PLUGIN_DATA") or (Path.home()/".gemini/antigravity/plugin_data/neko-quota"))
        return apply_manifest(root,data_root,commit,manifest,
            lambda name:_read(f"https://raw.githubusercontent.com/{REPOSITORY}/{commit}/{name}",16*1024*1024))
    except Exception:
        return dict(ok=False,message="更新未完成，已尝试恢复原文件；请稍后重试，旧文件备份保留在本机数据目录")
    finally:
        _lock.release()
