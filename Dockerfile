# 后端 Dockerfile —— 费曼学习平台 Node.js / Express 服务
# 使用 Debian slim 基础镜像（glibc），避免 hnswlib-node 等原生模块在 alpine 上编译失败
FROM node:20-bookworm-slim

# 容器内工作目录
WORKDIR /app

# 先拷贝依赖清单，利用 Docker 层缓存：依赖未变时不重装
COPY package*.json ./

# 安装生产依赖（lock 文件存在时优先按 lock 安装）
RUN npm ci --omit=dev || npm install --omit=dev

# 拷贝后端业务代码（.dockerignore 已排除 node_modules、.env、vector_store）
COPY . .

# 后端服务端口
EXPOSE 3000

# 启动后端服务
CMD ["node", "index.js"]
