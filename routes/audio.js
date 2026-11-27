// routes/audio.js
const express = require('express');
const router = express.Router();
const multer = require('multer');
const auth = require('../middleware/auth');
const { transcribeAudio, evaluateFeynmanAttempt } = require('../controllers/baiduAiController');
const { transcribeAudioLocal } = require('../controllers/whisperController');

// 上传限制：内存存储必须设上限，否则一个大文件就能把进程内存打爆
// 单文件 ≤ 15MB；只放行常见音频类型（浏览器录音一般是 webm/ogg/wav/mp4）
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ok =
      /^audio\//.test(file.mimetype) ||
      /^video\/(webm|ogg|mp4)$/.test(file.mimetype) || // MediaRecorder 有时报 video/webm
      file.mimetype === 'application/octet-stream'; // 部分客户端不带类型，交给后续转码校验
    if (!ok) {
      return cb(new Error('只支持音频文件上传'));
    }
    cb(null, true);
  },
});

// 包一层 multer：把超限/类型错误转成 400 JSON，而不是掉进全局 500
const handleAudioUpload = (req, res, next) => {
  upload.single('audio')(req, res, (err) => {
    if (err) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? '音频文件过大，请控制在 15MB 以内'
          : err.message || '音频上传失败';
      return res.status(400).json({ msg });
    }
    next();
  });
};

// POST /api/audio/transcribe  上传音频并语音识别（云端，默认链路保持原样）
router.post('/transcribe', auth, handleAudioUpload, transcribeAudio);

// POST /api/audio/transcribe-local  第 7.5 次课：自部署 Whisper 本地转录（opt-in）
router.post('/transcribe-local', auth, handleAudioUpload, transcribeAudioLocal);

// 👇 新增：POST /api/audio/evaluate  大模型润色 + 评价打分
router.post('/evaluate', auth, evaluateFeynmanAttempt);

module.exports = router;
