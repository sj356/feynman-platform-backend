// routes/notes.js
// AI 学习笔记历史：创建 / 分页列表 / 查看详情 / 删除（均按当前用户隔离）
const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const auth = require('../middleware/auth');
const Note = require('../models/Note');

function toMeta(doc) {
  const text = doc.content || '';
  const plain = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~[\]()!-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    _id: doc._id,
    kpId: doc.kp ? String(doc.kp) : null,
    kpTitle: doc.kpTitle,
    excerpt: plain.slice(0, 130),
    wordCount: text.replace(/\s/g, '').length,
    createdAt: doc.createdAt,
  };
}

// 1. 创建一条 AI 笔记历史 POST /api/notes
router.post('/', auth, async (req, res) => {
  try {
    const { kpId, kpTitle, content } = req.body;
    if (!content || !String(content).trim()) {
      return res.status(400).json({ msg: '笔记内容不能为空' });
    }
    if (String(content).length > 200000) {
      return res.status(400).json({ msg: '笔记内容过长' });
    }
    if (kpId && !mongoose.isValidObjectId(kpId)) {
      return res.status(400).json({ msg: '知识点 ID 不合法' });
    }

    const note = await Note.create({
      user: req.user.id,
      kp: kpId || null,
      kpTitle: String(kpTitle || '未命名知识点').trim().slice(0, 120) || '未命名知识点',
      content: String(content),
    });
    res.status(201).json(toMeta(note));
  } catch (err) {
    console.error('创建笔记历史失败:', err.message);
    res.status(500).json({ msg: '创建笔记历史失败' });
  }
});

// 2. 分页获取历史列表 GET /api/notes?page=1&limit=10
router.get('/', auth, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));

    const [items, total] = await Promise.all([
      Note.find({ user: req.user.id })
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Note.countDocuments({ user: req.user.id }),
    ]);

    res.json({
      items: items.map(toMeta),
      total,
      page,
      limit,
      hasMore: page * limit < total,
    });
  } catch (err) {
    console.error('获取笔记历史失败:', err.message);
    res.status(500).json({ msg: '获取笔记历史失败' });
  }
});

// 3. 查看单条历史详情（含完整 Markdown） GET /api/notes/:id
router.get('/:id', auth, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ msg: '笔记 ID 不合法' });
    }
    const note = await Note.findOne({ _id: req.params.id, user: req.user.id });
    if (!note) return res.status(404).json({ msg: '笔记不存在或无权访问' });

    res.json({
      _id: note._id,
      kpId: note.kp ? String(note.kp) : null,
      kpTitle: note.kpTitle,
      content: note.content,
      createdAt: note.createdAt,
    });
  } catch (err) {
    console.error('获取笔记详情失败:', err.message);
    res.status(500).json({ msg: '获取笔记详情失败' });
  }
});

// 4. 删除一条历史 DELETE /api/notes/:id
router.delete('/:id', auth, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ msg: '笔记 ID 不合法' });
    }
    const note = await Note.findOneAndDelete({ _id: req.params.id, user: req.user.id });
    if (!note) return res.status(404).json({ msg: '笔记不存在或无权访问' });
    res.json({ msg: '已删除', _id: req.params.id });
  } catch (err) {
    console.error('删除笔记历史失败:', err.message);
    res.status(500).json({ msg: '删除笔记历史失败' });
  }
});

module.exports = router;
