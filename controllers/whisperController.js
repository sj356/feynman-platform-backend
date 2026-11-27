// controllers/whisperController.js —— 第 7.5 次课（进阶）：调用自部署 Whisper 本地服务
// opt-in 能力：仅 /api/audio/transcribe-local 使用；云端 transcribeAudio 保持原样不受影响。
// Node 22 自带 fetch / FormData / Blob，无需新增依赖。
const WHISPER_URL = process.env.WHISPER_API_URL || 'http://127.0.0.1:5001/transcribe';

exports.transcribeAudioLocal = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ msg: 'No audio file uploaded.' });
  }

  try {
    const form = new FormData();
    form.append(
      'audio',
      new Blob([req.file.buffer], { type: req.file.mimetype || 'audio/wav' }),
      'audio.wav'
    );

    const response = await fetch(WHISPER_URL, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(120000), // CPU 推理慢，放宽到 2 分钟
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.error('本地 Whisper 返回错误:', response.status, detail);
      return res.status(502).json({ msg: '本地 Whisper 服务转录失败，请稍后再试或切回云端引擎。' });
    }

    const data = await response.json();
    if (data.error) {
      return res.status(502).json({ msg: `本地 Whisper 服务错误：${data.error}` });
    }
    return res.json({ result: data.result || '' });
  } catch (error) {
    console.error('Error calling local Whisper API:', error.message);
    return res.status(502).json({
      msg: '本地 Whisper 服务不可用：请先启动 feynman-platform-whisper-api（端口 5001），或切回云端引擎。',
    });
  }
};
