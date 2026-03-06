# 🔧 故障排查指南

## ❓ 问题诊断

### 问题 1: DeepSeek 仍然显示 `image_url` 错误

#### 症状

```
❌ unknown variant `image_url`, expected `text`
❌ Request failed with status code 400
```

#### 排查步骤

**步骤 1: 验证代码修改**

```bash
# 检查是否有纯文本格式的日志输出
grep "发送文本格式 Base64" api-service.js

# 如果没输出，说明代码没正确修改
# 如果有输出，说明代码正确，问题在其他地方
```

**步骤 2: 检查 API 配置**

```
1. 打开设置
2. 选择 wgg (DeepSeek)
3. 检查:
   ├─ API URL: https://api.deepseek.com/v1/chat/completions
   ├─ API Key: 有效且正确
   └─ Model: deepseek-reasoner 或其他有效模型
```

**步骤 3: 清除缓存重启**

```bash
# 完全重新启动应用
npm run start

# 或者手动清除浏览器缓存
# Ctrl+Shift+Delete → 清除所有缓存
```

**步骤 4: 检查日志输出**

```
打开浏览器开发者工具 (F12)
查看 Console 标签
寻找: "🔗 wgg API - 发送文本格式 Base64"
这表示代码正确运行
```

#### 如果仍然失败

**选项 A: 降级处理**

```javascript
// 临时禁用 DeepSeek 视觉
// 在 api-service.js sendMessage() 中修改:
if (provider === "deepseek" && false) {  // ← 加 && false
  return await this.callDeepSeekWithVision(...);
}
```

**选项 B: 使用其他模型**

```
1. 设置中选择 ChatGPT
2. 重新测试图片上传
3. 如果 ChatGPT 成功，问题只是 DeepSeek 兼容性
```

---

### 问题 2: OpenAI 文件仍然没被接收

#### 症状

```
❌ AI 回复: "我没有收到任何文件"
❌ AI 回复: "我无法识别上传的文件"
```

#### 排查步骤

**步骤 1: 验证文件格式**

```
支持的格式:
✅ Excel: .xlsx, .xls
✅ PDF: .pdf
✅ Word: .docx, .doc
✅ Text: .txt, .csv

检查:
1. 文件大小 < 5MB
2. 文件格式正确
3. 文件完整无损
```

**步骤 2: 检查附件信息**

```bash
# 检查是否显示文档信息
grep "📄 文档附件" api-service.js

# 查看控制台输出中是否有:
# 📄 发送 X 个文档
# 📄 文档附件 (X 个):
#   1. filename.xlsx (XXX KB)
```

**步骤 3: 测试不同 API**

```
1. 试试 Gemini API（更强的文本理解）
2. 如果 Gemini 成功，问题可能是 ChatGPT
3. 如果两者都失败，检查 Base64 编码
```

**步骤 4: 检查 Base64 数据**

```bash
# 在 renderer/chat.js 中添加调试代码:
console.log("Base64 长度:", attachment.base64.length);
console.log("Base64 有效:", /^[A-Za-z0-9+/]*={0,2}$/.test(attachment.base64));
```

#### 如果仍然失败

**选项 A: 尝试文本上传**

```
1. 复制文件内容到文本框
2. 发送给 AI
3. 看 AI 是否能理解内容
```

**选项 B: 尝试不同的文件**

```
1. 创建简单的 .txt 文件
2. 上传测试
3. 如果成功，原文件可能有问题
```

---

### 问题 3: 出现"对象无法克隆"错误

#### 症状

```
❌ An object could not be cloned
❌ Uncaught (in promise) DOMException
```

#### 排查步骤

**步骤 1: 清除浏览器缓存**

```
1. Ctrl+Shift+Delete
2. 选择"所有时间"
3. 勾选"Cookie 和网站数据"
4. 点击"清除数据"
5. 重新启动应用
```

**步骤 2: 检查 Base64 类型**

```javascript
// 在 processImageFile() 中检查:
console.log("Base64 类型:", typeof base64);
console.log("Base64 是否为字符串:", typeof base64 === "string");
```

**步骤 3: 使用不同的文件**

```
1. 重新选择图片
2. 尝试其他格式（JPG、PNG 等）
3. 如果新文件成功，原文件可能有问题
```

**步骤 4: 重启应用**

```bash
# 完全关闭应用
npm run stop  # (如果有 stop 脚本)

# 或者手动关闭 npm 进程
# Ctrl+C

# 重新启动
npm run start
```

#### 如果仍然失败

**强制刷新**:

```bash
# 在应用中按 Ctrl+F5（强制刷新）
# 或者删除 node_modules 重新安装
rm -r node_modules
npm install
npm run start
```

---

## 🔍 诊断命令

### 快速诊断

