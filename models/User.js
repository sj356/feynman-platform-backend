const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
    username: {
        type: String,
        required: true,
        unique: true
    },
    email: {
        type: String,
        required: true,
        unique: true
    },
    password: {
        type: String,
        required: true
    },
    // 记录最近一次改密时间：早于该时间的 JWT 会被判定失效，强制重新登录
    passwordChangedAt: {
        type: Date
    },
    // 密码版本号：改密后自增，登录 token 里携带；版本不一致的旧 token 立即失效
    passwordVersion: {
        type: Number,
        default: 0
    }
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);