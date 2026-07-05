// 半人马本地图片工作台 — 前端逻辑
const API = 'http://127.0.0.1:8619';
let genTimer = null, pollTimer = null;

const $ = (id) => document.getElementById(id);

// ── Tab switching ──
document.querySelectorAll('.tab').forEach(t => {
  t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
    t.classList.add('active');
    const tab = t.dataset.tab;
    ['gen','services','gallery'].forEach(k => $(`tab-${k}`).classList.toggle('hidden', k !== tab));
    if (tab === 'gallery') loadGallery();
    if (tab === 'services') refreshSvc();
  });
});

// ── Status polling ──
async function refreshStatus() {
  try {
    const r = await fetch(`${API}/api/status`);
    const d = await r.json();
    setDot('dot-comfy', d.comfyui);
    setDot('dot-ot', d.onetrainer);
    const cs = $('svc-comfy-status'), os = $('svc-ot-status');
    if (cs) cs.textContent = d.comfyui ? '运行中' : '已停止';
    if (os) os.textContent = d.onetrainer ? '运行中' : '已停止';
  } catch (e) {}
}
function setDot(id, on) { const el = $(id); if (el) el.className = 'svc-dot' + (on ? ' on' : ''); }
function refreshSvc() { refreshStatus(); }
setInterval(refreshStatus, 10000);
refreshStatus();

// ── Gen controls ──
$('g-steps').oninput = () => $('v-steps').textContent = $('g-steps').value;
$('g-cfg').oninput = () => $('v-cfg').textContent = $('g-cfg').value;

$('btn-gen').addEventListener('click', async () => {
  const btn = $('btn-gen');
  btn.disabled = true;
  $('btn-stop').classList.remove('hidden');
  $('gen-empty').classList.add('hidden');
  $('gen-result').classList.add('hidden');
  $('gen-progress').classList.remove('hidden');
  $('gen-bar').style.width = '0';
  $('gen-msg').textContent = '提交中…';
  const [w, h] = $('g-size').value.split('x').map(Number);
  try {
    const r = await fetch(`${API}/api/generate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: $('g-prompt').value, negative: $('g-negative').value,
        steps: +$('g-steps').value, cfg: +$('g-cfg').value, width: w, height: h })
    });
    const d = await r.json();
    if (d.error) { $('gen-msg').textContent = '错误: ' + d.error; resetGen(); return; }
    pollGen(d.prompt_id);
  } catch (e) { $('gen-msg').textContent = '请求失败'; resetGen(); }
});

function pollGen(pid) {
  genTimer = setInterval(async () => {
    try {
      const r = await fetch(`${API}/api/status/${pid}`);
      const d = await r.json();
      if (d.status === 'done') {
        clearInterval(genTimer);
        $('gen-msg').textContent = '✅ 完成';
        $('gen-bar').style.width = '100%';
        $('gen-progress').classList.add('hidden');
        $('gen-result').classList.remove('hidden');
        $('gen-img').src = `${API}/api/output/${encodeURIComponent(d.image)}`;
        $('gen-info').textContent = '点击图片查看大图';
        resetGen();
      } else if (d.status === 'running') {
        $('gen-msg').textContent = '生成中…';
        $('gen-bar').style.width = '70%';
      }
    } catch (e) {}
  }, 2000);
}

$('gen-img').addEventListener('click', () => {
  const src = $('gen-img').src;
  if (!src) return;
  const lb = document.createElement('div');
  lb.id = 'lightbox';
  lb.innerHTML = `<img src="${src}">`;
  lb.addEventListener('click', () => lb.remove());
  document.body.appendChild(lb);
});

$('btn-stop').addEventListener('click', () => {
  if (genTimer) clearInterval(genTimer);
  $('gen-msg').textContent = '已停止';
  resetGen();
});
function resetGen() { $('btn-gen').disabled = false; $('btn-stop').classList.add('hidden'); }

// ── Service controls ──
document.getElementById('btn-open-comfy').addEventListener('click', () => {
  if (window.electronAPI && window.electronAPI.openComfyUI) {
    window.electronAPI.openComfyUI();
  }
});

async function svcAction(svc, action) {
  if (svc === 'onetrainer') {
    if (action === 'launch' && window.electronAPI && window.electronAPI.launchOneTrainer) {
      window.electronAPI.launchOneTrainer();
    } else if (action === 'stop' && window.electronAPI && window.electronAPI.stopOneTrainer) {
      window.electronAPI.stopOneTrainer();
    }
    setTimeout(refreshStatus, 2000);
    return;
  }
  await fetch(`${API}/api/${svc}/${action}`, { method: 'POST' });
  setTimeout(refreshStatus, 2000);
}

// ── Gallery ──
async function loadGallery() {
  try {
    const r = await fetch(`${API}/api/gallery`);
    const imgs = await r.json();
    let html = '';
    if (imgs.length === 0) html = '<p class="loading">暂无生成记录</p>';
    else imgs.forEach(f => {
      html += `<div class="gallery-item">
        <input type="checkbox" class="gallery-check" value="${f}" onchange="onCheckChange()">
        <img src="${API}/api/output/${encodeURIComponent(f)}" title="${f}" onclick="viewImage('${API}/api/output/${encodeURIComponent(f)}')" loading="lazy">
        <button class="gallery-del-btn" onclick="deleteImage('${f}')" title="删除">✕</button>
      </div>`;
    });
    $('gallery-grid').innerHTML = html;
    $('gallery-check-all').checked = false;
    $('btn-delete-selected').disabled = true;
  } catch (e) { $('gallery-grid').innerHTML = '<p class="loading">加载失败</p>'; }
}

function onCheckChange() {
  const boxes = document.querySelectorAll('.gallery-check');
  const checked = document.querySelectorAll('.gallery-check:checked');
  $('gallery-check-all').checked = checked.length === boxes.length && boxes.length > 0;
  $('btn-delete-selected').disabled = checked.length === 0;
}

function toggleAllImages(checked) {
  document.querySelectorAll('.gallery-check').forEach(b => { b.checked = checked; });
  onCheckChange();
}

async function deleteImage(filename) {
  if (!confirm(`确定删除 ${filename}？`)) return;
  await fetch(`${API}/api/gallery/delete`, {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({filename})
  });
  loadGallery();
}

async function deleteSelected() {
  const checked = [...document.querySelectorAll('.gallery-check:checked')].map(b => b.value);
  if (!checked.length) return;
  if (!confirm(`确定删除 ${checked.length} 张图片？`)) return;
  await fetch(`${API}/api/gallery/delete`, {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({filenames: checked})
  });
  loadGallery();
}

function viewImage(src) {
  const lb = document.createElement('div');
  lb.id = 'lightbox';
  lb.innerHTML = `<img src="${src}">`;
  lb.addEventListener('click', () => lb.remove());
  document.body.appendChild(lb);
}
