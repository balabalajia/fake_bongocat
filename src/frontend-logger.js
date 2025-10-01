// 前端日志工具 - 通过IPC与主进程通信写入日志
class FrontendLogger {
    constructor() {
        this.ipcRenderer = require('electron').ipcRenderer;
    }

    formatMessage(level, message, context = '') {
        const timestamp = new Date().toISOString();
        const contextStr = context ? ` [${context}]` : '';
        return `[${timestamp}] [${level.toUpperCase()}]${contextStr} ${message}`;
    }

    async writeLog(type, level, message, context = '') {
        const formattedMessage = this.formatMessage(level, message, context);
        console.log(`[${type.toUpperCase()}] ${formattedMessage}`);
        
        try {
            await this.ipcRenderer.invoke('write-log', {
                type,
                level,
                message,
                context,
                timestamp: new Date().toISOString()
            });
        } catch (error) {
            console.error('Failed to write log via IPC:', error);
        }
    }

    // 前端日志
    frontend(level, message, context = '') {
        return this.writeLog('frontend', level, message, context);
    }

    // 调试日志
    debug(message, context = '') {
        return this.writeLog('debug', 'DEBUG', message, context);
    }

    // 便捷方法
    info(message, context = '') {
        return this.frontend('INFO', message, context);
    }

    warn(message, context = '') {
        return this.frontend('WARN', message, context);
    }

    error(message, context = '') {
        return this.frontend('ERROR', message, context);
    }

    // 右键菜单专用调试日志
    menuDebug(action, details = '', context = 'MENU') {
        return this.debug(`菜单操作: ${action} ${details}`, context);
    }

    // 事件调试日志
    eventDebug(eventType, target, details = '', context = 'EVENT') {
        return this.debug(`事件: ${eventType} 目标: ${target} ${details}`, context);
    }
}

// 创建全局前端日志实例
const frontendLogger = new FrontendLogger();

// 导出到全局
if (typeof window !== 'undefined') {
    window.logger = frontendLogger;
}

module.exports = frontendLogger;