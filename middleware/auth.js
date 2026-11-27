const jwt = require('jsonwebtoken');
const User = require('../models/User');

module.exports = async function(req, res, next) {
  // 从 Authorization 请求头拿token，格式 Bearer xxxxx
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ msg: 'No token, authorization denied' });
  }
  const token = authHeader.split(' ')[1];
  try {
    // 校验token密钥
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // 密码修改后，token 中的密码版本号会与账号不一致，旧 token 全部失效
    const user = await User.findById(decoded.id).select('passwordVersion');
    if (!user) {
      return res.status(401).json({ msg: '用户不存在，请重新登录' });
    }
    if ((decoded.pv || 0) !== (user.passwordVersion || 0)) {
      return res.status(401).json({ msg: '密码已修改，请重新登录' });
    }

    // 把用户id挂载到req对象，后续接口直接使用 req.user.id
    req.user = decoded;
    next(); //放行，进入接口处理函数
  } catch (err) {
    return res.status(401).json({ msg: 'Token is not valid' });
  }
};
