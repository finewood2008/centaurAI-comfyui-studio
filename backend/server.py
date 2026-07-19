"""本地图像实验室 — 后端服务"""
import http.server, json, os, sys, time, urllib.request, subprocess, socketserver

PORT = 8619
COMFY_URL = "http://127.0.0.1:8188"
COMFY_PATH = os.path.expanduser("~/项目/ComfyUI")
ONETRAINER_PATH = os.path.expanduser("~/项目/OneTrainer")
OUTPUT_DIR = os.path.join(COMFY_PATH, "output")
WORKDIR = os.path.dirname(os.path.abspath(__file__))
STATE_DIR = os.path.join(os.path.expanduser("~"), ".local", "state", "centaur-image-studio")
COMFY_LOG = os.path.join(STATE_DIR, "comfyui.log")

comfy_proc = None
onetrainer_proc = None

WF = {
    "3": {"class_type": "KSampler", "inputs": {"seed": 42, "steps": 20, "cfg": 7.0, "sampler_name": "euler_ancestral", "scheduler": "normal", "denoise": 1.0, "model": ["4", 0], "positive": ["6", 0], "negative": ["7", 0], "latent_image": ["5", 0]}},
    "4": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "sd_xl_base_1.0.safetensors"}},
    "5": {"class_type": "EmptyLatentImage", "inputs": {"width": 1024, "height": 1024, "batch_size": 1}},
    "6": {"class_type": "CLIPTextEncode", "inputs": {"text": "", "clip": ["4", 1]}},
    "7": {"class_type": "CLIPTextEncode", "inputs": {"text": "", "clip": ["4", 1]}},
    "8": {"class_type": "VAEDecode", "inputs": {"samples": ["3", 0], "vae": ["4", 2]}},
    "9": {"class_type": "SaveImage", "inputs": {"filename_prefix": "centaur", "images": ["8", 0]}},
}

def comfy_api(method, path, body=None):
    url = f"{COMFY_URL}{path}"
    req = urllib.request.Request(url, method=method)
    if body is not None:
        req.data = json.dumps(body).encode()
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return json.loads(r.read())
    except Exception as e:
        return {"error": str(e)}

def check_comfy():
    try:
        with urllib.request.urlopen(f"{COMFY_URL}/system_stats", timeout=3):
            return True
    except: return False

def comfy_log_tail():
    try:
        with open(COMFY_LOG, "r", encoding="utf-8", errors="replace") as f:
            return "".join(f.readlines()[-20:]).strip()[-4000:]
    except OSError:
        return ""

def comfy_status():
    if check_comfy():
        return {"comfyui": True, "comfyui_state": "running", "comfyui_error": ""}
    if comfy_proc and comfy_proc.poll() is None:
        return {"comfyui": False, "comfyui_state": "starting", "comfyui_error": ""}
    if comfy_proc:
        detail = comfy_log_tail()
        error = f"ComfyUI 已退出（代码 {comfy_proc.returncode}）"
        if detail:
            error += f"\n{detail}"
        return {"comfyui": False, "comfyui_state": "failed", "comfyui_error": error}
    return {"comfyui": False, "comfyui_state": "stopped", "comfyui_error": ""}

def check_ot():
    global onetrainer_proc
    if onetrainer_proc and onetrainer_proc.poll() is None:
        return True
    try:
        r = subprocess.run(["pgrep", "-f", "train_ui_qt"], capture_output=True, text=True)
        return bool(r.stdout.strip())
    except: return False

