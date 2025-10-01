const { ipcRenderer } = require('electron');
const io = require('socket.io-client');
const logger = require('./frontend-logger');

// 应用状态
class BongoCatApp {
    constructor() {
        this.config = {
            size: 'normal',
            alwaysOnTop: true,
            showInTaskbar: false,
            opacity: 1.0
        };
        
        this.gameState = {
            myCounter: 0,
            partnerCounter: 0,
            connectionMode: 'local', // local, cloud
            isConnected: false,
            partnerPosition: { x: 0, y: 0 },
            partnerName: '对方的猫猫',
            partnerCatName: '对方的猫猫',  // 添加partnerCatName初始化
            myCatName: '我的猫猫',
            selectedUserId: null,     // 用户选择的ID（aa或bb）
            // 重构后的计数器系统
            localCacheCounter: 0,     // 本地缓存计数器（未连接云服务器时的新增数据）
            cloudHistoryCounter: 0,   // 云端历史数据计数器（从云服务器同步的历史数据）
            lastSyncTime: 0,
            // 兼容性保留（逐步移除）
            userStats: {
                userId: null,
                totalTaps: 0,
                localTaps: 0,
                lastSyncTime: 0
            }
        };
        
        this.socket = null;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 10;
        this.reconnectInterval = 5000;
        
        // 输入频率限制系统
        this.inputFrequencyLimit = {
            lastInputTime: 0,
            minInterval: 100, // 0.1秒 = 100毫秒
            pendingInputs: 0 // 记录被限制的输入次数
        };
        
        // 移除局域网连接管理器相关代码
        
        this.init();
    }
    
    async init() {
        logger.info('开始初始化邦戈猫应用', 'INIT');
        
        try {
            // 获取初始配置
            this.config = await ipcRenderer.invoke('get-config');
            logger.debug('配置加载完成', JSON.stringify(this.config));
            
            // 初始化事件监听
            this.initEventListeners();
            
            // 初始化用户选择对话框
            this.initUserSelectDialog();
            
            // 初始化UI
            this.updateUI();
            
            // 启动动画循环
            this.startAnimationLoop();
            
            // 延迟检查权限状态，避免启动时立即弹出提示
            setTimeout(async () => {
                try {
                    const hasPermission = await ipcRenderer.invoke('check-accessibility-permission');
                    if (!hasPermission) {
                        logger.info('检测到权限未授予，但不立即显示提示', 'PERMISSION');
                    }
                } catch (error) {
                    logger.error('权限检查失败', error.message);
                }
            }, 2000);
            
            logger.info('邦戈猫应用初始化完成', 'INIT');
            console.log('邦戈猫应用初始化完成');
            
            // 调试功能已移至右键菜单中
        } catch (error) {
            logger.error('应用初始化失败', `错误: ${error.message}`);
            console.error('应用初始化失败:', error);
        }
    }
    
