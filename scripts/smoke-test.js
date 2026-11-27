// scripts/smoke-test.js
// 后端冒烟测试：不依赖账号密码，只验证「服务存活 / 健康检查 / 鉴权拦截 / 404 兜底」四条基础链路。
// 用法：node scripts/smoke-test.js   （需先启动后端）
const BASE = process.env.SMOKE_BASE || 'http://127.0.0.1:3000';

let failed = 0;

async function check(name, fn) {
  try {
    await fn();
    console.log(`✅ ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`❌ ${name}：${err.message}`);
  }
}

(async () => {
  await check('根路径可访问', async () => {
    const res = await fetch(`${BASE}/`);
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (!text.includes('Feynman')) throw new Error('返回内容异常');
  });

  await check('健康检查返回 ok', async () => {
    const res = await fetch(`${BASE}/api/health`);
    const body = await res.json();
    if (res.status !== 200 || body.status !== 'ok') {
      throw new Error(`HTTP ${res.status} ${JSON.stringify(body)}`);
    }
    if (body.db !== 'connected') {
      console.log('   ⚠️ 健康检查通过，但数据库未连接，请检查 MONGO_URI');
    }
  });

  await check('受保护接口无 token 返回 401', async () => {
    const res = await fetch(`${BASE}/api/knowledge-points`);
    if (res.status !== 401) throw new Error(`期望 401，实际 ${res.status}`);
  });

  await check('未知接口返回 404 JSON', async () => {
    const res = await fetch(`${BASE}/api/__not_exist__`);
    if (res.status !== 404) throw new Error(`期望 404，实际 ${res.status}`);
    const body = await res.json().catch(() => null);
    if (!body || !body.msg) throw new Error('404 未返回 JSON');
  });

  console.log(failed ? `\n❌ ${failed} 项失败` : '\n✅ 全部通过');
  process.exit(failed ? 1 : 0);
})();
