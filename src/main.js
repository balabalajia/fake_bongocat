const { app, BrowserWindow, Menu, ipcMain, globalShortcut, screen, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const logger = require('./logger');
const { GlobalKeyboardListener } = require('node-global-key-listener');
const { execSync } = require('child_process');

// 全局变量
let mainWindow;
let keyListener;
let appConfig = {
  size: 'normal', // mini, normal, large
  alwaysOnTop: true,
  showInTaskbar: false,
  opacity: 1.0,
  position: { x: 100, y: 100 }
};

// 应用配置
const WINDOW_SIZES = {
  mini: { width: 100, height: 100 },
  normal: { width: 200, height: 200 },
  large: { width: 300, height: 300 }
};

// 调试模式标志
const DEBUG_MODE = process.argv.includes('--debug') || process.env.NODE_ENV === 'development';

// 本地缓存配置
function getCacheDirectory() {
  let cacheDir;
  
  if (process.platform === 'darwin') {
    // macOS: ~/Library/Application Support/邦戈猫联机版
    cacheDir = path.join(os.homedir(), 'Library', 'Application Support', '邦戈猫联机版');
  } else if (process.platform === 'win32') {
    // Windows: %APPDATA%/邦戈猫联机版
    cacheDir = path.join(os.homedir(), 'AppData', 'Roaming', '邦戈猫联机版');
  } else {
    // Linux等其他系统: ~/.config/邦戈猫联机版
    cacheDir = path.join(os.homedir(), '.config', '邦戈猫联机版');
  }
  
  // 确保目录存在
  if (!fs.existsSync(cacheDir)) {
    fs.mkdirSync(cacheDir, { recursive: true });
    logger.backend('INFO', `创建缓存目录: ${cacheDir}`, 'CACHE');
  }
  
  return cacheDir;
}

// 获取用户缓存文件路径
function getUserCacheFilePath(userId) {
  const cacheDir = getCacheDirectory();
  return path.join(cacheDir, `user_${userId}_cache.json`);
}

// 读取用户本地缓存数据
function loadUserLocalCache(userId) {
  try {
    const filePath = getUserCacheFilePath(userId);
    
    if (fs.existsSync(filePath)) {
      const data = fs.readFileSync(filePath, 'utf8');
      const cacheData = JSON.parse(data);
      
      // 支持新格式和旧格式兼容
      const result = {
        localCacheCounter: cacheData.localCacheCounter || 0,
        totalDisplayCounter: cacheData.totalDisplayCounter || 0,
        cloudHistoryCounter: cacheData.cloudHistoryCounter || 0,
        lastSyncTime: cacheData.lastSyncTime || Date.now(),
        lastUpdated: cacheData.lastUpdated || Date.now(),
        userId: userId,
        // 兼容旧格式
        localTaps: cacheData.localTaps || cacheData.localCacheCounter || 0
      };
      
      logger.backend('INFO', `读取用户 ${userId} 本地缓存: 增量=${result.localCacheCounter}, 总计=${result.totalDisplayCounter}, 云端=${result.cloudHistoryCounter}`, 'CACHE');
      
      return result;
    }
  } catch (error) {
    logger.backend('ERROR', `读取用户 ${userId} 缓存文件失败: ${error.message}`, 'CACHE');
  }
  
  // 返回默认值
  return {
    localCacheCounter: 0,
    totalDisplayCounter: 0,
    cloudHistoryCounter: 0,
    lastSyncTime: Date.now(),
    lastUpdated: Date.now(),
    userId: userId,
    localTaps: 0 // 兼容旧格式
  };
}

// 保存用户本地缓存数据
function saveUserLocalCache(userId, cacheData) {
  try {
    const filePath = getUserCacheFilePath(userId);
    
    // 支持新格式和旧格式兼容
    const dataToSave = {
      localCacheCounter: cacheData.localCacheCounter || 0, // 未同步到服务器的增量数据
      totalDisplayCounter: cacheData.totalDisplayCounter || 0, // 当前显示的总计数器值
      cloudHistoryCounter: cacheData.cloudHistoryCounter || 0, // 云端历史数据
      lastSyncTime: cacheData.lastSyncTime || Date.now(),
      lastUpdated: Date.now(),
      userId: userId,
      // 兼容旧格式
      localTaps: cacheData.localTaps || cacheData.localCacheCounter || 0
    };
    
    fs.writeFileSync(filePath, JSON.stringify(dataToSave, null, 2), 'utf8');
    logger.backend('INFO', `保存用户 ${userId} 本地缓存: 增量=${dataToSave.localCacheCounter}, 总计=${dataToSave.totalDisplayCounter}, 云端=${dataToSave.cloudHistoryCounter}`, 'CACHE');
    
    return true;
  } catch (error) {
    logger.backend('ERROR', `保存用户 ${userId} 缓存文件失败: ${error.message}`, 'CACHE');
    return false;
  }
}

// 清除用户本地缓存
function clearUserLocalCache(userId) {
  try {
    const filePath = getUserCacheFilePath(userId);
    
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      logger.backend('INFO', `清除用户 ${userId} 本地缓存文件`, 'CACHE');
      return true;
    }
    
    return true;
  } catch (error) {
    logger.backend('ERROR', `清除用户 ${userId} 缓存文件失败: ${error.message}`, 'CACHE');
    return false;
  }
}