def list_models():
    models = []
    # ComfyUI models
    base = os.path.join(COMFY_PATH, "models")
    if os.path.isdir(base):
        for cat in sorted(os.listdir(base)):
            d = os.path.join(base, cat)
            if not os.path.isdir(d): continue
            for f in sorted(os.listdir(d)):
                fp = os.path.join(d, f)
                if os.path.isfile(fp) and not f.startswith('.') and not f.startswith('put_'):
                    sz = os.path.getsize(fp)
                    models.append({"name": f, "category": cat, "size": sz, "source": "ComfyUI"})
    # Ollama models
    try:
        r = subprocess.run(["ollama", "list"], capture_output=True, text=True, timeout=5)
        for line in r.stdout.strip().split('\n')[1:]:
            parts = line.split()
            if parts:
                models.append({"name": parts[0], "category": "llm", "size": 0, "source": "Ollama"})
    except: pass
    return models

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WORKDIR, **kwargs)
    def log_message(self, f, *a): pass

    def do_GET(self):
        p = self.path
        if p == "/api/status":
            status = comfy_status()
            status["onetrainer"] = check_ot()
            self._json(status)
        elif p.startswith("/api/status/"):
            # poll generation progress
            pid = p.split("/")[-1]
            hist = comfy_api("GET", f"/history/{pid}")
            outs = hist.get(pid, {}).get("outputs", {}) if "error" not in hist else {}
            if not outs:
                return self._json({"status": "running"})
            for nid, no in outs.items():
                imgs = no.get("images", [])
                if imgs:
                    fp = f"{imgs[0].get('subfolder','')}/{imgs[0]['filename']}".lstrip("/")
                    return self._json({"status": "done", "image": fp})
            self._json({"status": "running"})
        elif p == "/api/gallery":
            imgs = []
            if os.path.isdir(OUTPUT_DIR):
                for f in sorted(os.listdir(OUTPUT_DIR), reverse=True)[:30]:
                    if f.endswith((".png", ".jpg", ".jpeg", ".webp")):
                        imgs.append(f)
            self._json(imgs)
        elif p.startswith("/api/output/"):
            fn = p[len("/api/output/"):]
            fp = os.path.join(OUTPUT_DIR, fn)
            if os.path.exists(fp):
                self.send_response(200)
                self.send_header("Content-Type", "image/png")
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                with open(fp, "rb") as f:
                    self.wfile.write(f.read())
            else:
                self.send_error(404)
        else:
            self.send_error(404)

    def do_POST(self):
        p = self.path
        ln = int(self.headers.get("Content-Length", 0))
        b = json.loads(self.rfile.read(ln)) if ln else {}
        if p == "/api/generate":
            wf = json.loads(json.dumps(WF))
            wf["6"]["inputs"]["text"] = b.get("prompt", "")
            wf["7"]["inputs"]["text"] = b.get("negative", "") or "ugly, blurry, low quality"
            wf["3"]["inputs"]["steps"] = b.get("steps", 20)
            wf["3"]["inputs"]["cfg"] = b.get("cfg", 7.0)
            wf["3"]["inputs"]["seed"] = int(time.time() * 1000) % (2**31)
            wf["5"]["inputs"]["width"] = b.get("width", 1024)
            wf["5"]["inputs"]["height"] = b.get("height", 1024)
            r = comfy_api("POST", "/prompt", {"prompt": wf})
            self._json(r if "error" in r else {"prompt_id": r.get("prompt_id")})
        elif p == "/api/comfyui/start":
            global comfy_proc
            if check_comfy(): return self._json({"ok": True, "msg": "already running"})
            if comfy_proc and comfy_proc.poll() is None:
                return self._json({"ok": True, "msg": "starting", "pid": comfy_proc.pid})
            try:
                python = os.path.join(COMFY_PATH, ".venv/bin/python")
                main_py = os.path.join(COMFY_PATH, "main.py")
                if not os.path.isfile(python):
                    raise FileNotFoundError(f"ComfyUI Python 不存在: {python}")
                if not os.path.isfile(main_py):
                    raise FileNotFoundError(f"ComfyUI 启动文件不存在: {main_py}")
                os.makedirs(STATE_DIR, exist_ok=True)
                with open(COMFY_LOG, "a", encoding="utf-8") as log:
                    log.write(f"\n--- {time.strftime('%Y-%m-%d %H:%M:%S')} 启动 ComfyUI ---\n")
                    log.flush()
                    comfy_proc = subprocess.Popen(
                        [python, "-u", "main.py"], cwd=COMFY_PATH,
                        stdout=log, stderr=subprocess.STDOUT)
                time.sleep(0.25)
                if comfy_proc.poll() is not None:
                    detail = comfy_log_tail()
                    return self._json({"error": detail or f"ComfyUI 已退出（代码 {comfy_proc.returncode}）"})
                self._json({"ok": True, "pid": comfy_proc.pid})
            except Exception as e:
                self._json({"error": str(e)})
        elif p == "/api/comfyui/stop":
            killed = False
            if comfy_proc and comfy_proc.poll() is None:
                comfy_proc.terminate(); killed = True
            # also kill externally-launched processes
            try:
                pattern = f"{COMFY_PATH}/.venv/bin/python main.py"
                r = subprocess.run(["pkill", "-f", pattern], capture_output=True, timeout=5)
                if r.returncode == 0: killed = True
            except: pass
            comfy_proc = None
            self._json({"ok": True, "killed": killed})
        elif p == "/api/gallery/delete":
            # 单个删除: {"filename": "xxx.png"} 或批量: {"filenames": ["a.png","b.png"]}
            deleted = []
            fns = b.get("filenames", [b.get("filename")]) if isinstance(b.get("filenames"), list) else [b.get("filename")]
            for fn in (fns or []):
                if not fn: continue
                fp = os.path.join(OUTPUT_DIR, os.path.basename(fn))
                if os.path.isfile(fp):
                    os.remove(fp); deleted.append(fn)
            self._json({"ok": True, "deleted": deleted})
        elif p == "/api/onetrainer/launch":
            global onetrainer_proc
            if check_ot(): return self._json({"ok": True, "msg": "already running"})
            try:
                onetrainer_proc = subprocess.Popen(
                    ["bash", "start-ui.sh"], cwd=ONETRAINER_PATH,
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                self._json({"ok": True, "pid": onetrainer_proc.pid})
            except Exception as e:
                self._json({"error": str(e)})
        elif p == "/api/onetrainer/stop":
            killed = False
            if onetrainer_proc and onetrainer_proc.poll() is None:
                onetrainer_proc.terminate(); killed = True
            try:
                r = subprocess.run(["pkill", "-f", "train_ui_qt"], capture_output=True, timeout=5)
                if r.returncode == 0: killed = True
            except: pass
            self._json({"ok": True, "killed": killed})
        else:
            self.send_error(404)

    def _json(self, data):
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())

def main():
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("127.0.0.1", PORT), Handler) as httpd:
        print(f"本地图像实验室 → http://127.0.0.1:{PORT}")
        httpd.serve_forever()

if __name__ == "__main__":
    main()
