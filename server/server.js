const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

// 中间件
app.use(cors());
app.use(express.json());

// 存储连接的客户端
const clients = new Map();
const rooms = new Map();

// 用户数据统计存储
const userStats = new Map(); // userId -> { totalTaps: number, lastUpdated: timestamp }

// 数据文件路径配置
const DATA_DIR = path.join(__dirname, 'data');

const AA_DATA_FILE = path.join(DATA_DIR, 'aa_users.json');
const BB_DATA_FILE = path.join(DATA_DIR, 'bb_users.json');

// 确保数据目录存在
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

// 从文件加载用户统计数据
function loadUserStatsFromFile(userId) {
    let filePath;
    if (userId === 'aa') {
        filePath = AA_DATA_FILE;
    } else if (userId === 'bb') {
        filePath = BB_DATA_FILE;
    } else {
        filePath = path.join(DATA_DIR, `${userId}_users.json`);
    }
    
    try {
        if (fs.existsSync(filePath)) {
            const data = fs.readFileSync(filePath, 'utf8');
            const parsedData = JSON.parse(data);
            
            userStats.set(userId, {
                totalTaps: parsedData.totalTaps || 0,
                lastUpdated: parsedData.lastUpdated || Date.now(),
                userId: userId
            });
            
            console.log(`已从 ${filePath} 加载用户 ${userId} 的统计数据: ${parsedData.totalTaps || 0} 次敲击`);
        }
    } catch (error) {
        console.error(`加载用户 ${userId} 数据时出错:`, error);
    }
}

// 启动时加载现有的用户统计数据
loadUserStatsFromFile('aa');
loadUserStatsFromFile('bb');

// 将用户统计数据保存到文件
function saveUserStatsToFile(userId) {
    let filePath;
    if (userId === 'aa') {
        filePath = AA_DATA_FILE;
    } else if (userId === 'bb') {
        filePath = BB_DATA_FILE;
    } else {
        // 为其他用户ID创建文件
        filePath = path.join(DATA_DIR, `${userId}_users.json`);
    }
    
    try {
        // 获取指定用户ID的统计数据
        const userStatsData = userStats.get(userId);
        
        if (userStatsData) {
            const dataToSave = {
                totalTaps: userStatsData.totalTaps,
                lastUpdated: userStatsData.lastUpdated,
                userId: userStatsData.userId
            };
            
            // 写入文件
            fs.writeFileSync(filePath, JSON.stringify(dataToSave, null, 2), 'utf8');
            console.log(`已保存用户 ${userId} 的数据到 ${filePath}: ${userStatsData.totalTaps} 次敲击`);
        }
    } catch (error) {
        console.error(`保存用户 ${userId} 数据时出错:`, error);
    }
}

// 保存所有用户数据
function saveAllUserStats() {
    saveUserStatsToFile('aa');
    saveUserStatsToFile('bb');
}

// 生成用户ID（直接使用设备类型）
function generateUserId(clientInfo) {
    // 直接使用用户ID
    return clientInfo.userId || 'unknown';
}

// 更新用户统计数据
function updateUserStats(clientInfo, userId, additionalTaps = 1) {
    if (!userStats.has(userId)) {
        userStats.set(userId, {
            totalTaps: 0,
            lastUpdated: Date.now(),
            userId: userId
        });
    }
    
    const stats = userStats.get(userId);
    stats.totalTaps += additionalTaps;
    stats.lastUpdated = Date.now();
    
    console.log(`用户 ${userId} 统计更新: 敲击=${stats.totalTaps} (新增 ${additionalTaps})`);
    
    // 实时保存数据
    saveUserStatsToFile(userId);
    
    return stats;
}

// 获取用户统计数据
function getUserStats(userId) {
    const stats = userStats.get(userId);
    
    if (stats) {
        return {
            totalTaps: stats.totalTaps,
            lastUpdated: stats.lastUpdated,
            userId: stats.userId
        };
    }
    
    return {
        totalTaps: 0,
        lastUpdated: Date.now(),
        userId: userId
    };
}

