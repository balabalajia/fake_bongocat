const fs = require('fs');
const path = require('path');

// 检查是否在Electron环境中运行
const isElectron = typeof process !== 'undefined' && process.type === 'renderer' || 
                   typeof window !== 'undefined' && typeof window.process === 'object' && window.process.type === 'renderer';

// 尝试获取Electron的app对象
let app = null;
try {
    if (isElectron) {
        // 渲染进程中获取app
        if (typeof window !== 'undefined' && window.require) {
            app = window.require('electron').remote.app;
        }
    } else {
        // 主进程中获取app
        if (typeof process !== 'undefined' && typeof require !== 'undefined') {
            try {
                app = require('electron').app;
            } catch (e) {
                // 不在Electron环境中，忽略错误
            }
        }
    }
} catch (e) {
    // 获取app对象失败，继续使用默认路径
}

class Logger {
    constructor(logDir = 'logs') {
        // 确定日志目录路径
        if (app) {
            // 在Electron环境中，使用userData目录作为日志目录的基础
            this.logDir = path.join(app.getPath('userData'), logDir);
        } else {
            // 非Electron环境，使用当前工作目录
            this.logDir = path.join(process.cwd(), logDir);
        }
        
        // 确保日志目录存在，处理可能的权限错误
        try {
            this.ensureLogDir();
            this.frontendLogFile = path.join(this.logDir, 'frontend.log');
            this.backendLogFile = path.join(this.logDir, 'backend.log');
            this.debugLogFile = path.join(this.logDir, 'debug.log');
        } catch (error) {
            console.error('Failed to initialize logger:', error);
            // 在无法创建日志目录的情况下，使用内存存储或仅控制台输出
            this.hasFileAccess = false;
        }
    }

    ensureLogDir() {
        if (!fs.existsSync(this.logDir)) {
            fs.mkdirSync(this.logDir, { recursive: true });
        }
    }

    formatMessage(level, message, context = '') {
        const timestamp = new Date().toISOString();
        const contextStr = context ? ` [${context}]` : '';
        return `[${timestamp}] [${level.toUpperCase()}]${contextStr} ${message}\n`;
    }

    writeToFile(filePath, message) {
        // 检查是否有权限访问文件系统
        if (this.hasFileAccess === false) {
            // 没有文件访问权限，仅输出到控制台
            console.log(`[FILELESS LOG] ${message.trim()}`);
            return;
        }
        
        try {
            fs.appendFileSync(filePath, message);
        } catch (error) {
            console.error('Failed to write to log file:', error);
            // 如果写入失败，设置标志为无文件访问权限
            this.hasFileAccess = false;
        }
    }

    // 前端日志
    frontend(level, message, context = '') {
        const formattedMessage = this.formatMessage(level, message, context);
        this.writeToFile(this.frontendLogFile, formattedMessage);
        console.log(`[FRONTEND] ${formattedMessage.trim()}`);
    }

    // 后端日志
    backend(level, message, context = '') {
        const formattedMessage = this.formatMessage(level, message, context);
        this.writeToFile(this.backendLogFile, formattedMessage);
        console.log(`[BACKEND] ${formattedMessage.trim()}`);
    }

    // 调试日志
    debug(message, context = '') {
        const formattedMessage = this.formatMessage('DEBUG', message, context);
        this.writeToFile(this.debugLogFile, formattedMessage);
        console.log(`[DEBUG] ${formattedMessage.trim()}`);
    }

    // 便捷方法
    info(message, context = '', type = 'frontend') {
        this[type]('INFO', message, context);
    }

    warn(message, context = '', type = 'frontend') {
        this[type]('WARN', message, context);
    }

    error(message, context = '', type = 'frontend') {
        this[type]('ERROR', message, context);
    }

    // 清空日志文件
    clearLogs() {
        // 检查是否有权限访问文件系统
        if (this.hasFileAccess === false) {
            console.log('Cannot clear logs: No file access permission');
            return;
        }
        
        try {
            fs.writeFileSync(this.frontendLogFile, '');
            fs.writeFileSync(this.backendLogFile, '');
            fs.writeFileSync(this.debugLogFile, '');
            console.log('All log files cleared');
        } catch (error) {
            console.error('Failed to clear log files:', error);
            // 如果清空失败，设置标志为无文件访问权限
            this.hasFileAccess = false;
        }
    }
}

// 创建全局日志实例
const logger = new Logger();

module.exports = logger;