// 调试日志函数
function debugLog(message, data = null) {
  if (DEBUG_MODE) {
    console.log(`[DEBUG] ${message}`, data || '');
    logger.backend('DEBUG', message + (data ? ` - ${JSON.stringify(data)}` : ''), 'DEBUG');
  }
}

// 辅助功能权限检查函数
function checkAccessibilityPermission() {
  debugLog('开始检查辅助功能权限');
  
  if (process.platform !== 'darwin') {
    debugLog('非macOS系统，跳过权限检查');
    return true; // 非macOS系统直接返回true
  }
  
  try {
    debugLog('尝试创建测试键盘监听器');
    // 尝试创建一个临时的键盘监听器来检查权限
    const { GlobalKeyboardListener } = require('node-global-key-listener');
    
    // 为打包环境配置正确的二进制文件路径
    let config = {};
    if (app.isPackaged) {
      const path = require('path');
      const resourcesPath = process.resourcesPath;
      const serverPath = path.join(resourcesPath, 'bin', 'MacKeyServer');
      debugLog('权限检查 - 打包环境，使用自定义服务器路径', { serverPath });
      config = {
        mac: {
          serverPath: serverPath
        }
      };
    }
    
    const testListener = new GlobalKeyboardListener(config);
    
    debugLog('测试监听器创建成功，正在销毁');
    // 如果能成功创建监听器，说明有权限
    testListener.kill();
    logger.backend('INFO', '权限检查通过 - 键盘监听器测试成功', 'PERMISSION');
    debugLog('权限检查结果: 通过');
    return true;
  } catch (error) {
    debugLog('权限检查异常', { error: error.message, stack: error.stack });
    logger.backend('WARN', `权限检查失败: ${error.message}`, 'PERMISSION');
    return false;
  }
}

// 请求辅助功能权限
async function requestAccessibilityPermission() {
  if (process.platform !== 'darwin') {
    return true;
  }
  
  const hasPermission = checkAccessibilityPermission();
  
  if (!hasPermission) {
    logger.backend('WARN', '检测到缺少辅助功能权限', 'PERMISSION');
    
    const response = await dialog.showMessageBox(null, {
      type: 'warning',
      title: '需要辅助功能权限',
      message: '邦戈猫需要辅助功能权限来监听全局键盘输入',
      detail: '请在系统偏好设置中授权邦戈猫的辅助功能权限，然后重启应用。\n\n步骤：\n1. 打开系统偏好设置\n2. 选择"安全性与隐私"\n3. 点击"隐私"标签\n4. 选择"辅助功能"\n5. 点击锁图标解锁设置\n6. 勾选"邦戈猫联机版"',
      buttons: ['打开系统偏好设置', '稍后设置', '退出应用'],
      defaultId: 0,
      cancelId: 1
    });
    
    switch (response.response) {
      case 0: // 打开系统偏好设置
        shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
        app.quit();
        return false;
      case 1: // 稍后设置
        logger.backend('INFO', '用户选择稍后设置权限', 'PERMISSION');
        return false;
      case 2: // 退出应用
        app.quit();
        return false;
    }
  }
  
  logger.backend('INFO', '辅助功能权限检查通过', 'PERMISSION');
  return true;
}

