// models/Note.js
// AI 学习笔记历史：按用户保存生成结果，供笔记页历史列表回看
const mongoose = require('mongoose');

const NoteSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    kp: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'KnowledgePoint',
      default: null,
    },
    kpTitle: {
      type: String,
      required: true,
      trim: true,
    },
    content: {
      type: String,
      required: true,
    },
  },
  { timestamps: true }
);

// 历史列表查询：同一用户按时间倒序
NoteSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('Note', NoteSchema);
