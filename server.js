/**
 * 校园广播站点歌系统 - 纯 Node.js 实现（无需 npm 安装）
 * 启动：node server.js
 * 前台：http://localhost:3000
 * 后台：http://localhost:3000/admin
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = 3000;
const DATA_DIR = path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');
const REQUESTS_FILE = path.join(DATA_DIR, 'requests.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(REQUESTS_FILE)) fs.writeFileSync(REQUESTS_FILE, '[]');
if (!fs.existsSync(CONFIG_FILE)) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({
    isOpen: true,
    openTime: '08:00',
    closeTime: '22:00',
    allowWeekends: true,
    announcement: '欢迎点歌！我们会在午休和晚间广播时段尽量安排播放～',
    maxPerDay: 30
  }, null, 2));
}

function readJSON(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return file.includes('requests') ? [] : {}; }
}
function writeJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

function isWithinOpenTime(config) {
  // 总开关关闭
  if (!config.isOpen) return { ok: false, reason: '点歌通道已关闭' };
  // 强制开放：忽略时间段和周末限制
  if (config.forceOpen) return { ok: true };
  const now = new Date();
  const day = now.getDay();
  if (!config.allowWeekends && (day === 0 || day === 6)) {
    return { ok: false, reason: '周末暂不开放点歌' };
  }
  const [oh, om] = (config.openTime || '00:00').split(':').map(Number);
  const [ch, cm] = (config.closeTime || '23:59').split(':').map(Number);
  const cur = now.getHours() * 60 + now.getMinutes();
  const openM = oh * 60 + om;
  const closeM = ch * 60 + cm;
  if (cur < openM || cur > closeM) {
    return { ok: false, reason: '当前不在开放时间（每日 ' + config.openTime + ' - ' + config.closeTime + '）' };
  }
  return { ok: true };
}

function getTodayCount(requests) {
  const today = new Date().toDateString();
  return requests.filter(r => new Date(r.time).toDateString() === today).length;
}

function sendJSON(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(body);
}

function sendFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css',
    '.js': 'application/javascript',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
  };
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => { data += chunk; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); }
      catch { resolve({}); }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  const url = new URL(req.url, 'http://localhost:' + PORT);
  const pathname = url.pathname;

  if (pathname === '/api/status' && req.method === 'GET') {
    const config = readJSON(CONFIG_FILE);
    const check = isWithinOpenTime(config);
    const requests = readJSON(REQUESTS_FILE);
    const todayCount = getTodayCount(requests);
    return sendJSON(res, 200, {
      isOpen: check.ok,
      reason: check.reason || null,
      openTime: config.openTime,
      closeTime: config.closeTime,
      allowWeekends: config.allowWeekends,
      announcement: config.announcement || '',
      todayCount,
      maxPerDay: config.maxPerDay || 30,
      remaining: Math.max(0, (config.maxPerDay || 30) - todayCount)
    });
  }

  if (pathname === '/api/request' && req.method === 'POST') {
    const config = readJSON(CONFIG_FILE);
    const check = isWithinOpenTime(config);
    if (!check.ok) return sendJSON(res, 403, { success: false, message: check.reason });

    const body = await parseBody(req);
    const { songName, artist, source, note, studentInfo } = body;
    if (!songName || !artist || !source) {
      return sendJSON(res, 400, { success: false, message: '请填写歌名、歌手和音源软件' });
    }

    const requests = readJSON(REQUESTS_FILE);
    if (getTodayCount(requests) >= (config.maxPerDay || 30)) {
      return sendJSON(res, 403, {
        success: false,
        message: '今日点歌已达上限（' + config.maxPerDay + ' 首），请明天再来～'
      });
    }

    const item = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      songName: String(songName).trim().slice(0, 50),
      artist: String(artist).trim().slice(0, 40),
      source: String(source).trim().slice(0, 30),
      note: note ? String(note).trim().slice(0, 120) : '',
      studentInfo: studentInfo ? String(studentInfo).trim().slice(0, 40) : '',
      time: Date.now(),
      status: 'pending',
      playedAt: null
    };
    requests.unshift(item);
    if (requests.length > 500) requests.length = 500;
    writeJSON(REQUESTS_FILE, requests);
    return sendJSON(res, 200, { success: true, message: '点歌成功！我们会尽快安排', id: item.id });
  }

  if (pathname === '/api/requests' && req.method === 'GET') {
    const requests = readJSON(REQUESTS_FILE);
    const publicList = requests.slice(0, 30).map(r => ({
      id: r.id, songName: r.songName, artist: r.artist,
      source: r.source, note: r.note, time: r.time, status: r.status
    }));
    return sendJSON(res, 200, publicList);
  }

  if (pathname === '/api/admin/requests' && req.method === 'GET') {
    return sendJSON(res, 200, readJSON(REQUESTS_FILE));
  }

  if (pathname.startsWith('/api/admin/requests/') && req.method === 'PATCH') {
    const id = pathname.split('/').pop();
    const body = await parseBody(req);
    const { status } = body;
    if (!['pending', 'played', 'rejected'].includes(status)) {
      return sendJSON(res, 400, { success: false, message: '无效状态' });
    }
    const requests = readJSON(REQUESTS_FILE);
    const idx = requests.findIndex(r => r.id === id);
    if (idx === -1) return sendJSON(res, 404, { success: false, message: '未找到该点歌' });
    requests[idx].status = status;
    if (status === 'played') requests[idx].playedAt = Date.now();
    writeJSON(REQUESTS_FILE, requests);
    return sendJSON(res, 200, { success: true, item: requests[idx] });
  }

  if (pathname.startsWith('/api/admin/requests/') && req.method === 'DELETE') {
    const id = pathname.split('/').pop();
    let requests = readJSON(REQUESTS_FILE);
    const before = requests.length;
    requests = requests.filter(r => r.id !== id);
    writeJSON(REQUESTS_FILE, requests);
    return sendJSON(res, 200, { success: true, deleted: before - requests.length });
  }

  if (pathname === '/api/admin/requests' && req.method === 'DELETE') {
    writeJSON(REQUESTS_FILE, []);
    return sendJSON(res, 200, { success: true, message: '已清空全部点歌记录' });
  }

  if (pathname === '/api/admin/config' && req.method === 'GET') {
    return sendJSON(res, 200, readJSON(CONFIG_FILE));
  }

  if (pathname === '/api/admin/config' && req.method === 'POST') {
    const current = readJSON(CONFIG_FILE);
    const body = await parseBody(req);
    const allowed = ['isOpen', 'forceOpen', 'openTime', 'closeTime', 'allowWeekends', 'announcement', 'maxPerDay'];
    const next = Object.assign({}, current);
    allowed.forEach(k => { if (body[k] !== undefined) next[k] = body[k]; });
    if (next.openTime && !/^\d{1,2}:\d{2}$/.test(next.openTime)) {
      return sendJSON(res, 400, { success: false, message: '开放时间格式错误，请用 HH:MM' });
    }
    if (next.closeTime && !/^\d{1,2}:\d{2}$/.test(next.closeTime)) {
      return sendJSON(res, 400, { success: false, message: '关闭时间格式错误，请用 HH:MM' });
    }
    writeJSON(CONFIG_FILE, next);
    return sendJSON(res, 200, { success: true, config: next });
  }

  let filePath;
  if (pathname === '/' || pathname === '/index.html') {
    filePath = path.join(PUBLIC_DIR, 'index.html');
  } else if (pathname === '/admin' || pathname === '/admin.html') {
    filePath = path.join(PUBLIC_DIR, 'admin.html');
  } else {
    filePath = path.join(PUBLIC_DIR, pathname);
  }

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  sendFile(res, filePath);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('📻 校园广播站点歌系统已启动');
  console.log('   前台点歌： http://localhost:' + PORT);
  console.log('   管理后台： http://localhost:' + PORT + '/admin');
  console.log('   按 Ctrl+C 停止');
  console.log('');
});