function createWindow() {
  logger.backend('INFO', '开始创建主窗口', 'MAIN');
  const size = WINDOW_SIZES[appConfig.size];
  
  // 窗口配置选项
  const windowOptions = {
    width: size.width,
    height: size.height,
    x: appConfig.position.x,
    y: appConfig.position.y,
    frame: false, // 无边框
    transparent: true, // 透明背景
    alwaysOnTop: appConfig.alwaysOnTop,
    skipTaskbar: !appConfig.showInTaskbar,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    closable: true,
    focusable: true,
    hasShadow: false,
    opacity: appConfig.opacity,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      enableRemoteModule: true,
      webSecurity: false
    }
  };
  
  // Windows平台额外设置
  if (process.platform === 'win32') {
    windowOptions.useContentSize = true; // 使用内容区域大小
    windowOptions.thickFrame = false; // 禁用厚边框
  }
  
  mainWindow = new BrowserWindow(windowOptions);

  // 加载HTML文件
  mainWindow.loadFile('src/renderer.html');
  
  logger.backend('INFO', `主窗口创建完成，位置: (${appConfig.position.x}, ${appConfig.position.y})`, 'MAIN');

  // 开发模式下打开开发者工具
  if (process.argv.includes('--dev')) {
    mainWindow.webContents.openDevTools();
  }

  // 窗口关闭事件
  mainWindow.on('closed', () => {
    mainWindow = null;
    if (keyListener) {
      keyListener.kill();
    }
  });

  // 窗口移动事件
  mainWindow.on('moved', () => {
    const position = mainWindow.getPosition();
    appConfig.position = { x: position[0], y: position[1] };
  });
  
  // Windows平台：防止窗口意外调整大小
  if (process.platform === 'win32') {
    mainWindow.on('resize', () => {
      const currentSize = mainWindow.getSize();
      const expectedSize = WINDOW_SIZES[appConfig.size];
      
      // 如果窗口大小与预期不符，强制恢复
      if (currentSize[0] !== expectedSize.width || currentSize[1] !== expectedSize.height) {
        logger.backend('WARN', `窗口大小异常，恢复到预期大小: ${expectedSize.width}x${expectedSize.height}`, 'WINDOW');
        mainWindow.setSize(expectedSize.width, expectedSize.height);
      }
    });
  }

  // 初始状态不设置点击穿透，让窗口可以交互
  // 点击穿透将由渲染进程根据需要动态控制
}

// 初始化全局键盘监听
function initGlobalKeyListener() {
  debugLog('开始初始化全局键盘监听器');
  
  try {
    debugLog('创建GlobalKeyboardListener实例');
    
    // 为打包环境配置正确的二进制文件路径
    let config = {};
    if (app.isPackaged) {
      const path = require('path');
      const resourcesPath = process.resourcesPath;
      const serverPath = path.join(resourcesPath, 'bin', 'MacKeyServer');
      debugLog('打包环境，使用自定义服务器路径', { serverPath, resourcesPath });
      config = {
        mac: {
          serverPath: serverPath
        }
      };
    } else {
      debugLog('开发环境，使用默认路径');
    }
    
    keyListener = new GlobalKeyboardListener(config);
    
    debugLog('添加键盘事件监听器');
    keyListener.addListener((e, down) => {
      if (down && mainWindow) {
        // 发送键盘事件到渲染进程
        mainWindow.webContents.send('global-key-press', {
          key: e.name,
          timestamp: Date.now()
        });
      }
    });
    
    debugLog('键盘监听器初始化完成');
    logger.backend('INFO', '全局键盘监听器初始化成功', 'KEYBOARD');
  } catch (error) {
    debugLog('键盘监听器初始化失败', { error: error.message, stack: error.stack });
    console.error('Failed to initialize global key listener:', error);
    logger.backend('ERROR', `键盘监听器初始化失败: ${error.message}`, 'KEYBOARD');
    throw error;
  }
}