// 生成房间ID
function generateRoomId() {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// 查找可用房间或创建新房间
function findOrCreateRoom(clientId) {
    // 查找有空位的房间
    for (const [roomId, room] of rooms.entries()) {
        if (room.clients.size < 2) {
            return roomId;
        }
    }
    
    // 创建新房间
    const roomId = generateRoomId();
    rooms.set(roomId, {
        clients: new Set(),
        createdAt: Date.now()
    });
    
    return roomId;
}

// Socket.IO 连接处理
io.on('connection', (socket) => {
    console.log(`客户端连接: ${socket.id}`);
    
    // 客户端加入
    socket.on('join', (data) => {
        const userId = data.userId || 'unknown';
        const clientInfo = {
            name: data.name || `用户${socket.id.substring(0, 6)}`,
            counter: data.counter || 0,
            userId: userId
        };
        
        // 存储客户端信息
        clients.set(socket.id, clientInfo);
        
        console.log(`客户端连接: ${clientInfo.name} (${socket.id}) - 用户ID: ${userId}`);
        
        // 处理本地缓存数据同步
        if (data.localCacheData && data.localCacheData.taps > 0) {
            console.log(`同步本地缓存数据: ${data.localCacheData.taps} 次敲击`);
            // 将本地缓存数据加到服务器统计中
            updateUserStats(clientInfo, userId, data.localCacheData.taps);
        }
        
        // 发送更新后的统计数据给客户端（基于用户ID）
        const stats = getUserStats(userId);
        socket.emit('stats-update', {
            userId: userId,
            stats: stats
        });
        
        // 通知其他已连接的客户端有新用户加入
        socket.broadcast.emit('partner-joined', {
            id: socket.id,
            name: clientInfo.name,
            counter: clientInfo.counter,
            userId: userId
        });
        
        // 如果有其他客户端已连接，通知新加入的客户端
        const otherClients = Array.from(clients.entries())
            .filter(([id, _]) => id !== socket.id)
            .map(([id, client]) => ({ id, ...client }));
        
        if (otherClients.length > 0) {
            // 发送第一个其他客户端的信息给新加入的客户端
            const partner = otherClients[0];
            socket.emit('partner-joined', {
                id: partner.id,
                name: partner.name,
                counter: partner.counter,
                userId: partner.userId
            });
        }
    });
    
    // 处理客户端动作
    socket.on('action', (data) => {
        const client = clients.get(socket.id);
        if (!client) return;
        
        // 处理名字更新
        if (data.type === 'name-update') {
            client.name = data.name;
            console.log(`用户 ${socket.id} 更新名字为: ${data.name}`);
            
            // 广播名字更新给其他客户端
            socket.broadcast.emit('partner-action', {
                type: 'name-update',
                name: data.name,
                userId: client.userId,
                timestamp: Date.now()
            });
            return;
        }
        
        // 更新客户端计数器
        client.counter = data.counter || client.counter + 1;
        
        if (data.type === 'tap') {
            // 更新用户统计（只统计键盘敲击，不统计鼠标点击）
            updateUserStats(client, client.userId);
            
            // 发送更新后的统计数据给客户端
            const stats = getUserStats(client.userId);
            socket.emit('stats-update', {
                userId: client.userId,
                stats: stats
            });
        }
        
        // 广播给其他客户端（不包括发送者）
        socket.broadcast.emit('partner-action', {
            type: data.type,
            counter: client.counter,
            name: client.name,
            userId: client.userId,
            timestamp: Date.now()
        });
    });
    
    // 处理位置更新
    socket.on('position', (data) => {
        const client = clients.get(socket.id);
        if (!client) return;
        
        // 转发位置信息给房间内其他客户端
        socket.to(client.roomId).emit('partner-position', {
            x: data.x,
            y: data.y,
            from: client.name
        });
    });
    
    // 处理清空云端缓存请求
    socket.on('clear-cache', (data) => {
        const client = clients.get(socket.id);
        if (!client) return;
        
        const userId = data.userId || client.userId;
        console.log(`收到清空缓存请求 - 用户ID: ${userId}`);
        
        try {
            // 清空用户统计数据
            if (userStats.has(userId)) {
                userStats.set(userId, {
                    totalTaps: 0,
                    lastUpdated: Date.now()
                });
                
                // 保存到文件
                saveUserStatsToFile(userId);
                
                console.log(`用户 ${userId} 的云端缓存已清空`);
                
                // 发送确认消息给客户端
                socket.emit('cache-cleared', {
                    userId: userId,
                    success: true,
                    message: '云端缓存已清空'
                });
                
                // 发送更新后的统计数据
                const stats = getUserStats(userId);
                socket.emit('stats-update', {
                    userId: userId,
                    stats: stats
                });
            } else {
                console.log(`用户 ${userId} 没有云端缓存数据`);
                socket.emit('cache-cleared', {
                    userId: userId,
                    success: true,
                    message: '没有云端缓存数据需要清空'
                });
            }
        } catch (error) {
            console.error(`清空用户 ${userId} 缓存失败:`, error);
            socket.emit('cache-cleared', {
                userId: userId,
                success: false,
                message: '清空云端缓存失败: ' + error.message
            });
        }
    });
    
    // 客户端断开连接
    socket.on('disconnect', () => {
        const client = clients.get(socket.id);
        if (client) {
            console.log(`${client.name} 断开连接`);
            
            // 通知所有其他客户端有用户离开
            socket.broadcast.emit('partner-left', {
                id: socket.id,
                name: client.name,
                userId: client.userId
            });
            
            // 从客户端列表中移除
            clients.delete(socket.id);
        }
    });
    
    // 错误处理
    socket.on('error', (error) => {
        console.error(`Socket错误 (${socket.id}):`, error);
    });
});

// API 路由
app.get('/', (req, res) => {
    res.json({
        message: '邦戈猫联机服务器',
        version: '1.0.0',
        status: 'running',
        clients: clients.size,
        rooms: rooms.size,
        timestamp: new Date().toISOString()
    });
});

app.get('/status', (req, res) => {
    const roomsInfo = Array.from(rooms.entries()).map(([id, room]) => ({
        id,
        clientCount: room.clients.size,
        createdAt: new Date(room.createdAt).toISOString()
    }));
    
    res.json({
        clients: clients.size,
        rooms: rooms.size,
        roomsInfo,
        uptime: process.uptime(),
        totalUsers: userStats.size
    });
});

// 获取用户统计数据API
app.get('/stats/:userId', (req, res) => {
    const userId = req.params.userId;
    const stats = getUserStats(userId);
    
    res.json({
        userId,
        stats,
        timestamp: new Date().toISOString()
    });
});

// 获取所有用户统计数据API
app.get('/stats', (req, res) => {
    const allStats = Array.from(userStats.entries()).map(([userId, stats]) => ({
        userId,
        ...stats,
        lastUpdated: new Date(stats.lastUpdated).toISOString()
    }));
    
    res.json({
        totalUsers: userStats.size,
        users: allStats,
        timestamp: new Date().toISOString()
    });
});

// 清理空房间的定时任务
setInterval(() => {
    const now = Date.now();
    for (const [roomId, room] of rooms.entries()) {
        // 删除超过1小时的空房间
        if (room.clients.size === 0 && (now - room.createdAt) > 3600000) {
            rooms.delete(roomId);
            console.log(`清理空房间: ${roomId}`);
        }
    }
}, 300000); // 每5分钟检查一次

// 定期保存用户统计数据的定时任务
setInterval(() => {
    console.log('定期保存用户统计数据...');
    saveAllUserStats();
}, 30000); // 每30秒保存一次

// 程序退出时保存数据
process.on('SIGINT', () => {
    console.log('\n正在保存用户数据...');
    saveAllUserStats();
    console.log('数据保存完成，服务器关闭');
    process.exit(0);
});

process.on('SIGTERM', () => {
    console.log('\n正在保存用户数据...');
    saveAllUserStats();
    console.log('数据保存完成，服务器关闭');
    process.exit(0);
});

// 启动服务器
const PORT = process.env.PORT || 12345;
server.listen(PORT, () => {
    console.log(`邦戈猫联机服务器运行在端口 ${PORT}`);
    console.log(`访问 http://localhost:${PORT} 查看服务器状态`);
});