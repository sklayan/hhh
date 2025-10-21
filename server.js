const express = require('express');
const cors = require('cors');
const https = require('https');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

const app = express();
const PORT = process.env.PORT || 3000;

// 中间件
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 数据库配置
// 在server.js中修改数据库配置为：
const dbConfig = {
    host: process.env.DB_HOST || '120.26.16.9',
    port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER || 'novel_user',
    password: process.env.DB_PASSWORD || 'Novel@050609',
    database: process.env.DB_NAME || 'novel_db'
};

// 创建数据库连接池
const pool = mysql.createPool(dbConfig);

// 初始化用户表
async function initUserTable() {
    try {
        const connection = await pool.getConnection();
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(50) UNIQUE NOT NULL,
                email VARCHAR(100) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log('用户表初始化成功');
        connection.release();
    } catch (error) {
        console.error('初始化用户表失败:', error);
    }
}

// API配置
const API_KEY = process.env.API_KEY || 'a14b5cdff147b1262882db2ca29355bd';
const BASE_URL = 'https://api.xcvts.cn/api/xiaoshuo/axdzs';

// 使用Node.js内置https模块代替node-fetch
function makeRequest(url) {
    return new Promise((resolve, reject) => {
        https.get(url, (response) => {
            let data = '';
            
            response.on('data', (chunk) => {
                data += chunk;
            });
            
            response.on('end', () => {
                try {
                    const parsedData = JSON.parse(data);
                    resolve(parsedData);
                } catch (error) {
                    reject(new Error('解析JSON失败: ' + error.message));
                }
            });
            
        }).on('error', (error) => {
            reject(new Error('请求失败: ' + error.message));
        });
    });
}

// 用户注册
app.post('/api/register', async (req, res) => {
    try {
        const { username, email, password } = req.body;
        
        if (!username || !email || !password) {
            return res.status(400).json({ error: '请填写所有必填字段' });
        }
        
        if (password.length < 6) {
            return res.status(400).json({ error: '密码长度至少6位' });
        }
        
        // 检查用户是否已存在
        const [existingUsers] = await pool.execute(
            'SELECT id FROM users WHERE username = ? OR email = ?',
            [username, email]
        );
        
        if (existingUsers.length > 0) {
            return res.status(400).json({ error: '用户名或邮箱已存在' });
        }
        
        // 加密密码
        const hashedPassword = await bcrypt.hash(password, 10);
        
        // 创建用户
        const [result] = await pool.execute(
            'INSERT INTO users (username, email, password) VALUES (?, ?, ?)',
            [username, email, hashedPassword]
        );
        
        res.json({ 
            success: true, 
            message: '注册成功',
            userId: result.insertId 
        });
        
    } catch (error) {
        console.error('注册错误:', error);
        res.status(500).json({ error: '注册失败: ' + error.message });
    }
});

// 用户登录
app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        
        if (!username || !password) {
            return res.status(400).json({ error: '请填写用户名和密码' });
        }
        
        // 查找用户
        const [users] = await pool.execute(
            'SELECT * FROM users WHERE username = ? OR email = ?',
            [username, username]
        );
        
        if (users.length === 0) {
            return res.status(401).json({ error: '用户名或密码错误' });
        }
        
        const user = users[0];
        
        // 验证密码
        const isValidPassword = await bcrypt.compare(password, user.password);
        if (!isValidPassword) {
            return res.status(401).json({ error: '用户名或密码错误' });
        }
        
        // 登录成功，返回用户信息（不包含密码）
        res.json({
            success: true,
            message: '登录成功',
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
                createdAt: user.created_at
            }
        });
        
    } catch (error) {
        console.error('登录错误:', error);
        res.status(500).json({ error: '登录失败: ' + error.message });
    }
});

// 搜索路由
app.get('/api/search', async (req, res) => {
    try {
        const query = req.query.q;
        
        if (!query) {
            return res.status(400).json({ error: '缺少查询参数 q' });
        }
        
        const apiUrl = `${BASE_URL}?apiKey=${API_KEY}&q=${encodeURIComponent(query)}`;
        const data = await makeRequest(apiUrl);
        res.json(data);
    } catch (error) {
        console.error('代理服务器错误:', error);
        res.status(500).json({ error: '服务器内部错误: ' + error.message });
    }
});

// 下载路由
app.get('/api/download', async (req, res) => {
    try {
        const { q, n } = req.query;
        
        if (!q || !n) {
            return res.status(400).json({ error: '缺少必要的查询参数' });
        }
        
        const downloadUrl = `${BASE_URL}?apiKey=${API_KEY}&q=${encodeURIComponent(q)}&n=${n}`;
        res.redirect(downloadUrl);
    } catch (error) {
        console.error('下载代理错误:', error);
        res.status(500).json({ error: '下载失败: ' + error.message });
    }
});

// 提供静态文件
app.use(express.static('.'));

// 根路径返回首页
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// 初始化数据库并启动服务器
async function startServer() {
    await initUserTable();
    
    if (process.env.VERCEL !== '1') {
        app.listen(PORT, () => {
            console.log(`🚀 服务器运行在 http://localhost:${PORT}`);
            console.log(`🔐 注册接口: http://localhost:${PORT}/api/register`);
            console.log(`🔑 登录接口: http://localhost:${PORT}/api/login`);
        });
    }
}

startServer().catch(console.error);

// 导出app给Vercel使用
module.exports = app;