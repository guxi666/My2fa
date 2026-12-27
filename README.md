# My2fa

一款专为个人日常账号与 2FA 动态口令设计的私密管理系统，采用苹果毛玻璃（Frosted Glass）视觉风格，前后端一体化部署在 **Cloudflare Workers + D1**，零服务器运维、全球边缘访问、敏感数据落库全加密。

## 核心安全设计

1. **AES-256-GCM 落库全加密**：所有敏感字段（用户名、邮箱、密码、2FA 密钥、恢复码、备注）在写入 Cloudflare D1 前均采用 **AES-256-GCM + 每条记录独立随机 96-bit IV** 加密，主密钥保存在 Cloudflare Secrets 中，数据库文件本身不包含任何明文凭据。
2. **防爆破与防枚举保护**：
   - 登录口令采用 HMAC 常量时间比较；未登录状态不暴露管理员用户名。
   - 登录接口与修改密码接口均内置 D1 IP 限流锁，**连续输错 5 次自动锁定 15 分钟**。
3. **严格会话、CSRF 与 CSP 防护**：
   - 签名会话 Token 仅存放在 `HttpOnly; Secure; SameSite=Strict` Cookie 中，并校验 `Origin` / `Sec-Fetch-Site` 抵御跨站请求伪造（CSRF）。
   - 全站启用严格 `Content-Security-Policy`（拦截外链脚本与数据外泄），所有 API 强制 `Cache-Control: no-store`。
   - 支持在线修改管理员用户名与密码（PBKDF2-SHA256 随机盐哈希落库），**改密瞬间递增 `token_version` 立即吊销所有旧设备会话**；前端支持闲置自动锁定与一键锁定。
4. **本地加密备份（`.2favault.json`）**：支持在浏览器本地通过 **PBKDF2-SHA256（21 万次迭代）+ AES-256-GCM** 导出加密备份文件，避免备份文件留存网盘/U 盘导致泄露。

## 核心功能

- **账号 + 2FA 一体管理**：统一存放服务名、网址、自定义分组、标签、用户名、邮箱、密码（默认掩码隐藏 + 强密码生成器 + 一键免展示复制）、2FA 动态验证码（实时 30 秒倒计时环 + 临期下个码预告）、恢复码与安全备注。
- **官方平台 Logo 匹配**：内置 40+ 常用平台官方矢量 SVG（基于 `simple-icons`，纯本地打包、零外部请求，严格按平台/网址匹配，支持 ChatGPT 黑底 / OpenAI 绿底独立配色）。
- **自定义分组管理**：支持左侧栏手动新建/删除分组并持久化到 D1，新增账号与批量导入时均可自由选择或快捷新建分组。
- **智能解析与批量迁移**：
  - 新增弹窗与批量导入均支持 **Ctrl+V 直接粘贴二维码截图**、上传二维码图片、摄像头实时扫码、粘贴 `otpauth://`、`2fa.live`、以及常见整行格式（`邮箱----密码----2FA密钥`、`账号|密码|密钥`、多行/单行 `账号：/密码：/2FA：`）。
  - 批量导入兼容加密备份、JSON（含 Bitwarden JSON）、CSV 表格、多行 `otpauth://` 与 **Google Authenticator 批量迁移二维码（`otpauth-migration://`）**。
  - 导出支持 AES-256-GCM 加密备份（推荐）、CSV、明文 JSON、`otpauth://` 清单及单账号二维码同步。

---

## 快速部署到 Cloudflare（约 3 分钟）

### 1. 安装依赖并登录 Wrangler

```bash
npm install
npx wrangler login
```

### 2. 创建 Cloudflare D1 数据库

```bash
npx wrangler d1 create cf_2fa_vault
```

将终端输出中的 `database_id` 填入 [wrangler.jsonc](./wrangler.jsonc) 的 `d1_databases[0].database_id` 字段。

### 3. 初始化远程数据库表结构

```bash
npm run db:migrate:remote
```

### 4. 配置强密钥（Cloudflare Secrets）

先在本地生成两条 32 字节随机密钥（请妥善离线记录 `ENCRYPTION_KEY`，**丢失它会导致无法解密 D1 中的旧数据**）：

```bash
node -e "console.log('ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('base64')); console.log('SESSION_SECRET=' + require('crypto').randomBytes(32).toString('base64'));"
```

依次写入 Cloudflare Worker Secrets：

```bash
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put ENCRYPTION_KEY
npx wrangler secret put SESSION_SECRET
```

> 可选：如需修改默认管理员用户名 `admin` 或会话有效期（默认 `24` 小时），可在 `wrangler.jsonc` 的 `vars` 中修改 `ADMIN_USERNAME` 和 `SESSION_TTL_HOURS`；登录后亦可直接在网页端「修改账号密码」在线修改。

### 5. 构建并一键部署

```bash
npm run deploy
```

部署完成后，建议绑定自定义域名，并可在 Cloudflare Zero Trust (Access) 前置第二层身份认证以获得更高安全等级。

---

## 本地开发与测试

1. 复制环境变量示例文件：

```bash
cp .dev.vars.example .dev.vars
```

编辑 `.dev.vars`，填入本地开发用的 `ADMIN_PASSWORD`、`ENCRYPTION_KEY`、`SESSION_SECRET`。

2. 初始化本地 D1 并启动：

```bash
npm run db:migrate:local
npm run build:client
npm run dev:worker
```

3. 运行单元测试与类型检查：

```bash
npm test
npm run build
```
