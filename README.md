# 🐱 邦戈猫联机版 (Bongo Cat Multiplayer)

一个基于 Electron 开发的桌面邦戈猫应用，支持双人联机互动的可爱猫猫桌面伴侣。

## 特性

- **桌面悬浮显示** - 始终置顶，不干扰正常工作
- **全局键盘监听** - 实时响应键盘敲击，播放动画效果
- **鼠标交互** - 点击触发特殊动画和计数
- **双人联机** - 与朋友实时同步动作，共享桌面互动
- **自定义设置** - 可调节大小、透明度、位置
- **数据统计** - 本地缓存 + 云端同步用户数据
- **隐私保护** - 仅监听按键事件，不记录具体内容

## 快速开始

### 环境要求

- Node.js 16.0 或更高版本
- npm 或 yarn 包管理器
- macOS 需要辅助功能权限（用于全局键盘监听）

### 安装步骤

1. **克隆项目**
```bash
git clone https://github.com/your-username/fake_bongocat.git
cd fake_bongocat
```

2. **安装依赖**
```bash
npm install
```

3. **启动应用**
```bash
npm start
```

4. **macOS 权限设置**
   - 首次启动时会提示需要辅助功能权限
   - 前往 系统偏好设置 > 安全性与隐私 > 辅助功能
   - 添加并勾选邦戈猫应用

## 使用指南

### 说明文档
1. [项目介绍](./docs/项目介绍.md)
2. [需求文件](./docs/需求文件.md)
3. [服务器配置](./docs/腾讯云服务器配置.md)


### 基础操作

- **键盘敲击**: 任何键盘按键都会触发猫猫的敲击动画
- **鼠标点击**: 点击猫猫会触发点击动画和计数增加
- **右键菜单**: 右键点击猫猫打开功能菜单
- **拖拽移动**: 按住猫猫可以拖拽到桌面任意位置

### 功能菜单

右键点击猫猫可以访问以下功能：

- **尺寸设置**: 迷你 (100x100) / 正常 (200x200) / 大号 (300x300)
- **透明度调节**: 0.1 - 1.0 范围内调整
- **置顶设置**: 开启/关闭始终置顶
- **联机功能**: 连接服务器进行双人互动
- **调试信息**: 查看应用状态和日志

### 联机功能

#### 服务器部署

1. **进入服务器目录**
```bash
cd server
npm install
```

2. **启动服务器**
```bash
npm start
# 或指定端口
PORT=12345 npm start
```

3. **服务器配置**
   - 默认端口: 12345
   - 支持 CORS 跨域
   - 自动房间分配
   - 数据持久化存储

#### 客户端连接

1. 右键菜单选择 "调试与连接" > "云服务器连接"
2. 输入服务器地址 (如: `ws://your-server.com:12345`)
3. 选择用户身份 (AA 或 BB)
4. 等待匹配，开始和朋友一起互动！

## 开发指南

### 项目结构

```
fake_bongocat/
├── src/                    # 客户端源码
│   ├── main.js            # Electron 主进程
│   ├── renderer.js        # 渲染进程逻辑  
│   ├── renderer.html      # 界面模板
│   ├── styles.css         # 样式文件
│   ├── logger.js          # 后端日志模块
│   └── frontend-logger.js # 前端日志模块
├── server/                # 服务器端
│   ├── server.js          # 服务器主程序
│   ├── package.json       # 服务器依赖
│   └── data/              # 数据存储目录
├── docs/                  # 项目文档
├── build/                 # 构建配置
└── package.json           # 项目配置
```

### 技术栈

**前端技术**
- Electron 28.0.0 - 跨平台桌面应用框架
- HTML/CSS/JavaScript - 界面和交互逻辑
- Socket.IO Client - WebSocket 客户端通信

**后端技术**
- Node.js - 服务器运行环境
- Express - Web 服务框架
- Socket.IO - 实时双向通信
- CORS - 跨域资源共享

**核心依赖**
- `node-global-key-listener` - 全局键盘事件监听
- `electron-builder` - 应用打包构建

### 开发命令

```bash
# 开发模式启动
npm run dev

# 构建应用
npm run build

# 构建 macOS 版本
npm run build-mac

# 构建 Windows 版本  
npm run build-win
```

### 调试模式

启动时添加 `--debug` 参数可开启调试模式：

```bash
npm start -- --debug
```

调试模式提供：
- 详细日志输出
- 开发者工具
- 性能监控
- 错误追踪

## 打包发布

### macOS

```bash
npm run build-mac
```

生成的 `.dmg` 文件位于 `dist/` 目录

### Windows

```bash
npm run build-win
```

生成的 `.exe` 安装包位于 `dist/` 目录

### 注意事项

- macOS 版本需要代码签名才能正常分发
- Windows 版本可能触发安全软件警告
- 首次运行需要用户授予相应权限

## 贡献指南

欢迎提交 Issue 和 Pull Request！

1. Fork 本项目
2. 创建特性分支 (`git checkout -b feature/AmazingFeature`)
3. 提交更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 开启 Pull Request

## 许可证

本项目采用 MIT 许可证 - 查看 [LICENSE](LICENSE) 文件了解详情

## 致谢

- 灵感来源于 Steam 上的 [Bongo Cat](https://store.steampowered.com/app/3419430/Bongo_Cat/) 游戏
- 感谢 Electron 社区提供的优秀框架
- 感谢所有贡献者的支持


---

**享受与邦戈猫的桌面互动时光！** 🐱✨