// routes/ai.js
const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');

// 内存限流：同一用户每分钟最多 60 次 AI 调用。
// - 放在 auth 之后，按 userId 计数（此前按 IP 计数，Docker 部署后所有人共用代理 IP 会互相误伤）
// - 上限 60：综合测评逐题串行出题（题量=知识点数），20/分钟会在大卷中途 429
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX = 60;
const rateBuckets = new Map();
function aiRateLimit(req, res, next) {
  const key = req.user?.id || req.ip || 'unknown';
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return next();
  }
  bucket.count += 1;
  if (bucket.count > RATE_MAX) {
    return res.status(429).json({ msg: 'AI 请求过于频繁，请稍等一分钟再试' });
  }
  return next();
}
// 定期回收过期桶，避免长期运行时 Map 只增不减（unref 不阻止进程退出）
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateBuckets) {
    if (now > bucket.resetAt) rateBuckets.delete(key);
  }
}, RATE_WINDOW_MS).unref();

const {
  generateQuestion,
  gradeAnswer,
  breakdownTopics,
  chatTutor,
  explainWrong,
  generateNote,
  answerWithRAG,
  answerWithRAGStream,
} = require('../controllers/baiduAiController');

// POST /api/ai/generate-question  AI 出题
router.post('/generate-question', auth, aiRateLimit, generateQuestion);

// POST /api/ai/grade-answer  AI 评判简答（挑战任务）
router.post('/grade-answer', auth, aiRateLimit, gradeAnswer);

// POST /api/ai/breakdown  AI 把大主题拆成子知识点
router.post('/breakdown', auth, aiRateLimit, breakdownTopics);

// POST /api/ai/chat  知识点助教多轮问答
router.post('/chat', auth, aiRateLimit, chatTutor);

// POST /api/ai/explain-wrong  错题 AI 讲解
router.post('/explain-wrong', auth, aiRateLimit, explainWrong);

// POST /api/ai/note  AI 生成结构化学习笔记
router.post('/note', auth, aiRateLimit, generateNote);

// POST /api/ai/rag-qa  基于私有知识库的 RAG 问答
router.post('/rag-qa', auth, aiRateLimit, answerWithRAG);

// POST /api/ai/rag-qa-stream  基于私有知识库的 RAG 流式问答（SSE）
router.post('/rag-qa-stream', auth, aiRateLimit, answerWithRAGStream);

module.exports = router;