// 应用就绪事件
app.whenReady().then(async () => {
  debugLog('应用就绪事件触发');
  logger.backend('INFO', '应用启动完成', 'MAIN');
  
  // 创建窗口
  debugLog('开始创建主窗口');
  createWindow();
  
  // 检查并请求辅助功能权限
  debugLog('开始权限检查流程');
  const hasPermission = await requestAccessibilityPermission();
  debugLog('权限检查流程完成', { hasPermission });
  
  // 无论权限检查结果如何，都尝试初始化键盘监听器
  // 因为权限检查在打包环境中可能不准确
  debugLog('开始初始化键盘监听器（无论权限检查结果）');
  try {
    initGlobalKeyListener();
    logger.backend('INFO', '键盘监听器初始化成功', 'PERMISSION');
    debugLog('键盘监听器初始化成功');
    
    // 发送调试信息到渲染进程
    if (mainWindow) {
      mainWindow.webContents.once('did-finish-load', () => {
        mainWindow.webContents.send('debug-info', {
          keyboardListenerStatus: 'initialized',
          hasPermission,
          platform: process.platform,
          debugMode: DEBUG_MODE
        });
      });
    }
  } catch (error) {
    debugLog('键盘监听器初始化失败', { error: error.message, stack: error.stack });
    logger.backend('ERROR', `键盘监听器初始化失败: ${error.message}`, 'PERMISSION');
    
    // 如果初始化失败，通知渲染进程显示权限提示
    if (mainWindow) {
      mainWindow.webContents.once('did-finish-load', () => {
        mainWindow.webContents.send('permission-check-failed');
        mainWindow.webContents.send('debug-info', {
          keyboardListenerStatus: 'failed',
          error: error.message,
          hasPermission,
          platform: process.platform,
          debugMode: DEBUG_MODE
        });
      });
    }
  }
  
  // 隐藏菜单栏
  Menu.setApplicationMenu(null);
  
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// 所有窗口关闭事件
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// 应用退出前清理
app.on('before-quit', () => {
  if (keyListener) {
    keyListener.kill();
  }
  globalShortcut.unregisterAll();
});

// IPC 事件处理
ipcMain.handle('get-config', () => {
  logger.backend('INFO', 'IPC: 获取配置', 'IPC');
  return appConfig;
});

ipcMain.handle('update-config', (event, newConfig) => {
  logger.backend('INFO', `IPC: 更新配置 ${JSON.stringify(newConfig)}`, 'IPC');
  appConfig = { ...appConfig, ...newConfig };
  
  if (mainWindow) {
    // 更新窗口大小
    if (newConfig.size) {
      const size = WINDOW_SIZES[newConfig.size];
      
      // Windows平台特殊处理：先设置为不可调整大小，然后设置尺寸，最后恢复设置
      if (process.platform === 'win32') {
        mainWindow.setResizable(false);
        // 使用setBounds确保精确设置窗口大小
        const currentBounds = mainWindow.getBounds();
        mainWindow.setBounds({
          x: currentBounds.x,
          y: currentBounds.y,
          width: size.width,
          height: size.height
        });
        // 确保窗口保持不可调整大小
        setTimeout(() => {
          mainWindow.setResizable(false);
        }, 100);
      } else {
        mainWindow.setSize(size.width, size.height);
      }
    }
    
    // 更新置顶状态
    if (newConfig.alwaysOnTop !== undefined) {
      mainWindow.setAlwaysOnTop(newConfig.alwaysOnTop);
    }
    
    // 更新任务栏显示
    if (newConfig.showInTaskbar !== undefined) {
      mainWindow.setSkipTaskbar(!newConfig.showInTaskbar);
    }
    
    // 更新透明度
    if (newConfig.opacity !== undefined) {
      mainWindow.setOpacity(newConfig.opacity);
    }
  }
  
  return appConfig;
});

ipcMain.handle('quit-app', () => {
  logger.backend('INFO', 'IPC: 退出应用', 'IPC');
  app.quit();
});

ipcMain.handle('set-click-through', (event, clickThrough) => {
  logger.backend('INFO', `IPC: 设置点击穿透 ${clickThrough}`, 'IPC');
  if (mainWindow) {
    mainWindow.setIgnoreMouseEvents(clickThrough, { forward: true });
  }
});

ipcMain.handle('get-screen-size', () => {
  const primaryDisplay = screen.getPrimaryDisplay();
  return {
    width: primaryDisplay.workAreaSize.width,
    height: primaryDisplay.workAreaSize.height
  };
});

ipcMain.handle('move-window', (event, { deltaX, deltaY }) => {
  if (mainWindow) {
    const currentPosition = mainWindow.getPosition();
    const newX = currentPosition[0] + deltaX;
    const newY = currentPosition[1] + deltaY;
    
    // Windows平台：使用setBounds确保位置设置准确
    if (process.platform === 'win32') {
      const currentBounds = mainWindow.getBounds();
      mainWindow.setBounds({
        x: newX,
        y: newY,
        width: currentBounds.width,
        height: currentBounds.height
      });
    } else {
      mainWindow.setPosition(newX, newY);
    }
  }
});

// 日志写入IPC处理器
ipcMain.handle('write-log', (event, logData) => {
    const { type, level, message, context, timestamp } = logData;
    
    switch (type) {
        case 'frontend':
            logger.frontend(level, message, context);
            break;
        case 'debug':
            logger.debug(message, context);
            break;
        default:
            logger.frontend(level, message, context);
    }
});

// 清空日志IPC处理器
ipcMain.handle('clear-logs', () => {
    logger.clearLogs();
    return 'Logs cleared successfully';
});

// 权限检查IPC处理器
ipcMain.handle('check-accessibility-permission', () => {
  debugLog('IPC: 收到权限检查请求');
  logger.backend('INFO', 'IPC: 检查辅助功能权限', 'IPC');
  const result = checkAccessibilityPermission();
  debugLog('IPC: 权限检查结果', { result });
  return result;
});

// 获取调试信息IPC处理器
ipcMain.handle('get-debug-info', () => {
  debugLog('IPC: 收到调试信息请求');
  const debugInfo = {
    platform: process.platform,
    debugMode: DEBUG_MODE,
    keyboardListenerExists: !!keyListener,
    keyboardListenerStatus: keyListener ? 'active' : 'inactive',
    hasPermission: checkAccessibilityPermission(),
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
    nodeVersion: process.versions.node
  };
  debugLog('调试信息', debugInfo);
  return debugInfo;
});

// 测试键盘监听器IPC处理器
ipcMain.handle('test-keyboard-listener', () => {
  debugLog('IPC: 收到键盘监听器测试请求');
  try {
    if (!keyListener) {
      debugLog('键盘监听器不存在，尝试重新初始化');
      initGlobalKeyListener();
    }
    
    // 手动触发一个测试键盘事件
    if (keyListener && mainWindow) {
      debugLog('手动触发测试键盘事件');
      mainWindow.webContents.send('global-key-press', {
        key: 'TEST_KEY',
        timestamp: Date.now()
      });
    }
    
    const status = {
      exists: !!keyListener,
      working: !!keyListener,
      testEventSent: !!(keyListener && mainWindow)
    };
    debugLog('键盘监听器测试结果', status);
    return status;
  } catch (error) {
    debugLog('键盘监听器测试失败', { error: error.message });
    return {
      exists: false,
      working: false,
      error: error.message
    };
  }
});

// 请求权限IPC处理器
ipcMain.handle('request-accessibility-permission', async () => {
  debugLog('IPC: 收到权限请求');
  logger.backend('INFO', 'IPC: 请求辅助功能权限', 'IPC');
  const hasPermission = await requestAccessibilityPermission();
  debugLog('权限请求结果', { hasPermission });
  
  // 如果获得权限且键盘监听器未初始化，则初始化它
  if (hasPermission && !keyListener) {
    debugLog('权限获得，重新初始化键盘监听器');
    try {
      initGlobalKeyListener();
      logger.backend('INFO', '权限获得后重新初始化键盘监听', 'PERMISSION');
      debugLog('键盘监听器重新初始化成功');
    } catch (error) {
      debugLog('键盘监听器重新初始化失败', { error: error.message });
    }
  }
  
  return hasPermission;
});

// 打开系统偏好设置IPC处理器
ipcMain.handle('open-accessibility-settings', () => {
  logger.backend('INFO', 'IPC: 打开辅助功能设置', 'IPC');
  if (process.platform === 'darwin') {
    shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
  }
});

// 本地缓存相关的IPC处理程序
ipcMain.handle('load-user-cache', (event, userId) => {
  return loadUserLocalCache(userId);
});

ipcMain.handle('save-user-cache', (event, userId, cacheData) => {
  return saveUserLocalCache(userId, cacheData);
});

ipcMain.handle('clear-user-cache', (event, userId) => {
  return clearUserLocalCache(userId);
});

ipcMain.handle('get-cache-directory', () => {
  return getCacheDirectory();
});