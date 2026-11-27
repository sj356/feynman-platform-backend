const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const authMiddleware = require('../middleware/auth');

// 用户注册接口【新增邮箱格式校验】
router.post('/register', async (req,res)=>{
    try {
        const {username, email, password} = req.body;
        // 邮箱正则校验
        const emailReg = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if(!emailReg.test(email)){
            return res.status(400).json({msg:"邮箱格式不正确！必须包含@和域名，例如 xxx@test.com"})
        }
        // 密码基本强度校验（防止空密码/过短密码入库）
        if(typeof password !== 'string' || password.trim().length < 6){
            return res.status(400).json({msg:"密码至少 6 位，请不要使用空格开头或为空"})
        }
        // 1. 检查用户名或邮箱是否已存在
        const existUser = await User.findOne({$or:[{email},{username}]});
        if(existUser){
            return res.status(400).json({msg:"用户名或邮箱已存在"})
        }
        // 2. 密码加密（bcrypt自动加盐，存进库的是密文）
        const hashedPassword = await bcrypt.hash(password, 10);
        // 3. 存入数据库
        const newUser = new User({username, email, password: hashedPassword});
        await newUser.save();
        res.status(201).json({msg:"注册成功"})
    } catch (e) {
        res.status(500).json({msg:"服务器错误", error:e.message})
    }
})

// 用户登录接口
router.post('/login', async (req,res)=>{
    try {
        const {username, password} = req.body;
        // 1. 查找用户
        const user = await User.findOne({username});
        if(!user){
            return res.status(400).json({msg:"用户不存在"})
        }
        // 2. 比对密码（明文 vs 库里的密文）
        const isMatch = await bcrypt.compare(password, user.password);
        if(!isMatch){
            return res.status(400).json({msg:"密码错误"})
        }
        // 3. 签发JWT令牌（7天有效）
        const token = jwt.sign(
            { id: user._id, username: user.username, pv: user.passwordVersion || 0 },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );
        res.json({ msg:"登录成功", token, user:{ username: user.username, email: user.email } })
    } catch (e) {
        res.status(500).json({msg:"服务器错误", error:e.message})
    }
})

// ✅ 新增 获取用户信息接口
router.get('/info', authMiddleware, async (req, res)=>{
  try {
    const user = await User.findById(req.user.id).select('-password -passwordChangedAt -passwordVersion');
    res.json(user);
  } catch (err) {
    console.log(err)
    res.status(401).json({msg: "token无效"});
  }
})

// ✅ 新增 修改当前用户资料接口（只允许改用户名和邮箱）
router.put('/info', authMiddleware, async (req, res) => {
  try {
    const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
    const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';

    if (!username || username.length > 30) {
      return res.status(400).json({ msg: '用户名需为 1-30 个字符' });
    }
    const emailReg = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailReg.test(email)) {
      return res.status(400).json({ msg: '邮箱格式不正确' });
    }

    // 排除当前用户自身，检查用户名 / 邮箱是否被占用
    const conflict = await User.findOne({
      _id: { $ne: req.user.id },
      $or: [{ username }, { email }],
    }).select('username email');

    if (conflict) {
      if (conflict.username === username) {
        return res.status(400).json({ msg: '该用户名已被占用' });
      }
      if (conflict.email === email) {
        return res.status(400).json({ msg: '该邮箱已被占用' });
      }
      return res.status(400).json({ msg: '用户名或邮箱已被占用' });
    }

    const user = await User.findByIdAndUpdate(
      req.user.id,
      { username, email },
      { returnDocument: 'after', runValidators: true }
    ).select('-password -passwordChangedAt -passwordVersion');

    if (!user) {
      return res.status(404).json({ msg: '用户不存在' });
    }

    res.json(user);
  } catch (err) {
    console.error(err);
    if (err && err.code === 11000) {
      return res.status(400).json({ msg: '用户名或邮箱已被占用' });
    }
    res.status(500).json({ msg: '保存失败，请稍后重试' });
  }
})

// 修改当前用户密码：校验旧密码，并让所有旧 token 失效
router.put('/password', authMiddleware, async (req, res) => {
  try {
    const currentPassword = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';

    if (!currentPassword) {
      return res.status(400).json({ msg: '请输入当前密码' });
    }
    if (newPassword.length < 6 || newPassword.length > 72) {
      return res.status(400).json({ msg: '新密码需为 6-72 个字符' });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({ msg: '新密码不能与当前密码相同' });
    }

    const user = await User.findById(req.user.id).select('password passwordVersion');
    if (!user) {
      return res.status(404).json({ msg: '用户不存在' });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ msg: '当前密码不正确' });
    }

    const isSamePassword = await bcrypt.compare(newPassword, user.password);
    if (isSamePassword) {
      return res.status(400).json({ msg: '新密码不能与当前密码相同' });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    user.passwordChangedAt = new Date();
    user.passwordVersion = (user.passwordVersion || 0) + 1;
    await user.save();

    res.json({ msg: '密码修改成功，请重新登录' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: '密码修改失败，请稍后重试' });
  }
})

module.exports = router;
