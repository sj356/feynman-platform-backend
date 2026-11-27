// routes/knowledgePoints.js
const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const auth = require('../middleware/auth');
const KnowledgePoint = require('../models/KnowledgePoint');
const StudyRecord = require('../models/StudyRecord');
// 【新增】引入 RAG 向量索引服务
const {
  addKnowledgePointToStore,
  rebuildIndexForKnowledgePoints,
} = require('../services/vectorStoreService');

//1. 创建知识点 POST /api/knowledge-points
router.post('/', auth, async (req, res) => {
  try {
    const { title, content } = req.body;
    const kp = new KnowledgePoint({
      title,
      content,
      user: req.user.id, // 从中间件拿到当前登录用户ID
    });
    const result = await kp.save();

    // 【新增】异步写入向量库，不 await、不阻塞接口返回；索引失败也不影响建知识点
    addKnowledgePointToStore(result);

    res.json(result);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server Error' });
  }
});

//2. 获取当前用户知识点 GET /api/knowledge-points
// 可选分页参数：?page=1&limit=50（不传则返回全部，兼容图谱/宇宙页等需要全量的调用方）
router.get('/', auth, async (req, res) => {
  try {
    let query = KnowledgePoint.find({ user: req.user.id }).sort({ createdAt: -1 });
    const limit = parseInt(req.query.limit, 10);
    const page = parseInt(req.query.page, 10);
    if (Number.isFinite(limit) && limit > 0) {
      const safeLimit = Math.min(limit, 200); // 单页上限，防止一次拉爆
      const safePage = Number.isFinite(page) && page > 0 ? page : 1;
      query = query.skip((safePage - 1) * safeLimit).limit(safeLimit);
    }
    const list = await query;
    res.json(list);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server Error' });
  }
});

// 2.1 今日待复习：扫描当前用户全部知识点，不受首页分页限制
// GET /api/knowledge-points/review-queue
router.get('/review-queue', auth, async (req, res) => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user.id);
    const kps = await KnowledgePoint.find({ user: userId })
      .select('title status reviewList createdAt')
      .sort({ createdAt: -1 })
      .lean();

    const wrongAgg = await StudyRecord.aggregate([
      {
        $match: {
          user: userId,
          kp: { $ne: null },
          isCorrect: false,
        },
      },
      {
        $group: {
          _id: '$kp',
          wrongCount: { $sum: 1 },
          lastWrongAt: { $max: '$createdAt' },
        },
      },
    ]);

    const wrongMap = new Map(
      wrongAgg.map((item) => [item._id.toString(), item])
    );

    const queue = kps
      .map((kp) => {
        const wrong = wrongMap.get(kp._id.toString());
        return {
          _id: kp._id,
          title: kp.title,
          status: kp.status,
          reviewList: !!kp.reviewList,
          hasWrong: !!wrong,
          wrongCount: wrong?.wrongCount || 0,
          lastWrongAt: wrong?.lastWrongAt || null,
        };
      })
      .filter((kp) => kp.reviewList || kp.hasWrong);

    res.json(queue);
  } catch (err) {
    console.error('获取待复习队列失败:', err.message);
    res.status(500).json({ msg: 'Server Error' });
  }
});

//3. 获取单个知识点详情 GET /api/knowledge-points/:id
router.get('/:id', auth, async (req, res) => {
  try {
    const kp = await KnowledgePoint.findById(req.params.id);
    if (!kp) {
      return res.status(404).json({ msg: 'Knowledge point not found' });
    }
    // 校验：只能查看自己的知识点（403=已登录但无权，区别于 401=未登录/token失效，
    // 避免前端 axios 拦截器把越权当成登录失效而强制登出）
    if (kp.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: '无权访问该知识点' });
    }
    res.json(kp);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server Error' });
  }
});

//4. 更新知识点 PUT /api/knowledge-points/:id
router.put('/:id', auth, async (req, res) => {
  try {
    // 先查出更新前的对象，便于对比 content 是否真的变了
    const oldKp = await KnowledgePoint.findById(req.params.id);
    if (!oldKp) {
      return res.status(404).json({ msg: 'Knowledge point not found' });
    }
    if (oldKp.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: '无权修改该知识点' });
    }

    const { title, content, status, reviewList } = req.body;
    const updatedKp = await KnowledgePoint.findByIdAndUpdate(
      req.params.id,
      { $set: { title, content, status, reviewList } },
      { new: true }
    );

    // 【新增】只有内容真正变化时才重新向量化，避免无谓调用 Embedding
    if (updatedKp.content !== oldKp.content) {
      addKnowledgePointToStore(updatedKp);
    }

    res.json(updatedKp);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server Error' });
  }
});

//5. 删除知识点 DELETE /api/knowledge-points/:id
router.delete('/:id', auth, async (req, res) => {
  try {
    let kp = await KnowledgePoint.findById(req.params.id);
    if (!kp) {
      return res.status(404).json({ msg: 'Knowledge point not found' });
    }
    if (kp.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: '无权删除该知识点' });
    }
    await KnowledgePoint.findByIdAndDelete(req.params.id);

    // 【新增】删除后按该用户现存知识点重建其向量库，清掉被删知识点的旧向量（异步，不阻塞响应）
    const remaining = await KnowledgePoint.find({ user: req.user.id }).select('_id title content');
    rebuildIndexForKnowledgePoints(remaining, req.user.id);

    res.json({ msg: 'Knowledge point removed' });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server Error' });
  }
});

module.exports = router;
