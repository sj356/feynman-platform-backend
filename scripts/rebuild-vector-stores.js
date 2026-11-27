// scripts/rebuild-vector-stores.js
// 一次性迁移脚本：把「全局共享向量库」迁移为「按用户隔离」的向量库。
// 做法：按数据库里现存知识点分组，逐个用户重建 vector_store/<userId>/；
//       旧的全局库文件挪进 vector_store/_legacy_backup/ 归档（不删除，可回溯）。
// 用法：node scripts/rebuild-vector-stores.js
require('dotenv').config();
const path = require('path');
const fs = require('fs/promises');
const dns = require('dns');
const mongoose = require('mongoose');

// 与 index.js 相同的 DNS 兜底（部分 Windows 环境 SRV 解析失败）
try {
  dns.setServers(['223.5.5.5', '114.114.114.114']);
} catch { /* 忽略 */ }

const KnowledgePoint = require('../models/KnowledgePoint');
const { rebuildIndexForKnowledgePoints } = require('../services/vectorStoreService');

const ROOT = path.join(__dirname, '../vector_store');

(async () => {
  if (!process.env.MONGO_URI) {
    console.error('缺少 MONGO_URI，请检查 .env');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 30000 });
  console.log('数据库已连接');

  // 1. 归档旧的全局库文件（只挪根目录下的散文件，不动用户子目录）
  const backupDir = path.join(ROOT, '_legacy_backup');
  try {
    const entries = await fs.readdir(ROOT, { withFileTypes: true });
    const legacyFiles = entries.filter((e) => e.isFile());
    if (legacyFiles.length > 0) {
      await fs.mkdir(backupDir, { recursive: true });
      for (const f of legacyFiles) {
        await fs.rename(path.join(ROOT, f.name), path.join(backupDir, f.name));
      }
      console.log(`旧全局库 ${legacyFiles.length} 个文件已归档到 _legacy_backup/`);
    }
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }

  // 2. 按用户分组重建
  const kps = await KnowledgePoint.find({}).select('_id user title content');
  const byUser = new Map();
  for (const kp of kps) {
    if (!kp.user) continue;
    const uid = kp.user.toString();
    if (!byUser.has(uid)) byUser.set(uid, []);
    byUser.get(uid).push(kp);
  }
  console.log(`共 ${kps.length} 条知识点，分属 ${byUser.size} 个用户`);

  for (const [uid, list] of byUser) {
    console.log(`重建用户 ${uid}（${list.length} 条）...`);
    await rebuildIndexForKnowledgePoints(list, uid);
  }

  await mongoose.disconnect();
  console.log('迁移完成');
  process.exit(0);
})().catch((err) => {
  console.error('迁移失败：', err.message);
  process.exit(1);
});
