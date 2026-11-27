require('dotenv').config()
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const app = express();
// 端口优先读环境变量，未配置时回落到 3000
const PORT = process.env.PORT || 3000;

// 反向代理（Docker/nginx）后取真实客户端 IP，限流按用户来源计数才准确
app.set('trust proxy', 1);

// CORS：放行本机来源（localhost / 127.0.0.1 任意端口）、桌面端与无 Origin 请求
// Electron 以 file:// 加载打包产物时，浏览器发出的 Origin 头是字符串 "null"，
// 必须显式放行，否则桌面端所有 /api 请求会被浏览器按跨域拦截（能打开页面但登录失败）。
const isLocalOrigin = (origin) =>
  origin === 'null' || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
app.use(
  cors({
    origin: (origin, cb) => cb(null, !origin || isLocalOrigin(origin)),
  })
);
// 请求体上限放宽到 2mb：粘贴长篇 Markdown 笔记不再被默认 100kb 掐断（413）
app.use(express.json({ limit: '2mb' }));

// 兜底：部分 Windows 环境下 Node 会把 DNS 服务器误读为 127.0.0.1，
// 导致 MongoDB Atlas 的 SRV/TXT 记录解析失败（ESERVFAIL / ECONNREFUSED）。
// 这里显式指定稳定的公共 DNS，保证 Atlas 域名可解析，不改动其他业务逻辑。
const dns = require('dns');
try {
  const before = dns.getServers();
  dns.setServers(['223.5.5.5', '114.114.114.114']);
  console.log(`DNS 服务器：${before.join(',')} → ${dns.getServers().join(',')}`);
} catch (e) {
  console.warn('DNS 兜底设置跳过：', e.message);
}

// 连接数据库：从环境变量读取连接串（不再把账号密码写进代码）
const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) {
  console.error('❌ 缺少环境变量 MONGO_URI，请检查 backend/.env 是否已配置');
} else {
  mongoose
    .connect(MONGO_URI, {
      serverSelectionTimeoutMS: 30000,
      socketTimeoutMS: 45000,
    })
    .then(() => {
      console.log('✅ MongoDB connected successfully!');
    })
    .catch((err) => {
      console.log('❌ 数据库连接失败：', err.message);
    });
}

// 健康检查：部署/验收时用来确认后端是否存活（不需要登录）
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    uptime: Math.round(process.uptime()),
  });
});

app.get('/', (req,res)=>{
    res.send("Hello, Feynman Learner!")
})

// =========挂载路由=========
app.use('/api/users', require('./routes/users'));
app.use('/api/knowledge-points', require('./routes/knowledgePoints'));
app.use('/api/audio', require('./routes/audio'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/records', require('./routes/records'));
app.use('/api/notes', require('./routes/notes'));
app.use('/api/statistics', require('./routes/statistics'));
app.use('/api/graph', require('./routes/graph'));

// 获取当前登录用户信息：统一走 /api/users/info（routes/users.js），
// 原先这里的 /api/user 是重复实现且前端已不再调用，移除以免两套逻辑漂移。

// 404 兜底：未匹配到任何路由时返回 JSON（而不是 Express 默认的 HTML 页）
app.use((req, res) => {
  res.status(404).json({ msg: '接口不存在', path: req.originalUrl });
});

// 统一错误处理：任何未捕获异常都返回 JSON，避免把堆栈抛到前端
// （Express 5 会自动把 async 路由的 reject 传给这里）
app.use((err, req, res, next) => {
  console.error('未处理的服务端错误：', err);
  if (res.headersSent) return next(err);
  res.status(500).json({ msg: '服务器内部错误', error: err.message });
});

app.listen(PORT, ()=>{
    console.log(`Feynman Platform backend is running at http://localhost:${PORT}`)
})