```bash
# 检查 DeepSeek 修复
grep -n "发送文本格式 Base64" api-service.js
echo "结果: 应该看到 1 行"

# 检查 OpenAI 文件修复
grep -n "📄 文档附件" api-service.js
echo "结果: 应该看到 1-2 行"

# 检查语法
node -c api-service.js
node -c renderer/chat.js
echo "结果: 应该无错误"
```

### 完整诊断

```bash
# 1. 验证所有修改都存在
echo "=== 检查 DeepSeek 修复 ==="
grep -A 2 "callDeepSeekWithVision" api-service.js | head -5

echo "=== 检查 OpenAI 文件修复 ==="
grep -B 2 -A 2 "📄 文档附件" api-service.js | head -10

echo "=== 检查语法 ==="
node -c api-service.js && node -c renderer/chat.js && echo "✅ 语法正确"

# 2. 查看日志
echo "=== 查看是否有调试日志 ==="
grep "console.log" api-service.js | grep -E "DeepSeek|文档" | head -5
```

---

## 📊 调试检查表

### 代码验证

- [ ] `api-service.js` 包含 `callDeepSeekWithVision` 方法
- [ ] 纯文本格式中有 `[图片：base64数据]` 标记
- [ ] 附件处理中有 `📄 文档附件` 字符串
- [ ] `sendMessage()` 中有 `provider === "deepseek"` 条件
- [ ] 语法检查通过 (`node -c`)

### 配置验证

- [ ] DeepSeek API URL 正确
- [ ] DeepSeek API Key 有效
- [ ] OpenAI/ChatGPT API Key 有效
- [ ] 模型名称正确

### 运行时验证

- [ ] 应用能正常启动 (`npm run start`)
- [ ] 浏览器能打开聊天窗口
- [ ] 开发者工具 Console 无错误
- [ ] 图片能成功上传
- [ ] 文件能成功上传

### 功能验证

- [ ] DeepSeek 显示 "发送文本格式 Base64"
- [ ] OpenAI 显示 "📄 文档附件"
- [ ] AI 能正确分析图片
- [ ] AI 能正确接收文件

---

## 🆘 紧急修复

### 快速回退

如果修复引入了严重问题：

```bash
# 1. 查看修改历史
git log --oneline

# 2. 回退到上一个版本
git revert HEAD
git revert HEAD~1

# 3. 重新安装依赖
npm install

# 4. 重新启动
npm run start
```

### 临时禁用修复

如果只想禁用特定修复：

```javascript
// 在 api-service.js 中

// 禁用 DeepSeek 修复:
if (provider === "deepseek" && false) {  // ← 加 false
  return await this.callDeepSeekWithVision(...);
}

// 禁用文件附件修复:
// 注释掉附件处理代码
// ...
```

---

## 📞 获取帮助

### 文档资源

1. **快速开始**: [TEST_GUIDE.md](TEST_GUIDE.md)
2. **详细说明**: [FIXES_APPLIED.md](FIXES_APPLIED.md)
3. **代码对比**: [CODE_COMPARISON.md](CODE_COMPARISON.md)
4. **快速参考**: [QUICK_REFERENCE.md](QUICK_REFERENCE.md)

### 常见问题

**Q: 为什么 DeepSeek 需要纯文本格式?**  
A: 因为 DeepSeek API 与标准 OpenAI 的设计不同，只支持纯文本消息。

**Q: 为什么文件信息要添加到 content?**  
A: 因为 REST API 只识别标准字段，custom 字段会被忽略。

**Q: 修复会影响其他 API 吗?**  
A: 不会，修复只针对 DeepSeek 和文件处理，其他 API 无影响。

---

## ✅ 修复验证清单

成功的修复应该显示：

### DeepSeek 成功标志

```
✅ 检测到 1 张图片，当前API支持视觉
✅ 图片已验证：XXX KB
🔗 wgg API - 发送文本格式 Base64   ← 这一行很关键
```

### OpenAI 成功标志

```
✅ 检测到 1 个文档
📄 文档附件 (1 个):              ← 这一行很关键
  1. filename.xlsx (XXX KB)
```

### 无错误标志

```
✅ 没有 "unknown variant" 错误
✅ 没有 "object could not be cloned" 错误
✅ 没有 "未收到文件" 提示
```

---

## 🎯 如果以上都无法解决

### 最终方案

1. **完全重启**

```bash
# 关闭应用
# 删除 node_modules 目录
rm -r node_modules

# 删除 package-lock.json
rm package-lock.json

# 重新安装
npm install

# 启动
npm run start
```

2. **检查环境**

```bash
# 检查 Node 版本
node --version

# 检查 npm 版本
npm --version

# 如果版本太低，更新:
npm install -g npm@latest
```

3. **联系支持**
   如果问题仍未解决，请提供：

- 完整的错误信息
- 浏览器开发者工具的 Console 截图
- 使用的 API 配置信息（API 名称、模型）
- 上传的文件类型和大小

---

**记住**: 大多数问题都可以通过清除缓存和重启应用来解决！ 🔄