    initEventListeners() {
        logger.info('开始初始化事件监听器', 'INIT');
        const bongoCat = document.getElementById('bongo-cat');
        const contextMenu = document.getElementById('context-menu');
        
        logger.debug('获取DOM元素', `bongoCat: ${!!bongoCat}, contextMenu: ${!!contextMenu}`);
        
        // 右键菜单调试信息
        if (contextMenu) {
            const computedStyle = window.getComputedStyle(contextMenu);
            logger.debug('右键菜单样式检查', {
                display: computedStyle.display,
                position: computedStyle.position,
                zIndex: computedStyle.zIndex,
                background: computedStyle.background
            });
        } else {
            logger.error('右键菜单元素未找到', 'INIT');
        }
        
        // 猫猫点击事件
        bongoCat.addEventListener('click', (e) => {
            e.stopPropagation();
            this.handleCatClick();
        });
        
        // 右键菜单
        bongoCat.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            logger.menuDebug('右键点击', `位置: (${e.clientX}, ${e.clientY})`);
            
            // 右键事件详情调试
            logger.debug('右键事件详情', {
                type: e.type,
                button: e.button,
                buttons: e.buttons,
                clientX: e.clientX,
                clientY: e.clientY,
                target: e.target.id,
                platform: navigator.platform
            });
            
            this.showContextMenu(e.clientX, e.clientY);
        });
        
        // 备用右键触发机制
        bongoCat.addEventListener('mousedown', (e) => {
            if (e.button === 2) { // 右键
                e.preventDefault();
                logger.debug('备用右键触发', `位置: (${e.clientX}, ${e.clientY})`);
                // 延迟一点时间，确保contextmenu事件有机会触发
                setTimeout(() => {
                    const menu = document.getElementById('context-menu');
                    if (menu && menu.style.display === 'none') {
                        logger.debug('contextmenu事件未触发，使用备用机制');
                        this.showContextMenu(e.clientX, e.clientY);
                    }
                }, 50);
            }
        });
        
        // 点击其他地方隐藏菜单
        document.addEventListener('click', () => {
            this.hideContextMenu();
        });
        
        // 菜单项点击
        contextMenu.addEventListener('click', (e) => {
            e.stopPropagation();
            logger.eventDebug('click', e.target.tagName, `类名: ${e.target.className}`);
            
            const target = e.target.closest('.menu-item');
            logger.debug('菜单点击目标查找', `target: ${!!target}, action: ${target?.dataset?.action}`);
            
            if (target && target.dataset.action) {
                // 检查是否有子菜单
                const submenu = target.querySelector('.submenu');
                if (submenu) {
                    logger.menuDebug('菜单项有子菜单，显示子菜单内容', target.dataset.action);
                    this.showSubmenuInPlace(target, submenu);
                    return;
                }
                
                // 检查是否是返回按钮
                if (target.dataset.action === 'back') {
                    logger.menuDebug('菜单操作', '返回上级菜单');
                    this.showMainMenu();
                    return;
                }
                
                logger.menuDebug('执行菜单动作', target.dataset.action);
                this.handleMenuAction(target.dataset.action);
            } else {
                logger.warn('菜单点击无效', `target: ${!!target}, hasAction: ${!!target?.dataset?.action}`);
            }
        });
        
        // 菜单滚轮事件
        contextMenu.addEventListener('wheel', (e) => {
            e.stopPropagation();
            // 允许菜单内容滚动，不阻止默认行为
            // 浏览器会自动处理滚动
        });
        
        // 阻止菜单外的滚轮事件影响菜单
        document.addEventListener('wheel', (e) => {
            const menu = document.getElementById('context-menu');
            if (menu && menu.style.display !== 'none' && !menu.contains(e.target)) {
                e.preventDefault();
            }
        });
        
        // 菜单按钮点击事件 - 支持切换菜单显示/隐藏
        const menuButton = document.getElementById('menu-button');
        if (menuButton) {
            menuButton.addEventListener('click', (e) => {
                e.stopPropagation();
                
                const contextMenu = document.getElementById('context-menu');
                const isMenuVisible = contextMenu && contextMenu.style.display !== 'none';
                
                if (isMenuVisible) {
                    // 如果菜单已显示，则隐藏菜单
                    logger.debug('菜单按钮点击', '隐藏右键菜单');
                    this.hideContextMenu();
                } else {
                    // 如果菜单未显示，则显示菜单
                    logger.debug('菜单按钮点击', '显示右键菜单');
                    
                    // 获取按钮位置，在按钮附近显示菜单
                    const rect = menuButton.getBoundingClientRect();
                    const x = rect.right + 5; // 在按钮右侧显示
                    const y = rect.top;
                    
                    this.showContextMenu(x, y);
                }
            });
            logger.debug('菜单按钮事件监听器已添加', 'INIT');
        } else {
            logger.warn('菜单按钮元素未找到', 'INIT');
        }
        
        // 移除了原来的鼠标悬停显示子菜单逻辑，改为点击显示
        
        // 全局键盘监听
        ipcRenderer.on('global-key-press', (event, data) => {
            this.handleKeyPress(data);
        });
        
        // 监听权限检查失败事件
        ipcRenderer.on('permission-check-failed', () => {
            logger.warn('收到权限检查失败通知，显示权限提示', 'PERMISSION');
            this.showPermissionWarning();
        });
        
        // 监听调试信息事件
        ipcRenderer.on('debug-info', (event, debugInfo) => {
            logger.debug('收到调试信息', JSON.stringify(debugInfo));
            this.displayDebugInfo(debugInfo);
        });
        
        // 连接对话框事件
        this.initConnectionDialog();
        
        // 猫猫名字对话框事件
        this.initCatNameDialog();
        
        // 初始化拖拽功能
        this.initDragFunctionality();
        
        // 阻止默认拖拽行为
        document.addEventListener('dragover', (e) => e.preventDefault());
        document.addEventListener('drop', (e) => e.preventDefault());
        
        // 对方猫猫名字按钮点击事件
        const partnerCatNameBtn = document.getElementById('partner-cat-name');
        if (partnerCatNameBtn) {
            partnerCatNameBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.handlePartnerNameClick();
            });
        }
        
        // 监听窗口关闭前事件，确保保存本地缓存
        window.addEventListener('beforeunload', () => {
            if (this.gameState.selectedUserId) {
                this.saveUserLocalCache();
                logger.info('应用退出前保存本地缓存', 'CACHE');
            }
        });
    }
    
    initConnectionDialog() {
        const dialog = document.getElementById('connection-dialog');
        const connectBtn = document.getElementById('connect-btn');
        const cancelBtn = document.getElementById('cancel-btn');
        const serverInput = document.getElementById('server-input');
        
        connectBtn.addEventListener('click', () => {
            const serverAddress = serverInput.value.trim();
            if (serverAddress) {
                this.connectToServer(serverAddress);
                this.hideConnectionDialog();
            }
        });
        
        cancelBtn.addEventListener('click', () => {
            this.hideConnectionDialog();
        });
        
        // 回车键连接
        serverInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                connectBtn.click();
            }
        });
    }
    
    initCatNameDialog() {
        const dialog = document.getElementById('cat-name-dialog');
        const saveCatNameBtn = document.getElementById('save-cat-name-btn');
        const cancelCatNameBtn = document.getElementById('cancel-cat-name-btn');
        const catNameInput = document.getElementById('cat-name-input');
        
        saveCatNameBtn.addEventListener('click', () => {
            const catName = catNameInput.value.trim();
            if (catName && catName.length > 0) {
                this.setCatName(catName);
                this.hideCatNameDialog();
            }
        });
        
        cancelCatNameBtn.addEventListener('click', () => {
            this.hideCatNameDialog();
        });
        
        // 回车键保存
        catNameInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                saveCatNameBtn.click();
            }
        });
    }
    
    initUserSelectDialog() {
        const dialog = document.getElementById('user-select-dialog');
        const selectUserAABtn = document.getElementById('select-user-aa');
        const selectUserBBBtn = document.getElementById('select-user-bb');
        
        // 用户AA选择事件
        selectUserAABtn.addEventListener('click', () => {
            this.selectUser('aa');
        });
        
        // 用户BB选择事件
        selectUserBBBtn.addEventListener('click', () => {
            this.selectUser('bb');
        });
    }
    
    async selectUser(userId) {
        this.gameState.selectedUserId = userId;
        logger.info(`用户选择了身份: ${userId}`, 'USER_SELECT');
        
        // 隐藏用户选择对话框
        const dialog = document.getElementById('user-select-dialog');
        dialog.style.display = 'none';
        
        // 更新猫猫名字显示
        this.gameState.myCatName = `用户 ${userId.toUpperCase()}`;
        
        // 加载用户的本地缓存数据
        await this.loadUserLocalCache(userId);
        
        this.updateUI();
        
        // 显示选择成功通知
        this.showNotification(`已选择用户身份: ${userId.toUpperCase()}`, 'success');
    }
    
    initDragFunctionality() {
        const bongoCat = document.getElementById('bongo-cat');
        let isDragging = false;
        let dragStartX = 0;
        let dragStartY = 0;
        
        bongoCat.addEventListener('mousedown', async (e) => {
            // 只有左键才能拖拽
            if (e.button !== 0) return;
            
            isDragging = true;
            dragStartX = e.screenX;
            dragStartY = e.screenY;
            
            // 添加拖拽样式
            bongoCat.style.cursor = 'grabbing';
            document.body.style.userSelect = 'none';
            
            e.preventDefault();
        });
        
        document.addEventListener('mousemove', async (e) => {
            if (!isDragging) return;
            
            const deltaX = e.screenX - dragStartX;
            const deltaY = e.screenY - dragStartY;
            
            // 通过IPC移动窗口
            await ipcRenderer.invoke('move-window', { deltaX, deltaY });
            
            // 更新拖拽起始点
            dragStartX = e.screenX;
            dragStartY = e.screenY;
        });
        
        document.addEventListener('mouseup', () => {
            if (isDragging) {
                isDragging = false;
                bongoCat.style.cursor = 'grab';
                document.body.style.userSelect = '';
            }
        });
        
        // 设置初始光标样式
        bongoCat.style.cursor = 'grab';
    }
    
    // 移除局域网相关方法
    
    handleCatClick() {
        // 输入频率限制检查
        const currentTime = Date.now();
        if (currentTime - this.inputFrequencyLimit.lastInputTime < this.inputFrequencyLimit.minInterval) {
            this.inputFrequencyLimit.pendingInputs++;
            logger.debug('点击被频率限制', `间隔: ${currentTime - this.inputFrequencyLimit.lastInputTime}ms`);
            return; // 忽略过于频繁的输入
        }
        
        // 更新最后输入时间
        this.inputFrequencyLimit.lastInputTime = currentTime;
        
        // 触发点击动画
        this.playClickAnimation();
        
        // 增加计数器
        this.gameState.myCounter++;
        this.gameState.localCacheCounter++; // 增加本地缓存计数器
        
        // 鼠标点击不再统计，因为没有全局捕获功能
        
        this.updateCounter();
        
        // 实时保存本地缓存
        this.saveUserLocalCache();
        
        // 发送给对方
        this.sendToPartner({
            type: 'click',
            counter: this.gameState.myCounter,
            timestamp: currentTime
        });
        
        // 创建点击特效
        this.createClickEffect();
        
        // 重置待处理输入计数
        if (this.inputFrequencyLimit.pendingInputs > 0) {
            logger.debug('频率限制生效', `忽略了 ${this.inputFrequencyLimit.pendingInputs} 次输入`);
            this.inputFrequencyLimit.pendingInputs = 0;
        }
    }
    
    handleKeyPress(data) {
        // 输入频率限制检查
        const currentTime = Date.now();
        if (currentTime - this.inputFrequencyLimit.lastInputTime < this.inputFrequencyLimit.minInterval) {
            this.inputFrequencyLimit.pendingInputs++;
            logger.debug('按键被频率限制', `按键: ${data.key}, 间隔: ${currentTime - this.inputFrequencyLimit.lastInputTime}ms`);
            return; // 忽略过于频繁的输入
        }
        
        // 更新最后输入时间
        this.inputFrequencyLimit.lastInputTime = currentTime;
        
        // 触发拍打动画
        this.playTapAnimation();
        
        // 新的计数逻辑
        if (this.gameState.connectionMode === 'local' || !this.gameState.isConnected) {
            // 未连接云服务器：更新本地缓存计数器
            this.gameState.localCacheCounter++;
            // myCounter显示总计数（本地缓存 + 云端历史）
            this.gameState.myCounter = this.gameState.localCacheCounter + this.gameState.cloudHistoryCounter;
        }
        // 如果已连接云服务器，本地缓存计数器不再增长，只通过服务器同步更新
        
        // 兼容性：同步更新旧的userStats结构
        this.gameState.userStats.totalTaps = this.gameState.cloudHistoryCounter;
        this.gameState.userStats.localTaps = this.gameState.localCacheCounter;
        
        this.updateCounter();
        
        // 实时保存本地缓存（无论是否连接云服务器都要保存）
        this.saveUserLocalCache();
        
        // 发送给对方
        this.sendToPartner({
            type: 'tap',
            key: data.key,
            counter: this.gameState.myCounter,
            timestamp: currentTime
        });
        
        // 创建拍打特效
        this.createTapEffect();
        
        // 重置待处理输入计数
        if (this.inputFrequencyLimit.pendingInputs > 0) {
            logger.debug('频率限制生效', `忽略了 ${this.inputFrequencyLimit.pendingInputs} 次输入`);
            this.inputFrequencyLimit.pendingInputs = 0;
        }
    }
    
    playTapAnimation() {
        const cat = document.getElementById('bongo-cat');
        const paws = document.getElementById('paws');
        const tail = document.getElementById('cat-tail');
        
        // 移除之前的动画类
        cat.classList.remove('tap-animation');
        paws.classList.remove('paw-tap');
        tail.classList.remove('tail-wag');
        
        // 强制重绘
        cat.offsetHeight;
        
        // 添加动画类
        cat.classList.add('tap-animation');
        paws.classList.add('paw-tap');
        tail.classList.add('tail-wag');
        
        // 清理动画类
        setTimeout(() => {
            cat.classList.remove('tap-animation');
            paws.classList.remove('paw-tap');
        }, 500);
        
        setTimeout(() => {
            tail.classList.remove('tail-wag');
        }, 1000);
    }
    
    playClickAnimation() {
        const cat = document.getElementById('bongo-cat');
        const eyes = document.querySelectorAll('#eye-left, #eye-right');
        
        // 点击动画
        cat.classList.remove('click-animation');
        cat.offsetHeight;
        cat.classList.add('click-animation');
        
        // 眨眼动画
        eyes.forEach(eye => {
            eye.classList.add('eye-blink');
        });
        
        setTimeout(() => {
            cat.classList.remove('click-animation');
            eyes.forEach(eye => {
                eye.classList.remove('eye-blink');
            });
        }, 300);
    }
    
    createTapEffect() {
        const effectsContainer = document.getElementById('tap-effects');
        const effect = document.createElement('div');
        effect.className = 'tap-effect';
        
        // 随机位置
        const x = Math.random() * 150 + 25;
        const y = Math.random() * 150 + 25;
        
        effect.style.left = x + 'px';
        effect.style.top = y + 'px';
        
        effectsContainer.appendChild(effect);
        
        // 移除效果
        setTimeout(() => {
            if (effect.parentNode) {
                effect.parentNode.removeChild(effect);
            }
        }, 600);
    }
    
    createClickEffect() {
        const effectsContainer = document.getElementById('tap-effects');
        
        // 创建多个闪烁效果
        for (let i = 0; i < 5; i++) {
            setTimeout(() => {
                const sparkle = document.createElement('div');
                sparkle.className = 'sparkle-effect';
                
                const x = Math.random() * 180 + 10;
                const y = Math.random() * 180 + 10;
                
                sparkle.style.left = x + 'px';
                sparkle.style.top = y + 'px';
                
                effectsContainer.appendChild(sparkle);
                
                setTimeout(() => {
                    if (sparkle.parentNode) {
                        sparkle.parentNode.removeChild(sparkle);
                    }
                }, 1000);
            }, i * 100);
        }
    }
    
    showContextMenu(x, y) {
        logger.menuDebug('显示右键菜单', `位置: (${x}, ${y})`);
        const menu = document.getElementById('context-menu');
        
        if (!menu) {
            logger.error('右键菜单元素未找到', 'MENU');
            return;
        }
        
        // 右键菜单调试
        logger.debug('右键菜单调试', {
            platform: navigator.platform,
            userAgent: navigator.userAgent,
            menuExists: !!menu,
            menuHTML: menu ? menu.innerHTML.substring(0, 100) : 'N/A'
        });
        
        menu.style.display = 'block';
        menu.style.left = x + 'px';
        menu.style.top = y + 'px';
        
        // 强制重绘
        menu.offsetHeight;
        
        // 动态调整菜单滚动设置
        this.adjustMenuScrolling(menu);
        
        // 确保菜单在屏幕内
        const rect = menu.getBoundingClientRect();
        const screenWidth = window.innerWidth;
        const screenHeight = window.innerHeight;
        
        logger.debug('菜单位置调整', `原始: (${x}, ${y}), 屏幕: ${screenWidth}x${screenHeight}, 菜单: ${rect.width}x${rect.height}`);
        
        // 迷你尺寸下的特殊处理
        if (this.config.size === 'mini') {
            // 迷你尺寸下，菜单应该显示在窗口内部，避免超出边界
            const margin = 2;
            let newLeft = Math.max(margin, Math.min(x, screenWidth - rect.width - margin));
            let newTop = Math.max(margin, Math.min(y, screenHeight - rect.height - margin));
            
            menu.style.left = newLeft + 'px';
            menu.style.top = newTop + 'px';
            logger.debug('迷你尺寸菜单位置调整', `(${x}, ${y}) -> (${newLeft}, ${newTop})`);
        } else {
            // 正常和大尺寸的处理
            if (rect.right > screenWidth) {
                const newLeft = screenWidth - rect.width - 10;
                menu.style.left = newLeft + 'px';
                logger.debug('调整菜单水平位置', `${x} -> ${newLeft}`);
            }
            
            if (rect.bottom > screenHeight) {
                const newTop = screenHeight - rect.height - 10;
                menu.style.top = newTop + 'px';
                logger.debug('调整菜单垂直位置', `${y} -> ${newTop}`);
            }
        }
        
        logger.menuDebug('右键菜单已显示');
    }
    
    hideContextMenu() {
        logger.menuDebug('隐藏右键菜单');
        const menu = document.getElementById('context-menu');
        
        if (!menu) {
            logger.error('右键菜单元素未找到', 'MENU');
            return;
        }
        
        menu.style.display = 'none';
        
        // 同时隐藏所有子菜单
        const submenus = menu.querySelectorAll('.submenu');
        submenus.forEach(sub => {
            sub.classList.remove('show');
        });
        
        logger.menuDebug('右键菜单已隐藏');
    }
    
    async handleMenuAction(action) {
        logger.menuDebug('开始处理菜单动作', action);
        this.hideContextMenu();
        
        switch (action) {
            case 'size-mini':
                logger.menuDebug('执行尺寸调整', 'mini');
                await this.updateConfig({ size: 'mini' });
                break;
            case 'size-normal':
                logger.menuDebug('执行尺寸调整', 'normal');
                await this.updateConfig({ size: 'normal' });
                break;
            case 'size-large':
                logger.menuDebug('执行尺寸调整', 'large');
                await this.updateConfig({ size: 'large' });
                break;
                
            case 'mode-local':
                logger.menuDebug('切换连接模式', 'local');
                this.setConnectionMode('local');
                break;
            // 移除局域网连接模式
            case 'mode-cloud':
                logger.menuDebug('切换连接模式', 'cloud');
                this.showConnectionDialog('云服务器连接', 'your-server.com:12345');
                break;
                
            case 'toggle-top':
                logger.menuDebug('切换置顶状态', `当前: ${this.config.alwaysOnTop}`);
                await this.updateConfig({ alwaysOnTop: !this.config.alwaysOnTop });
                break;
            case 'clear-cache':
                logger.menuDebug('清空缓存');
                await this.clearAllCache();
                break;
            case 'cat-name':
                logger.menuDebug('打开猫猫名字设置对话框');
                this.showCatNameDialog();
                break;
            case 'opacity':
                logger.menuDebug('打开透明度对话框');
                this.showOpacityDialog();
                break;
            case 'debug-panel':
                logger.menuDebug('打开调试面板');
                this.showDebugPanel();
                break;
            case 'view-stats':
                logger.menuDebug('查看统计数据');
                this.showStatsDialog();
                break;
                
            case 'quit':
                logger.menuDebug('退出应用');
                await ipcRenderer.invoke('quit-app');
                break;
            default:
                logger.warn('未知的菜单动作', action);
        }
    }
    
    showConnectionDialog(title, placeholder) {
        const dialog = document.getElementById('connection-dialog');
        const titleEl = document.getElementById('dialog-title');
        const input = document.getElementById('server-input');
        
        titleEl.textContent = title;
        input.placeholder = placeholder;
        input.value = '';
        dialog.style.display = 'flex';
        
        setTimeout(() => input.focus(), 100);
    }
    
    hideConnectionDialog() {
        const dialog = document.getElementById('connection-dialog');
        dialog.style.display = 'none';
    }
    
    showCatNameDialog() {
        const dialog = document.getElementById('cat-name-dialog');
        const input = document.getElementById('cat-name-input');
        
        input.value = this.gameState.myCatName;
        dialog.style.display = 'flex';
        
        setTimeout(() => input.focus(), 100);
    }
    
    hideCatNameDialog() {
        const dialog = document.getElementById('cat-name-dialog');
        dialog.style.display = 'none';
    }
    
    showStatsDialog() {
        let message = `📊 统计数据\n\n`;
        
        if (this.gameState.connectionMode === 'local') {
            message += `⌨️ 本地敲击数: ${this.gameState.localCacheCounter}\n`;
            message += `💾 总计数: ${this.gameState.myCounter}\n`;
        } else {
            message += `⌨️ 总敲击数: ${this.gameState.myCounter}\n\n`;
            message += `☁️ 云端历史数据: ${this.gameState.cloudHistoryCounter}\n`;
            message += `💾 本地缓存数据: ${this.gameState.localCacheCounter}\n`;
            
            const connectionStatus = this.gameState.isConnected ? '已连接' : '未连接';
            message += `🌐 连接状态: ${connectionStatus}\n`;
            
            if (this.gameState.lastSyncTime) {
                const syncTime = new Date(this.gameState.lastSyncTime).toLocaleString();
                message += `\n🕒 上次同步: ${syncTime}`;
            }
        }
        
        this.showNotification(message, 'info');
    }
    
    setCatName(name) {
        this.gameState.myCatName = name;
        this.updateCounter(); // 立即更新显示
        this.showNotification(`猫猫名字已设置为: ${name}`);
        
        // 重置自己的已读状态
        const myNameBtn = document.getElementById('my-cat-name');
        if (myNameBtn) {
            myNameBtn.classList.remove('confirmed');
        }
        
        // 如果已连接，发送名字更新给对方
        if (this.gameState.isConnected) {
            this.sendToPartner({
                type: 'name-update',
                name: name
            });
        }
        
        logger.debug('猫猫名字已更新', `新名字: ${name}`);
    }
    
    showOpacityDialog() {
        // 创建透明度调节对话框
        const existingDialog = document.getElementById('opacity-dialog');
        if (existingDialog) {
            existingDialog.remove();
        }
        
        const dialog = document.createElement('div');
        dialog.id = 'opacity-dialog';
        dialog.className = 'dialog';
        dialog.innerHTML = `
            <div class="dialog-content">
                <h3>透明度调节</h3>
                <div class="dialog-body">
                    <label for="opacity-slider">透明度: <span id="opacity-value">${Math.round(this.config.opacity * 100)}%</span></label>
                    <input type="range" id="opacity-slider" min="10" max="100" value="${this.config.opacity * 100}" step="5">
                    <div class="dialog-buttons">
                        <button id="opacity-apply-btn" class="btn btn-primary">应用</button>
                        <button id="opacity-cancel-btn" class="btn btn-secondary">取消</button>
                    </div>
                </div>
            </div>
        `;
        
        document.body.appendChild(dialog);
        
        const slider = document.getElementById('opacity-slider');
        const valueDisplay = document.getElementById('opacity-value');
        const applyBtn = document.getElementById('opacity-apply-btn');
        const cancelBtn = document.getElementById('opacity-cancel-btn');
        
        // 实时更新显示值
        slider.addEventListener('input', () => {
            valueDisplay.textContent = slider.value + '%';
        });
        
        // 应用透明度
        applyBtn.addEventListener('click', async () => {
            const opacity = parseFloat(slider.value) / 100;
            await this.updateConfig({ opacity });
            this.hideOpacityDialog();
            this.showNotification(`透明度已设置为 ${slider.value}%`);
        });
        
        // 取消
        cancelBtn.addEventListener('click', () => {
            this.hideOpacityDialog();
        });
        
        dialog.style.display = 'flex';
    }
    
    hideOpacityDialog() {
        const dialog = document.getElementById('opacity-dialog');
        if (dialog) {
            dialog.remove();
        }
    }
    
    showSubmenuInPlace(parentItem, submenu) {
        const contextMenu = document.getElementById('context-menu');
        const submenuItems = submenu.querySelectorAll('.menu-item');
        
        // 保存原始菜单内容
        if (!this.originalMenuContent) {
            this.originalMenuContent = contextMenu.innerHTML;
        }
        
        // 创建新的菜单内容
        let newMenuHTML = '<div class="menu-item" data-action="back">← 返回</div>';
        
        submenuItems.forEach(item => {
            newMenuHTML += item.outerHTML;
        });
        
        contextMenu.innerHTML = newMenuHTML;
        
        // 调整子菜单的滚动设置
        this.adjustMenuScrolling(contextMenu);
        
        logger.menuDebug('子菜单已在原位置显示');
    }
    
    showMainMenu() {
        const contextMenu = document.getElementById('context-menu');
        
        if (this.originalMenuContent) {
            contextMenu.innerHTML = this.originalMenuContent;
            // 重新调整滚动设置
            this.adjustMenuScrolling(contextMenu);
            logger.menuDebug('已返回主菜单');
        }
    }
    
    adjustMenuScrolling(menu) {
        // 获取当前窗口高度
        const windowHeight = window.innerHeight;
        
        // 基于窗口高度动态计算最大菜单高度（留出边距）
        const margin = 40; // 上下边距
        const maxHeight = Math.max(150, windowHeight - margin); // 最小150px，最大为窗口高度减去边距
        
        // 临时显示菜单以获取实际高度
        const originalDisplay = menu.style.display;
        const originalMaxHeight = menu.style.maxHeight;
        
        menu.style.display = 'block';
        menu.style.maxHeight = 'none';
        
        const actualHeight = menu.scrollHeight;
        
        // 恢复原始显示状态
        menu.style.display = originalDisplay;
        
        // 根据实际高度决定是否需要滚动
        if (actualHeight > maxHeight) {
            menu.style.maxHeight = maxHeight + 'px';
            menu.style.overflowY = 'auto';
            logger.debug('菜单滚动已启用', `实际高度: ${actualHeight}px, 最大高度: ${maxHeight}px, 窗口高度: ${windowHeight}px`);
        } else {
            menu.style.maxHeight = 'none';
            menu.style.overflowY = 'visible';
            logger.debug('菜单滚动已禁用', `实际高度: ${actualHeight}px, 最大高度: ${maxHeight}px, 窗口高度: ${windowHeight}px`);
        }
    }
    
    async updateConfig(newConfig) {
        this.config = await ipcRenderer.invoke('update-config', newConfig);
        this.updateUI();
    }
    
    updateUI() {
        // 更新计数器显示
        this.updateCounter();
        
        // 更新连接状态
        this.updateConnectionStatus();
        
        // 更新body类名以适配不同尺寸的菜单
        this.updateBodySizeClass();
    }
    
    updateBodySizeClass() {
        const body = document.body;
        // 移除所有尺寸类
        body.classList.remove('size-mini', 'size-normal', 'size-large');
        // 添加当前尺寸类
        body.classList.add(`size-${this.config.size}`);
    }
    
    updateCounter() {
        document.getElementById('my-counter').textContent = this.gameState.myCounter;
        document.getElementById('partner-counter').textContent = this.gameState.partnerCounter;
        
        // 更新猫猫名字显示
        document.getElementById('my-cat-name').textContent = this.gameState.myCatName;
        document.getElementById('partner-cat-name').textContent = this.gameState.partnerCatName;
        
        // 更新对方计数器显示状态 - 只有在有真实对方时才显示
        const partnerCounterDisplay = document.getElementById('partner-counter-display');
        const hasRealPartner = this.gameState.isConnected && 
                              this.gameState.partnerName && 
                              this.gameState.partnerName !== '对方的猫猫';
        partnerCounterDisplay.style.display = hasRealPartner ? 'block' : 'none';
    }
    
    updateConnectionStatus() {
        const statusEl = document.getElementById('connection-status');
        const iconEl = statusEl.querySelector('.status-icon');
        const textEl = statusEl.querySelector('.status-text');
        
        // 移除所有状态类
        statusEl.classList.remove('connected', 'connecting', 'disconnected');
        
        switch (this.gameState.connectionMode) {
            case 'local':
                iconEl.textContent = '';
                textEl.textContent = '单机模式';
                break;
            case 'lan':
                iconEl.textContent = '';
                textEl.textContent = this.gameState.isConnected ? '局域网已连接' : '局域网断开';
                statusEl.classList.add(this.gameState.isConnected ? 'connected' : 'disconnected');
                break;
            case 'cloud':
                iconEl.textContent = '';
                textEl.textContent = this.gameState.isConnected ? '云服务连接' : '云服务断开';
                statusEl.classList.add(this.gameState.isConnected ? 'connected' : 'disconnected');
                break;
        }
    }
    
    setConnectionMode(mode) {
        if (this.socket) {
            this.socket.disconnect();
            this.socket = null;
        }
        
        this.gameState.connectionMode = mode;
        this.gameState.isConnected = false;
        this.hidePartnerCat();
        this.updateConnectionStatus();
        
        this.showNotification(`已切换到${mode === 'local' ? '单机' : '云服务器'}模式`);
    }
    
    connectToServer(address) {
        if (this.gameState.connectionMode === 'lan') {
            // 局域网连接逻辑在startLANMode中处理
            return;
        }
        
        const mode = this.gameState.connectionMode === 'mode-lan' ? 'lan' : 'cloud';
        this.gameState.connectionMode = mode;
        
        this.showNotification('正在连接...', 'warning');
        this.updateConnectionStatus();
        
        try {
            // 解析地址
            const [host, port] = address.split(':');
            const url = `http://${host}:${port || '12345'}`;
            
            this.socket = io(url, {
                timeout: 10000,
                reconnection: true,
                reconnectionAttempts: this.maxReconnectAttempts,
                reconnectionDelay: this.reconnectInterval
            });
            
            this.socket.on('connect', () => {
                this.gameState.isConnected = true;
                this.reconnectAttempts = 0;
                this.updateConnectionStatus();
                this.showNotification('连接成功！', 'success');
                
                // 检查是否已选择用户ID
                if (!this.gameState.selectedUserId) {
                    this.showNotification('请先选择用户身份', 'error');
                    this.socket.disconnect();
                    return;
                }
                
                // 发送初始状态和本地缓存数据进行同步
                this.socket.emit('join', {
                    name: this.gameState.myCatName || require('os').hostname(),
                    counter: this.gameState.myCounter,
                    userId: this.gameState.selectedUserId, // 使用用户选择的ID
                    localCacheData: {
                        taps: this.gameState.localCacheCounter // 只发送未同步到服务器的增量数据
                    }
                });
                
                logger.info(`连接服务器成功，发送增量数据: ${this.gameState.localCacheCounter} 次点击`, 'SYNC');
                
                // 重连时重置对方信息，等待真实的partner-joined事件
                this.gameState.partnerName = '对方的猫猫';
                this.gameState.partnerCatName = '对方的猫猫';
                this.gameState.partnerCounter = 0;
                this.hidePartnerCat();
                this.updateCounter();
            });
            
            this.socket.on('disconnect', () => {
                this.gameState.isConnected = false;
                this.hidePartnerCat();
                this.updateConnectionStatus();
                this.showNotification('连接断开', 'error');
            });
            
            this.socket.on('partner-action', (data) => {
                this.handlePartnerAction(data);
            });
            
            this.socket.on('partner-joined', (data) => {
                this.gameState.partnerName = data.name || '对方的猫猫';
                this.gameState.partnerCatName = data.name || '对方的猫猫';
                this.gameState.partnerCounter = data.counter || 0;
                this.showPartnerCat();
                this.updateCounter();
                this.showNotification(`${this.gameState.partnerName} 已连接`);
            });
            
            this.socket.on('partner-left', (data) => {
                // 重置对方信息
                this.gameState.partnerName = '对方的猫猫';
                this.gameState.partnerCatName = '对方的猫猫';
                this.gameState.partnerCounter = 0;
                
                this.hidePartnerCat();
                this.updateCounter();
                
                const partnerName = data && data.name ? data.name : '对方';
                this.showNotification(`${partnerName} 已断开连接`);
            });
            
            // 监听服务器统计数据更新
            this.socket.on('stats-update', (data) => {
                this.handleStatsUpdate(data);
            });
            
            // 监听云端缓存清空结果
            this.socket.on('cache-cleared', (data) => {
                if (data.success) {
                    this.showNotification(data.message || '云端缓存已清空', 'success');
                    logger.info(`云端缓存清空成功 - 用户ID: ${data.userId}`, 'CACHE');
                } else {
                    this.showNotification(data.message || '清空云端缓存失败', 'error');
                    logger.error(`云端缓存清空失败 - 用户ID: ${data.userId}, 错误: ${data.message}`, 'CACHE');
                }
            });
            
            this.socket.on('connect_error', (error) => {
                console.error('连接错误:', error);
                this.showNotification('连接失败，请检查服务器地址', 'error');
            });
            
        } catch (error) {
            console.error('连接失败:', error);
            this.showNotification('连接失败，请检查服务器地址', 'error');
        }
    }
    
    sendToPartner(data) {
        console.log('发送动作到对方:', {
            connectionMode: this.gameState.connectionMode,
            isConnected: this.gameState.isConnected,
            data: data
        });
        
        if (this.socket && this.gameState.isConnected) {
            console.log('通过云服务器发送动作');
            this.socket.emit('action', data);
        } else {
            console.log('无法发送动作 - 未连接或连接模式不正确');
        }
    }
    
    handlePartnerNameClick() {
        // 点击对方名字按钮，发送确认消息
        if (this.gameState.isConnected) {
            this.sendToPartner({
                type: 'name-confirm',
                confirmedName: this.gameState.partnerCatName
            });
            
            // 设置自己这边的已读状态
            const partnerNameBtn = document.getElementById('partner-cat-name');
            if (partnerNameBtn) {
                partnerNameBtn.classList.add('confirmed');
            }
            
            this.showNotification(`已确认对方名字: ${this.gameState.partnerCatName}`);
            logger.debug('发送名字确认', `确认名字: ${this.gameState.partnerCatName}`);
        }
    }
    
    handlePartnerAction(data) {
        console.log('收到对方动作:', data);
        
        switch (data.type) {
            case 'click':
                this.gameState.partnerCounter = data.counter;
                this.animatePartnerCat('click');
                console.log('对方点击动作，计数器更新为:', data.counter);
                break;
            case 'tap':
                this.gameState.partnerCounter = data.counter;
                this.animatePartnerCat('tap');
                console.log('对方敲击动作，计数器更新为:', data.counter);
                break;
            case 'name-update':
                // 确保name存在且不为undefined
                const newName = data.name || '对方的猫猫';
                this.gameState.partnerName = newName;
                this.gameState.partnerCatName = newName;
                // 重置已读状态
                const partnerNameBtn = document.getElementById('partner-cat-name');
                if (partnerNameBtn) {
                    partnerNameBtn.classList.remove('confirmed');
                }
                this.showNotification(`对方猫猫改名为: ${newName}`);
                console.log('对方名字更新为:', newName);
                break;
            case 'name-confirm':
                // 收到对方的名字确认
                const myNameBtn = document.getElementById('my-cat-name');
                if (myNameBtn) {
                    myNameBtn.classList.add('confirmed');
                }
                // 显示自己的名字而不是对方传过来的名字
                const myName = this.gameState.myCatName || '我的猫猫';
                this.showNotification(`对方已确认你的名字: ${myName}`);
                console.log('收到对方名字确认，我的名字:', myName);
                break;
        }
        this.updateCounter();
    }
    
    handleStatsUpdate(data) {
        // 更新用户统计数据
        if (data.userId && data.stats) {
            // 更新云端历史数据计数器
            this.gameState.cloudHistoryCounter = data.stats.totalTaps || 0;
            this.gameState.lastSyncTime = Date.now();
            
            // 连接成功后，本地缓存数据已同步到服务器，清空本地缓存计数器
            this.gameState.localCacheCounter = 0;
            
            // myCounter显示总计数（本地缓存 + 云端历史）
            this.gameState.myCounter = this.gameState.localCacheCounter + this.gameState.cloudHistoryCounter;
            
            // 兼容性：同步更新旧的userStats结构
            this.gameState.userStats.userId = data.userId;
            this.gameState.userStats.totalTaps = this.gameState.cloudHistoryCounter;
            this.gameState.userStats.localTaps = this.gameState.localCacheCounter;
            this.gameState.userStats.lastSyncTime = this.gameState.lastSyncTime;
            
            // 更新UI显示
            this.updateCounter();
            
            // 保存更新后的数据到本地缓存
            this.saveUserLocalCache();
            
            logger.info(`统计数据已更新 - 云端历史: ${this.gameState.cloudHistoryCounter}, 本地缓存已清零: ${this.gameState.localCacheCounter}, 总显示: ${this.gameState.myCounter}`, 'SYNC');
        }
    }
    
    showPartnerCat() {
        const partnerCat = document.getElementById('partner-cat');
        const partnerCounterDisplay = document.getElementById('partner-counter-display');
        
        console.log('显示对方猫猫 - 连接状态:', this.gameState.isConnected, '对方名字:', this.gameState.partnerName);
        
        // 只要连接成功就显示对方猫猫，不需要等待对方名字更新
        if (this.gameState.isConnected) {
            partnerCat.style.display = 'block';
            partnerCounterDisplay.style.display = 'block';
            
            // 添加partner-joined类来触发联机模式下的样式调整
            document.body.classList.add('partner-joined');
            
            console.log('对方猫猫已显示');
        }
    }
    
    hidePartnerCat() {
        const partnerCat = document.getElementById('partner-cat');
        const partnerCounterDisplay = document.getElementById('partner-counter-display');
        
        partnerCat.style.display = 'none';
        partnerCounterDisplay.style.display = 'none';
        
        // 移除partner-joined类，恢复单机模式样式
        document.body.classList.remove('partner-joined');
    }
    
    animatePartnerCat(type) {
        const partnerCat = document.getElementById('partner-cat');
        
        if (!partnerCat) {
            console.error('对方猫猫元素未找到');
            return;
        }
        
        console.log('开始对方猫猫动画:', type, '元素可见性:', partnerCat.style.display);
        
        // 移除现有动画类
        partnerCat.classList.remove('tap-animation', 'click-animation');
        partnerCat.offsetHeight; // 强制重绘
        
        // 添加新动画类
        if (type === 'tap') {
            partnerCat.classList.add('tap-animation');
            console.log('添加tap-animation类');
        } else if (type === 'click') {
            partnerCat.classList.add('click-animation');
            console.log('添加click-animation类');
        }
        
        // 清理动画类
        setTimeout(() => {
            partnerCat.classList.remove('tap-animation', 'click-animation');
            console.log('清理动画类');
        }, 500);
    }
    
    showNotification(message, type = 'info') {
        const notification = document.getElementById('notification');
        const text = document.getElementById('notification-text');
        
        text.textContent = message;
        notification.className = `notification ${type}`;
        notification.style.display = 'block';
        
        setTimeout(() => {
            notification.style.display = 'none';
        }, 3000);
    }
    
    startAnimationLoop() {
        // 定期眨眼动画
        setInterval(() => {
            if (Math.random() < 0.1) { // 10% 概率眨眼
                const eyes = document.querySelectorAll('#eye-left, #eye-right');
                eyes.forEach(eye => {
                    eye.classList.add('eye-blink');
                    setTimeout(() => {
                        eye.classList.remove('eye-blink');
                    }, 300);
                });
            }
        }, 3000);
        
        // 定期尾巴摆动
        setInterval(() => {
            if (Math.random() < 0.2) { // 20% 概率摆尾巴
                const tail = document.getElementById('cat-tail');
                tail.classList.add('tail-wag');
                setTimeout(() => {
                    tail.classList.remove('tail-wag');
                }, 1000);
            }
        }, 5000);
    }
    
    // 权限检查相关方法
    async checkPermissionStatus() {
        try {
            const hasPermission = await ipcRenderer.invoke('check-accessibility-permission');
            logger.info('权限检查结果', `辅助功能权限: ${hasPermission}`);
            
            if (!hasPermission) {
                this.showPermissionWarning();
            }
            
            return hasPermission;
        } catch (error) {
            logger.error('权限检查失败', error.message);
            return false;
        }
    }
    
    showPermissionWarning() {
        // 创建权限提示元素
        const warningEl = document.createElement('div');
        warningEl.id = 'permission-warning';
        warningEl.className = 'permission-warning';
        warningEl.innerHTML = `
            <div class="warning-content">
                <div class="warning-icon">⚠️</div>
                <div class="warning-text">
                    <div class="warning-title">需要辅助功能权限</div>
                    <div class="warning-desc">键盘监听功能需要辅助功能权限才能正常工作</div>
                </div>
                <div class="warning-actions">
                    <button id="grant-permission-btn" class="permission-btn primary">授权权限</button>
                    <button id="dismiss-warning-btn" class="permission-btn secondary">稍后设置</button>
                </div>
            </div>
        `;
        
        document.body.appendChild(warningEl);
        
        // 绑定事件
        document.getElementById('grant-permission-btn').addEventListener('click', () => {
            this.requestPermission();
        });
        
        document.getElementById('dismiss-warning-btn').addEventListener('click', () => {
            this.hidePermissionWarning();
        });
        
        logger.info('显示权限警告提示', 'PERMISSION');
    }
    
    hidePermissionWarning() {
        const warningEl = document.getElementById('permission-warning');
        if (warningEl) {
            warningEl.remove();
        }
    }

    // 本地缓存相关方法
    async loadUserLocalCache(userId) {
        try {
            const cacheData = await ipcRenderer.invoke('load-user-cache', userId);
            if (cacheData) {
                // 新格式：分别加载各个计数器
                if (cacheData.localCacheCounter !== undefined) {
                    this.gameState.localCacheCounter = cacheData.localCacheCounter;
                    this.gameState.cloudHistoryCounter = cacheData.cloudHistoryCounter || 0;
                    this.gameState.myCounter = cacheData.totalDisplayCounter || (this.gameState.localCacheCounter + this.gameState.cloudHistoryCounter);
                    logger.info(`加载用户 ${userId} 的本地缓存: 增量=${this.gameState.localCacheCounter}, 云端=${this.gameState.cloudHistoryCounter}, 总计=${this.gameState.myCounter}`, 'CACHE');
                } 
                // 兼容旧格式：localTaps字段
                else if (cacheData.localTaps !== undefined) {
                    // 旧格式存储的是总显示计数，全部作为本地缓存增量处理
                    this.gameState.localCacheCounter = cacheData.localTaps;
                    this.gameState.cloudHistoryCounter = 0;
                    this.gameState.myCounter = this.gameState.localCacheCounter;
                    logger.info(`加载用户 ${userId} 的旧格式本地缓存: ${cacheData.localTaps} 次点击（作为增量处理）`, 'CACHE');
                }
                else {
                    // 缓存文件存在但格式不正确，初始化为0
                    this.initializeCounters();
                    logger.info(`用户 ${userId} 缓存格式不正确，初始化为0`, 'CACHE');
                }
            } else {
                // 如果没有缓存数据，初始化为0
                this.initializeCounters();
                logger.info(`用户 ${userId} 没有本地缓存数据，初始化为0`, 'CACHE');
            }
        } catch (error) {
            logger.error('加载本地缓存失败', error.message);
            this.initializeCounters();
        }
    }

    initializeCounters() {
        this.gameState.localCacheCounter = 0;
        this.gameState.cloudHistoryCounter = 0;
        this.gameState.myCounter = 0;
    }

    async saveUserLocalCache() {
        if (!this.gameState.selectedUserId) {
            return;
        }
        
        try {
            const cacheData = {
                localCacheCounter: this.gameState.localCacheCounter, // 未同步到服务器的增量数据
                totalDisplayCounter: this.gameState.myCounter, // 当前显示的总计数器值
                cloudHistoryCounter: this.gameState.cloudHistoryCounter, // 云端历史数据
                lastSyncTime: Date.now()
            };
            await ipcRenderer.invoke('save-user-cache', this.gameState.selectedUserId, cacheData);
            logger.debug(`保存用户 ${this.gameState.selectedUserId} 的本地缓存: 增量=${cacheData.localCacheCounter}, 总计=${cacheData.totalDisplayCounter}`, 'CACHE');
        } catch (error) {
            logger.error('保存本地缓存失败', error.message);
        }
    }
    

    
    async clearAllCache() {
        if (!this.gameState.selectedUserId) {
            this.showNotification('请先选择用户身份', 'warning');
            return;
        }
        
        try {
            // 清空本地缓存
            await ipcRenderer.invoke('clear-user-cache', this.gameState.selectedUserId);
            this.gameState.localCacheCounter = 0;
            
            // 如果连接到云服务器，也清空云端缓存
            if (this.gameState.connectionMode === 'cloud' && this.socket && this.socket.connected) {
                this.socket.emit('clear-cache', { userId: this.gameState.selectedUserId });
                this.gameState.cloudHistoryCounter = 0;
            }
            
            // 重置当前计数器
            this.gameState.myCounter = 0;
            this.updateCounter();
            
            this.showNotification('所有缓存已清空，计数器已重置', 'success');
            logger.info(`清空用户 ${this.gameState.selectedUserId} 所有缓存成功`, 'CACHE');
        } catch (error) {
            this.showNotification('清空缓存失败', 'error');
            logger.error(`清空用户 ${this.gameState.selectedUserId} 所有缓存失败: ${error.message}`, 'CACHE');
        }
    }
    
    async requestPermission() {
        try {
            const hasPermission = await ipcRenderer.invoke('request-accessibility-permission');
            
            if (hasPermission) {
                this.hidePermissionWarning();
                this.showNotification('权限授权成功！键盘监听功能已启用', 'success');
                logger.info('权限授权成功', 'PERMISSION');
            } else {
                this.showNotification('请在系统设置中手动授权辅助功能权限', 'warning');
                logger.warn('权限授权失败或被拒绝', 'PERMISSION');
            }
        } catch (error) {
            logger.error('权限请求失败', error.message);
            this.showNotification('权限请求失败，请手动设置', 'error');
        }
    }
    
    async openAccessibilitySettings() {
        try {
            await ipcRenderer.invoke('open-accessibility-settings');
            logger.info('打开辅助功能设置', 'PERMISSION');
        } catch (error) {
            logger.error('打开设置失败', error.message);
        }
    }
    
    // 调试相关方法
    
    async showDebugPanel() {
        // 获取调试信息
        const debugInfo = await ipcRenderer.invoke('get-debug-info');
        
        // 创建调试面板
        const panel = document.createElement('div');
        panel.id = 'debug-panel';
        panel.className = 'debug-panel';
        
        panel.innerHTML = `
            <div class="debug-content">
                <div class="debug-header">
                    <h3>🐛 调试信息</h3>
                    <button id="close-debug-btn" class="close-btn">×</button>
                </div>
                <div class="debug-body">
                    <div class="debug-section">
                        <h4>系统信息</h4>
                        <div class="debug-item">平台: ${debugInfo.platform}</div>
                        <div class="debug-item">调试模式: ${debugInfo.debugMode ? '开启' : '关闭'}</div>
                        <div class="debug-item">应用版本: ${debugInfo.appVersion}</div>
                        <div class="debug-item">Electron版本: ${debugInfo.electronVersion}</div>
                        <div class="debug-item">Node版本: ${debugInfo.nodeVersion}</div>
                    </div>
                    
                    <div class="debug-section">
                        <h4>键盘监听状态</h4>
                        <div class="debug-item status-${debugInfo.keyboardListenerExists ? 'good' : 'bad'}">
                            监听器存在: ${debugInfo.keyboardListenerExists ? '是' : '否'}
                        </div>
                        <div class="debug-item status-${debugInfo.keyboardListenerStatus === 'active' ? 'good' : 'bad'}">
                            监听器状态: ${debugInfo.keyboardListenerStatus}
                        </div>
                        <div class="debug-item status-${debugInfo.hasPermission ? 'good' : 'bad'}">
                            辅助功能权限: ${debugInfo.hasPermission ? '已授权' : '未授权'}
                        </div>
                    </div>
                    
                    <div class="debug-section">
                        <h4>测试功能</h4>
                        <button id="test-keyboard-btn" class="debug-test-btn">测试键盘监听器</button>
                        <button id="test-permission-btn" class="debug-test-btn">重新检查权限</button>
                        <button id="show-logs-btn" class="debug-test-btn">显示日志</button>
                    </div>
                    
                    <div class="debug-section">
                        <h4>实时状态</h4>
                        <div id="debug-realtime" class="debug-realtime">
                            <div>等待键盘输入...</div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        
        // 添加样式 - 响应式尺寸
        const windowWidth = window.innerWidth;
        const windowHeight = window.innerHeight;
        
        // 根据窗口大小计算合适的面板尺寸
        let panelWidth, panelHeight;
        if (windowWidth <= 150) {
            // mini 尺寸
            panelWidth = Math.min(windowWidth * 0.9, 120);
            panelHeight = Math.min(windowHeight * 0.8, 100);
        } else if (windowWidth <= 250) {
            // normal 尺寸
            panelWidth = Math.min(windowWidth * 0.85, 200);
            panelHeight = Math.min(windowHeight * 0.75, 160);
        } else {
            // large 尺寸
            panelWidth = Math.min(windowWidth * 0.8, 300);
            panelHeight = Math.min(windowHeight * 0.7, 240);
        }
        
        panel.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            width: ${panelWidth}px;
            max-height: ${panelHeight}px;
            background: white;
            border: 2px solid #333;
            border-radius: 10px;
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
            z-index: 10001;
            overflow: hidden;
        `;
        
        document.body.appendChild(panel);
        
        // 绑定事件
        document.getElementById('close-debug-btn').addEventListener('click', () => {
            panel.remove();
        });
        
        document.getElementById('test-keyboard-btn').addEventListener('click', async () => {
            const result = await ipcRenderer.invoke('test-keyboard-listener');
            this.updateDebugRealtime(`键盘测试结果: ${JSON.stringify(result)}`);
        });
        
        document.getElementById('test-permission-btn').addEventListener('click', async () => {
            const hasPermission = await ipcRenderer.invoke('check-accessibility-permission');
            this.updateDebugRealtime(`权限检查结果: ${hasPermission ? '已授权' : '未授权'}`);
        });
        
        document.getElementById('show-logs-btn').addEventListener('click', () => {
            this.showLogViewer();
        });
        
        // 监听键盘事件用于实时显示
        const keyListener = (event, data) => {
            this.updateDebugRealtime(`检测到按键: ${data.key} (${new Date(data.timestamp).toLocaleTimeString()})`);
        };
        
        ipcRenderer.on('global-key-press', keyListener);
        
        // 面板关闭时移除监听器
        const originalRemove = panel.remove.bind(panel);
        panel.remove = () => {
            ipcRenderer.removeListener('global-key-press', keyListener);
            originalRemove();
        };
    }
    
    updateDebugRealtime(message) {
        const realtimeEl = document.getElementById('debug-realtime');
        if (realtimeEl) {
            const time = new Date().toLocaleTimeString();
            realtimeEl.innerHTML = `<div>[${time}] ${message}</div>` + realtimeEl.innerHTML;
            
            // 只保留最近10条记录
            const items = realtimeEl.children;
            while (items.length > 10) {
                realtimeEl.removeChild(items[items.length - 1]);
            }
        }
    }
    
    displayDebugInfo(debugInfo) {
        console.log('调试信息:', debugInfo);
        
        // 如果调试面板打开，更新信息
        const panel = document.getElementById('debug-panel');
        if (panel) {
            this.updateDebugRealtime(`收到调试信息: ${JSON.stringify(debugInfo)}`);
        }
    }
    
    showLogViewer() {
        // 创建日志查看器
        const logViewer = document.createElement('div');
        logViewer.id = 'log-viewer';
        logViewer.className = 'log-viewer';
        
        logViewer.innerHTML = `
            <div class="log-content">
                <div class="log-header">
                    <h3>📋 应用日志</h3>
                    <button id="close-log-btn" class="close-btn">×</button>
                </div>
                <div class="log-body">
                    <div id="log-display">加载日志中...</div>
                </div>
            </div>
        `;
        
        logViewer.style.cssText = `
            position: fixed;
            top: 10%;
            left: 10%;
            width: 80%;
            height: 80%;
            background: #1e1e1e;
            color: #fff;
            border-radius: 10px;
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);
            z-index: 10002;
            overflow: hidden;
        `;
        
        document.body.appendChild(logViewer);
        
        // 绑定关闭事件
        document.getElementById('close-log-btn').addEventListener('click', () => {
            logViewer.remove();
        });
        
        // 模拟显示日志（实际应该从后端获取）
        setTimeout(() => {
            const logDisplay = document.getElementById('log-display');
            logDisplay.innerHTML = `
                <div style="font-family: monospace; font-size: 12px; line-height: 1.4; padding: 20px;">
                    <div>应用日志将在这里显示...</div>
                    <div>请查看控制台获取详细的调试信息</div>
                    <div>或者使用 --debug 参数启动应用获取更多日志</div>
                </div>
            `;
        }, 500);
    }
}

// 初始化应用
const app = new BongoCatApp();

// 导出供调试使用
window.bongoCatApp = app;