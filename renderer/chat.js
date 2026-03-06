// 对话管理 - 支持多配置切换、智能视觉分析和消息编辑
// 防护：如果有外部代码误用未声明的 `dragEvent`，在全局注入一个空值以避免 ReferenceError
if (typeof dragEvent === "undefined") {
  try {
    window.dragEvent = null;
  } catch (e) {
    // ignore
  }
}
const messagesContainer = document.getElementById("messages");
const userInput = document.getElementById("user-input");
const sendBtn = document.getElementById("send-btn");
const saveBtn = document.getElementById("save-btn");
//新增工具
const addImgBtn = document.getElementById("addimg-btn"); // 可能为null（按钮被注释了）
const addDocBtn = document.getElementById("adddoc-btn");
const genImgBtn = document.getElementById("genimg-btn");

const imageUpload = document.getElementById("image-upload");
// 动态创建的文档文件输入
let docFileInput = null;
const screenshotBtn = document.getElementById("screenshot-btn");
const settingsBtn = document.getElementById("settings-btn");
const statusDiv = document.getElementById("status");
const configSelect = document.getElementById("config-select");
const configInfo = document.getElementById("config-info");
const stopBtn = document.getElementById("stop-btn");

// 编辑模态框相关
const editModal = document.getElementById("edit-modal");
const editInput = document.getElementById("edit-input");
const editConfirmBtn = document.getElementById("edit-confirm");
const editCancelBtn = document.getElementById("edit-cancel");
const editModalClose = document.getElementById("edit-modal-close");

// 模板相关
const templateBar = document.getElementById("template-bar");
const quickTemplates = document.getElementById("quick-templates");

// 附件预览相关
const attachmentsPreview = document.getElementById("attachments-preview");
const attachmentsList = document.getElementById("attachments-list");

// 友好消息模块已通过 <script> 标签加载为全局变量
// window.FriendlyMessages, window.getFriendlyMessage, window.formatApiError, window.generateVisionSuggestions

// 对话历史
let conversationHistory = [];
let apiMessages = [];
let apiConfigs = [];
let appConfig = null;
let mcpEnabled = false;

// 生成控制
let isGenerating = false;
let stopGeneration = false;
let editingMessageIndex = -1; // 正在编辑的消息索引

// 附件管理
let pendingAttachments = []; // 待发送的附件列表 { type: 'image'|'file', name, base64, size }
const MAX_ATTACHMENTS = 5; // 最多允许5个附件
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

// 模板数据
let builtinTemplatesConfig = null;
let allTemplates = [];

// 智能滚动控制 - 用户手动滚动时不自动滚动
let userScrolled = false;
let programmaticScroll = false; // 标记是否是程序触发的滚动

// ========== Markdown 格式化 ==========
// 简单的 markdown 转 HTML
function markdownToHtml(markdown) {
  if (!markdown) return "";

  let html = markdown;

  // 代码块
  html = html.replace(/```([\s\S]*?)```/g, "<pre><code>$1</code></pre>");

  // 内联代码
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");

  // 粗体
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/__([^_]+)__/g, "<strong>$1</strong>");

  // 斜体
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  html = html.replace(/_([^_]+)_/g, "<em>$1</em>");

  // 标题
  html = html.replace(/^### (.*?)$/gm, "<h3>$1</h3>");
  html = html.replace(/^## (.*?)$/gm, "<h2>$1</h2>");
  html = html.replace(/^# (.*?)$/gm, "<h1>$1</h1>");

  // 有序列表
  html = html.replace(/^\d+\. (.*?)$/gm, "<li>$1</li>");
  html = html.replace(/(<li>.*?<\/li>)/s, "<ol>$1</ol>");

  // 无序列表
  html = html.replace(/^[-*] (.*?)$/gm, "<li>$1</li>");
  html = html.replace(/(<li>.*?<\/li>)/s, "<ul>$1</ul>");

  // 换行符转换为 <br>
  html = html.replace(/\n\n/g, "</p><p>");
  html = "<p>" + html + "</p>";
  html = html.replace(/<\/p><p>/g, "</p><p>");

  // 链接
  html = html.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    '<a href="$2" target="_blank">$1</a>',
  );

  return html;
}

// 初始化
async function initializeApp() {
  try {
    // 首先加载全局配置（包含 providerTemplates）
    appConfig = await window.electronAPI.getConfig();

    if (!appConfig || !appConfig.providerTemplates) {
      throw new Error("无法加载应用配置");
    }

    // 然后加载配置列表
    await loadConfigs();
    await loadMcpStatus();

    // 加载并应用主题
    await loadTheme();

    // 监听夜间模式变化
    window.electronAPI.onThemeChanged(applyDarkMode);

    // 监听主题色变化
    window.electronAPI.onChatThemeUpdated(applyChatTheme);

    // 监听字体大小变化
    window.electronAPI.onChatFontSizeUpdated(applyFontSize);

    // 监听 MCP 工具调用更新
    window.electronAPI.onToolCallUpdate(handleToolCallUpdate);

    // 添加欢迎消息
    const welcomeMsg = window.getFriendlyMessage("welcome");
    addMessage("assistant", welcomeMsg.text, "AI运营助手");

    // 监听滚动事件
    messagesContainer.addEventListener("scroll", handleScroll);
    messagesContainer.addEventListener("wheel", handleWheel);

    // 绑定编辑模态框事件
    bindEditModalEvents();

    // 初始化快捷模板
    await initializeTemplates();
    //绑定图片上传事件
    bindImageUploadEvents();
    // 绑定文件上传事件
    bindDocUploadEvents();
    // 绑定生成图片按钮（如果存在）
    bindGenerateImageButton();
    //绑定文件上传事件
    //测试图片上传功能
    // testImageUpload();
  } catch (error) {
    console.error("应用初始化失败:", error);
    configSelect.innerHTML = '<option value="">初始化失败</option>';
    configInfo.textContent = "初始化失败 ❌";
    configInfo.className = "config-badge";
  }
}

// 绑定生成图片按钮
function bindGenerateImageButton() {
  if (!genImgBtn) return;
  genImgBtn.addEventListener("click", async () => {
    const prompt = userInput.value.trim();
    if (!prompt) {
      showStatus("请输入描述文本以生成图片", "info");
      return;
    }

    // 禁用输入
    userInput.disabled = true;
    sendBtn.disabled = true;
    saveBtn.disabled = true;
    genImgBtn.disabled = true;

    showLoading();

    try {
      // 调用主进程占位 API 生成图片
      const result = await window.electronAPI.generateImage(prompt, {
        size: "1024x1024",
      });
      hideLoading();

      if (result.success && result.data) {
        // data expected as base64
        addMessage("assistant", "已生成图片：", null, result.data);
        showStatus("图片生成成功", "success");
      } else {
        const err = result.error || "未知错误";
        addMessage("assistant", `❌ 图片生成失败：${err}`);
        showStatus("图片生成失败", "error");
      }
    } catch (error) {
      hideLoading();
      console.error("图片生成失败:", error);
      addMessage("assistant", `❌ 图片生成失败：${error.message}`);
      showStatus("图片生成失败", "error");
    } finally {
      userInput.disabled = false;
      sendBtn.disabled = false;
      saveBtn.disabled = false;
      genImgBtn.disabled = false;
    }
  });
  // 如果主进程返回了文件路径（主进程已保存图片），直接展示文件
  if (result && Array.isArray(result.files) && result.files.length > 0) {
    for (const f of result.files) {
      const msg = addMessage("assistant", "🖼 生成图片：");
      const img = document.createElement("img");
      // 如果是本地文件路径，使用 file:// 协议；如果是远程 URL，直接使用
      if (typeof f === "string" && f.startsWith("http")) {
        img.src = f;
      } else if (typeof f === "string") {
        img.src = "file://" + f;
      }
      img.className = "screenshot-preview";
      img.style.cursor = "pointer";
      img.addEventListener("click", () => window.open(img.src, "_blank"));
      const controls = document.createElement("div");
      controls.className = "image-controls";
      const dl = document.createElement("a");
      dl.href = img.src;
      dl.textContent = "下载";
      dl.className = "image-download";
      dl.target = "_blank";
      controls.appendChild(dl);
      msg.appendChild(img);
      msg.appendChild(controls);
    }
    showStatus("图片生成完成", "success");
    userInput.disabled = false;
    sendBtn.disabled = false;
    saveBtn.disabled = false;
    screenshotBtn.disabled = false;
    return;
  }
}

// 加载主题
async function loadTheme() {
  const darkMode = (await window.electronAPI.storeGet("darkMode")) || false;
  applyDarkMode(darkMode);

  // 加载主题色
  const chatTheme = (await window.electronAPI.storeGet("chatTheme")) || "shiba";
  applyChatTheme(chatTheme);

  // 加载字体大小
  const fontSize =
    (await window.electronAPI.storeGet("chatFontSize")) || "medium";
  applyFontSize(fontSize);
}

// 应用夜间模式
function applyDarkMode(isDarkMode) {
  if (isDarkMode) {
    document.body.classList.add("dark-mode");
  } else {
    document.body.classList.remove("dark-mode");
  }
}

// 应用主题（兼容旧接口）
function applyTheme(isDarkMode) {
  applyDarkMode(isDarkMode);
}

// 应用主题色
function applyChatTheme(theme) {
  // 移除所有主题类
  document.body.classList.remove(
    "theme-shiba",
    "theme-blue",
    "theme-purple",
    "theme-green",
  );
  // 添加新主题类（shiba 是默认主题，不需要添加类）
  if (theme !== "shiba") {
    document.body.classList.add(`theme-${theme}`);
  }
}

// 应用字体大小
function applyFontSize(fontSize) {
  document.body.classList.remove("font-small", "font-medium", "font-large");
  document.body.classList.add(`font-${fontSize}`);
}

// 绑定编辑模态框事件
function bindEditModalEvents() {
  editConfirmBtn.addEventListener("click", handleEditConfirm);
  editCancelBtn.addEventListener("click", closeEditModal);
  editModalClose.addEventListener("click", closeEditModal);

  // 点击背景关闭
  editModal.addEventListener("click", (e) => {
    if (e.target === editModal) {
      closeEditModal();
    }
  });

  // ESC 键关闭
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !editModal.classList.contains("hidden")) {
      closeEditModal();
    }
  });
}

// 打开编辑模态框
function openEditModal(messageContent, messageIndex) {
  if (isGenerating) {
    showStatus("请先停止 AI 生成再编辑消息", "info");
    return;
  }

  editingMessageIndex = messageIndex;
  editInput.value = messageContent;

  // 保存原消息的附件信息到编辑模式框
  const originalMessage = conversationHistory[messageIndex];
  if (originalMessage && originalMessage.attachments) {
    // 恢复附件到预览区域
    pendingAttachments = JSON.parse(
      JSON.stringify(originalMessage.attachments),
    );
    renderAttachmentsPreview();
  }

  editModal.classList.remove("hidden");
  editInput.focus();
  editInput.select();
}

// 关闭编辑模态框
function closeEditModal() {
  editModal.classList.add("hidden");
  editingMessageIndex = -1;
  editInput.value = "";
  // 不清除 pendingAttachments，等待 sendMessage 发送或用户手动清除
}

// 处理编辑确认
async function handleEditConfirm() {
  const newContent = editInput.value.trim();
  if (!newContent && pendingAttachments.length === 0) {
    showStatus("消息不能为空，且没有附件哦~", "info");
    return;
  }

  closeEditModal();

  // 删除从编辑点开始的所有消息
  removeMessagesFromIndex(editingMessageIndex);

  // 重新发送编辑后的消息（pendingAttachments 已由 openEditModal 恢复）
  userInput.value = newContent;
  await sendMessage(false);
}

// 从指定索引开始删除消息
function removeMessagesFromIndex(userMessageIndex) {
  // 找出需要删除的消息数量
  // userMessageIndex 对应 conversationHistory 的索引
  // 需要删除从这条用户消息开始的所有内容

  // 计算要删除的对话轮数
  const turnsToRemove = conversationHistory.length - userMessageIndex;

  // 删除 conversationHistory
  conversationHistory = conversationHistory.slice(0, userMessageIndex);

  // 删除 apiMessages（每轮有 user 和 assistant 两条）
  const messagesToRemove = turnsToRemove * 2;
  // 保留到 userMessageIndex 对应的位置
  apiMessages = apiMessages.slice(0, userMessageIndex * 2);

  // 删除 DOM 中的消息
  const allMessages = messagesContainer.querySelectorAll(".message");
  let userMsgCount = 0;
  let startRemoving = false;

  Array.from(allMessages).forEach((msg) => {
    if (msg.classList.contains("user")) {
      if (userMsgCount === userMessageIndex) {
        startRemoving = true;
      }
      if (startRemoving) {
        msg.remove();
      } else {
        userMsgCount++;
      }
    } else if (startRemoving) {
      msg.remove();
    }
  });
}

// 处理滚动事件 - 检测用户是否手动滚动
function handleScroll() {
  // 如果是程序触发的滚动，忽略
  if (programmaticScroll) {
    return;
  }

  // 用户手动滚动，检查是否远离底部
  const { scrollTop, scrollHeight, clientHeight } = messagesContainer;
  const distanceFromBottom = scrollHeight - scrollTop - clientHeight;

  // 如果距离底部超过 150px，认为用户在查看历史消息
  if (distanceFromBottom > 150) {
    userScrolled = true;
  } else {
    // 如果用户滚动到接近底部，恢复自动滚动
    userScrolled = false;
  }
}

// 监听鼠标滚轮事件 - 更准确地检测用户滚动意图
function handleWheel(e) {
  // 向上滚动（查看历史）
  if (e.deltaY < 0) {
    userScrolled = true;
  } else {
    // 向下滚动，检查是否接近底部
    const { scrollTop, scrollHeight, clientHeight } = messagesContainer;
    const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
    if (distanceFromBottom < 50) {
      userScrolled = false;
    }
  }
}

// 智能滚动到底部
function smartScrollToBottom() {
  if (!userScrolled) {
    programmaticScroll = true;
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
    // 短暂延迟后重置标志，确保 scroll 事件处理完成
    requestAnimationFrame(() => {
      programmaticScroll = false;
    });
  }
}

// 强制滚动到底部
function forceScrollToBottom() {
  userScrolled = false;
  programmaticScroll = true;
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
  requestAnimationFrame(() => {
    programmaticScroll = false;
  });
}

// 加载 MCP 状态
async function loadMcpStatus() {
  mcpEnabled = (await window.electronAPI.storeGet("mcpEnabled")) || false;

  if (mcpEnabled) {
    const connectedServers = await window.electronAPI.getConnectedMcpServers();
    if (connectedServers.length > 0) {
      const totalTools = connectedServers.reduce(
        (sum, s) => sum + (s.toolCount || 0),
        0,
      );
      console.log(
        `MCP 已启用，${connectedServers.length} 个服务器，${totalTools} 个工具可用`,
      );
    }
  }
}

// 处理工具调用更新
function handleToolCallUpdate(data) {
  if (data.type === "calling") {
    addToolCallMessage("calling", data.toolName, data.args);
  } else if (data.type === "result") {
    addToolCallMessage("result", data.toolName, data.result, data.success);
  }
}

// 添加工具调用消息 - 极简版
function addToolCallMessage(type, toolName, content, success = true) {
  const messageDiv = document.createElement("div");
  const displayName = formatToolName(toolName);
  const friendlyName = getToolFriendlyName(displayName);
  const toolIcon = getToolIcon(displayName);

  if (type === "calling") {
    messageDiv.className = "message tool-call calling";
    const paramsStr = formatToolParams(content);
    const hasParams = paramsStr && paramsStr.length > 0;

    messageDiv.innerHTML = `
      <div class="tool-header" onclick="this.parentElement.classList.toggle('expanded')">
        <div class="tool-header-icon">${toolIcon}</div>
        <div class="tool-header-info">
          <div class="tool-header-title">${friendlyName}</div>
          <div class="tool-header-subtitle"><code>执行中...</code></div>
        </div>
        ${
          hasParams
            ? `
        <div class="tool-expand-indicator">
          <span>参数</span>
          <span class="tool-expand-arrow">▼</span>
        </div>
        `
            : ""
        }
      </div>
      <div class="tool-loading-bar"></div>
      ${
        hasParams
          ? `
      <div class="tool-body">
        <div class="tool-section">
          <div class="tool-section-content">${escapeHtml(paramsStr)}</div>
        </div>
      </div>
      `
          : ""
      }
    `;
  } else {
    messageDiv.className = `message tool-call ${
      success ? "result-success" : "result-error"
    }`;
    const outputStr = formatToolOutput(content);

    messageDiv.innerHTML = `
      <div class="tool-header" onclick="this.parentElement.classList.toggle('expanded')">
        <div class="tool-header-icon">${success ? "✓" : "✕"}</div>
        <div class="tool-header-info">
          <div class="tool-header-title">${friendlyName}</div>
          <div class="tool-header-subtitle"><code>${
            success ? "已完成" : "出错了"
          }</code></div>
        </div>
        <div class="tool-expand-indicator">
          <span>结果</span>
          <span class="tool-expand-arrow">▼</span>
        </div>
      </div>
      <div class="tool-body">
        <div class="tool-section">
          <div class="tool-section-content">${escapeHtml(outputStr)}</div>
        </div>
      </div>
    `;
  }

  messagesContainer.appendChild(messageDiv);
  smartScrollToBottom();
}

// 获取工具图标
function getToolIcon(name) {
  const icons = {
    list_directory: "📁",
    list_allowed_directories: "📂",
    read_file: "📄",
    write_file: "✏️",
    create_directory: "📁",
    move_file: "📦",
    search_files: "🔍",
    get_file_info: "📋",
    execute_command: "⌨️",
    fetch: "🌐",
    puppeteer_navigate: "🌐",
    puppeteer_screenshot: "📸",
    puppeteer_click: "👆",
    puppeteer_fill: "⌨️",
    puppeteer_evaluate: "⚡",
    get_news: "📰",
    search_news: "🔎",
    store: "💾",
    retrieve: "📥",
  };
  return icons[name] || "🔧";
}

// 格式化工具名称
function formatToolName(name) {
  const parts = name.split("__");
  return parts.length > 1 ? parts.slice(1).join("__") : name;
}

// 获取工具友好名称
function getToolFriendlyName(name) {
  const friendlyNames = {
    list_directory: "📁 列出目录",
    list_allowed_directories: "📂 可访问目录",
    read_file: "📄 读取文件",
    write_file: "✏️ 写入文件",
    create_directory: "📁 创建目录",
    move_file: "📦 移动文件",
    search_files: "🔍 搜索文件",
    get_file_info: "📋 文件信息",
    execute_command: "💻 执行命令",
    fetch: "🌐 网络请求",
  };
  return friendlyNames[name] || name;
}

// 格式化工具参数
function formatToolParams(params) {
  if (
    !params ||
    (typeof params === "object" && Object.keys(params).length === 0)
  ) {
    return "";
  }

  if (typeof params === "string") {
    return params;
  }

  const lines = [];
  for (const [key, value] of Object.entries(params)) {
    const displayValue =
      typeof value === "string" ? value : JSON.stringify(value);
    lines.push(`${key}: ${displayValue}`);
  }
  return lines.join("\n");
}

// 格式化工具输出
function formatToolOutput(output) {
  if (!output) return "(无输出)";
  const maxLength = 2000;
  if (output.length > maxLength) {
    return output.substring(0, maxLength) + "\n\n... (输出已截断)";
  }
  return output;
}

// 转义 HTML
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

// 加载配置列表
async function loadConfigs() {
  try {
    apiConfigs = await window.electronAPI.getApiConfigs();
    const activeConfig = await window.electronAPI.getActiveConfig();

    configSelect.innerHTML = "";

    const enabledConfigs = apiConfigs.filter((c) => c.enabled);

    if (enabledConfigs.length === 0) {
      configSelect.innerHTML = '<option value="">还没有配置呢~</option>';
      configInfo.textContent = "等待配置 🔧";
      configInfo.className = "config-badge";
      updateScreenshotButton(false);
      return;
    }

    enabledConfigs.forEach((config) => {
      const option = document.createElement("option");
      option.value = config.id;
      option.textContent = config.name;
      if (config.id === activeConfig?.id) {
        option.selected = true;
      }
      configSelect.appendChild(option);
    });

    // 确保 appConfig 已加载后再更新配置信息
    if (appConfig && appConfig.providerTemplates) {
      await updateConfigInfo();
    } else {
      // 如果 appConfig 还没有加载，延迟更新
      setTimeout(async () => {
        if (appConfig && appConfig.providerTemplates) {
          await updateConfigInfo();
        }
      }, 100);
    }
  } catch (error) {
    console.error("加载配置列表失败:", error);
    configSelect.innerHTML = '<option value="">加载失败</option>';
    configInfo.textContent = "加载失败 ❌";
    configInfo.className = "config-badge";
  }
}

// 检查当前配置是否支持视觉
function checkCurrentVisionSupport() {
  const selectedId = configSelect.value;
  const config = apiConfigs.find((c) => c.id === selectedId);

  if (!config || !appConfig) return false;

  const template = appConfig.providerTemplates[config.provider];
  const model = template?.models.find((m) => m.id === config.selectedModel);

  return model?.supportsVision === true;
}

// 检查当前配置是否支持图片生成功能
function checkCurrentImageGenSupport() {
  const selectedId = configSelect.value;
  const config = apiConfigs.find((c) => c.id === selectedId);

  if (!config || !appConfig) return false;

  const template = appConfig.providerTemplates[config.provider];
  const model = template?.models.find((m) => m.id === config.selectedModel);

  return model?.supportsImageGen === true;
}

// 更新截图按钮状态
function updateScreenshotButton(supportsVision) {
  if (supportsVision) {
    screenshotBtn.disabled = false;
    screenshotBtn.title = "截图分析";
    screenshotBtn.style.opacity = "1";
  } else {
    screenshotBtn.disabled = false;
    screenshotBtn.title = "截图分析（当前模型不支持）";
    screenshotBtn.style.opacity = "0.6";
  }
}

// 更新配置信息显示
async function updateConfigInfo() {
  const selectedId = configSelect.value;
  const config = apiConfigs.find((c) => c.id === selectedId);

  if (!config) {
    configInfo.textContent = "等待配置 🔧";
    configInfo.className = "config-badge";
    updateScreenshotButton(false);
    return;
  }

  // 确保 appConfig 已初始化
  if (!appConfig || !appConfig.providerTemplates) {
    configInfo.textContent = "加载中...";
    configInfo.className = "config-badge";
    return;
  }

  try {
    const template = appConfig.providerTemplates[config.provider];
    if (!template) {
      console.warn("未找到提供商模板:", config.provider);
      configInfo.textContent = config.name;
      configInfo.className = "config-badge";
      updateScreenshotButton(false);
      return;
    }

    const model = template.models.find((m) => m.id === config.selectedModel);

    let infoText = `${template?.icon || ""} ${
      model?.name || config.selectedModel
    }`;
    if (model?.supportsVision) {
      infoText += " 👁️";
    }

    configInfo.textContent = infoText;
    configInfo.className = config.apiKey
      ? "config-badge success"
      : "config-badge";

    updateScreenshotButton(model?.supportsVision === true);
  } catch (error) {
    console.error("更新配置信息出错:", error);
    configInfo.textContent = config.name;
    configInfo.className = "config-badge";
    updateScreenshotButton(false);
  }
}
//b64_json显示为图片
// function showImageMessage(imgData) {
//   const img = document.createElement("img");
//   const a = document.createElement("a");
//   const b64 = imgData.b64_json.replace(/\s+/g, "");
//   const binary = atob(b64);
//   const len = binary.length;
//   const u8 = new Uint8Array(len);
//   for (let i = 0; i < len; i++) {
//     u8[i] = binary.charCodeAt(i);
//   }
//   const blob = new Blob([u8], { type: "image/png" });
//   const url = URL.createObjectURL(blob);
//   console.log("显示图片消息，URL长度：", url, url.length);
//   img.src = url;
//   img.className = "screenshot-preview";
//   img.onload = () => {
//     try {
//       URL.revokeObjectURL(url);
//     } catch (e) {}
//   };
//   a.href = img.src;
//   a.target = "_blank";
//   a.appendChild(img);
//   console.log("图片消息元素：", a);
//   return a;
// }
// b64_json显示为图片，并支持下载
function showImageMessage(imgData) {
  // 1. 生成唯一下载文件名（避免重名，格式：ai-image-时间戳.png）
  const timestamp = Date.now();
  const downloadFileName = `ai-generated-image-${timestamp}.png`;

  // 2. 原逻辑：将base64转为Blob URL（确保图片可正常显示）
  const img = document.createElement("img");
  const a = document.createElement("a"); // 用于包裹图片和触发下载
  const b64 = imgData.b64_json.replace(/\s+/g, ""); // 清理base64中的空白字符
  const binary = atob(b64);
  const len = binary.length;
  const u8 = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    u8[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([u8], { type: "image/png" }); // 指定图片格式为PNG
  const blobUrl = URL.createObjectURL(blob);

  // 3. 配置图片属性（显示+点击下载）
  img.src = blobUrl;
  img.className = "screenshot-preview"; // 复用现有样式
  img.alt = "可下载的图片"; // 无障碍提示
  img.style.cursor = "pointer"; // 鼠标悬浮显示"手"形，提示可点击

  // 4. 配置下载链接（核心：添加download属性）
  a.href = blobUrl; // 指向Blob URL
  a.download = downloadFileName; // 强制下载，指定文件名
  a.title = `点击下载图片（${downloadFileName}）`; // 鼠标悬浮提示
  a.style.display = "inline-block"; // 确保图片和文本可正常排版
  a.style.textAlign = "center"; // 下载文本居中

  // 5. 新增下载提示文本（提升用户识别度）
  const downloadText = document.createElement("span");
  downloadText.textContent = "点击图片下载";
  downloadText.style.display = "block";
  downloadText.style.marginTop = "8px";
  downloadText.style.fontSize = "12px";
  downloadText.style.color = "#666";

  // 6. 组装DOM结构（a标签包裹图片+下载文本）
  a.appendChild(img);
  a.appendChild(downloadText);

  // 7. 释放Blob URL（避免内存泄漏，图片加载完成后执行）
  img.onload = () => {
    try {
      URL.revokeObjectURL(blobUrl); // 加载完成后释放URL
    } catch (e) {
      console.warn("释放Blob URL失败:", e);
    }
  };

  console.log("图片消息元素（带下载功能）:", a);
  return a; // 返回带下载功能的a标签
}
// 添加消息到界面
function addMessage(
  role,
  content,
  model = null,
  screenshot = null,
  messageIndex = -1,
) {
  const messageDiv = document.createElement("div");
  messageDiv.className = `message ${role}`;

  const label = document.createElement("div");
  label.className = "message-label";

  if (role === "user") {
    label.innerHTML = "你";
    // 为用户消息添加点击编辑功能
    const actualIndex =
      messageIndex >= 0 ? messageIndex : conversationHistory.length;
    messageDiv.dataset.messageIndex = actualIndex;
    messageDiv.addEventListener("click", () => {
      openEditModal(content, actualIndex);
    });
  } else {
    label.innerHTML = `AI助手${
      model ? ` <span class="model-badge">${model}</span>` : ""
    }`;
  }
  
  // 打印详细的调试信息
  let debugInfo = `添加消息 - 角色: ${role}`;
  if (model) debugInfo += `, 模型: ${model}`;
  if (screenshot) {
    const screenshotSize = (screenshot.length / 1024).toFixed(2);
    debugInfo += `, 截图大小: ${screenshotSize} KB`;
  }
  console.log(debugInfo);
  
  const contentDiv = document.createElement("div");

  contentDiv.className = "message-content";
  let listImg = document.createElement("div");
  listImg.className = "image-list";
  if (role === "assistant" && Object.keys(content).includes("b64_json")) {
    if (content.isArray()) {
      for (let imgData of content) {
        listImg.appendChild(showImageMessage(imgData));
      }
      contentDiv.appendChild(listImg);
    }
  } else {
    // 对AI消息进行markdown格式化
    if (role === "assistant") {
      contentDiv.innerHTML = markdownToHtml(content);
    } else {
      contentDiv.textContent = content;
    }
  }
  messageDiv.appendChild(label);
  messageDiv.appendChild(contentDiv);

  if (screenshot) {
    const img = document.createElement("img");
    // 如果已经是 data URI，直接使用；否则当作纯 base64 处理
    const srcRaw = String(screenshot || "").trim();
    if (srcRaw.startsWith("data:")) {
      img.src = srcRaw;
    } else {
      // 清理可能的换行或空白
      const b64 = srcRaw.replace(/\s+/g, "");
      try {
        // 尝试用 Blob 对象加载，避免极长 data URI 导致的问题
        const binary = atob(b64);
        const len = binary.length;
        const u8 = new Uint8Array(len);
        for (let i = 0; i < len; i++) u8[i] = binary.charCodeAt(i);
        const blob = new Blob([u8], { type: "image/png" });
        const url = URL.createObjectURL(blob);
        img.src = url;
        img.onload = () => {
          try {
            URL.revokeObjectURL(url);
          } catch (e) {}
        };
      } catch (e) {
        // 兜底：直接使用 data URI（去除空白）
        img.src = "data:image/png;base64," + b64;
      }
    }
    img.className = "screenshot-preview";
    messageDiv.appendChild(img);
  }

  messagesContainer.appendChild(messageDiv);
  smartScrollToBottom();

  return messageDiv;
}

// 流式添加消息（支持停止）
async function addMessageStreaming(
  role,
  content,
  model = null,
  screenshot = null,
) {
  const messageDiv = document.createElement("div");
  messageDiv.className = `message ${role}`;

  const label = document.createElement("div");
  label.className = "message-label";

  if (role === "user") {
    label.innerHTML = "你";
  } else {
    label.innerHTML = `AI助手${
      model ? ` <span class="model-badge">${model}</span>` : ""
    }`;
  }
  messageDiv.appendChild(label);
  console.log(
    "流式添加消息，图片数据长度：",
    model.includes("image"),
    role,
    model,
    content,
  );
  const contentDiv = document.createElement("div");
  // contentDiv.className = "message-content streaming";
  // let listImg = document.createElement("div");
  // listImg.className = "image-list";
  if (role === "assistant" && model.includes("image")) {
    contentDiv.className = "message-content";
    console.log("流式添加图片消息，内容类型：", typeof content, content);
    for (let imgData of content) {
      contentDiv.appendChild(showImageMessage(imgData));
    }
    console.log("图片消息元素：", contentDiv);
  } else {
    // AI消息使用markdown格式化
    if (role === "assistant") {
      contentDiv.className = "message-content";
      contentDiv.innerHTML = markdownToHtml(content);
    } else {
      contentDiv.textContent = content;
    }
  }

  messageDiv.appendChild(contentDiv);

  if (screenshot) {
    const img = document.createElement("img");
    const srcRaw = String(screenshot || "").trim();
    if (srcRaw.startsWith("data:")) {
      img.src = srcRaw;
    } else {
      const b64 = srcRaw.replace(/\s+/g, "");
      try {
        const binary = atob(b64);
        const len = binary.length;
        const u8 = new Uint8Array(len);
        for (let i = 0; i < len; i++) u8[i] = binary.charCodeAt(i);
        const blob = new Blob([u8], { type: "image/png" });
        const url = URL.createObjectURL(blob);
        img.src = url;
        img.onload = () => {
          try {
            URL.revokeObjectURL(url);
          } catch (e) {}
        };
      } catch (e) {
        img.src = "data:image/png;base64," + b64;
      }
    }
    img.className = "screenshot-preview";
    messageDiv.appendChild(img);
  }

  messagesContainer.appendChild(messageDiv);

  // 流式显示
  let currentText = "";
  // const chars = String(content || "").split("");
  // const delay = 12;
  // console.log("开始流式显示消息，字符数：", chars.length, chars);
  // for (const char of chars) {
  //   if (stopGeneration) {
  //     currentText += "...(已停止)";
  //     contentDiv.textContent = currentText;
  //     break;
  //   }

  //   currentText += char;
  //   contentDiv.textContent = currentText;
  //   smartScrollToBottom();

  //   await new Promise((resolve) => setTimeout(resolve, delay));
  // }
  if (stopGeneration) {
    currentText += "...(已停止)";
    contentDiv.textContent = currentText;
  }

  contentDiv.classList.remove("streaming");

  return { messageDiv, displayedContent: currentText };
}

// 显示/隐藏加载动画
function showLoading() {
  const loadingDiv = document.createElement("div");
  loadingDiv.className = "loading";
  loadingDiv.id = "loading-indicator";
  loadingDiv.innerHTML = "<span></span><span></span><span></span>";
  messagesContainer.appendChild(loadingDiv);
  smartScrollToBottom();
}

function hideLoading() {
  const loadingDiv = document.getElementById("loading-indicator");
  if (loadingDiv) loadingDiv.remove();
}

// 显示状态提示
function showStatus(message, type = "success") {
  statusDiv.textContent = message;
  statusDiv.className = type;
  setTimeout(() => statusDiv.classList.add("hidden"), 3000);
}

// 发送消息
async function sendMessage(isRegenerate = false) {
  const question = userInput.value.trim();

  // 检查是否有文本或附件
  if (!question && pendingAttachments.length === 0) {
    const msg = window.getFriendlyMessage("noInput");
    showStatus(msg.text, msg.type);
    return;
  }

  const selectedId = configSelect.value;
  if (!selectedId) {
    const msg = window.getFriendlyMessage("noConfig");
    showStatus(msg.text, msg.type);
    return;
  }

  // 如果有附件，检查视觉支持
  if (pendingAttachments.length > 0) {
    const supportsVision = checkCurrentVisionSupport();
    if (!supportsVision) {
      const currentConfig = apiConfigs.find((c) => c.id === selectedId);
      const template = appConfig.providerTemplates[currentConfig.provider];
      const currentModel = template?.models.find(
        (m) => m.id === currentConfig.selectedModel,
      );

      const msg = window.getFriendlyMessage(
        "noVisionSupport",
        currentModel?.name || currentConfig.selectedModel,
      );
      addMessage("assistant", msg.text, "提示 💡");
      showStatus(String((msg && msg.text) || "").split("\n")[0], msg.type);
      return;
    }
  }

  // 设置为激活配置
  await window.electronAPI.setActiveConfig(selectedId);

  // 开始生成
  isGenerating = true;
  stopGeneration = false;

  // 更新按钮状态
  updateButtonStates(true);

  // 添加用户消息并记录索引
  const userMsgIndex = conversationHistory.length;

  // 构建完整的用户消息文本（包括附件信息）
  let userDisplayText = question;
  if (pendingAttachments.length > 0) {
    const attachmentInfo = pendingAttachments
      .map((a) => `${a.type === "image" ? "🖼️" : "📎"} ${a.name}`)
      .join("\n");
    userDisplayText = question
      ? `${question}\n\n${attachmentInfo}`
      : attachmentInfo;
  }

  // 显示用户消息和附件
  addMessage("user", userDisplayText, null, null, userMsgIndex);

  // 如果是图片，显示第一张的缩略图
  if (pendingAttachments.some((a) => a.type === "image")) {
    const firstImage = pendingAttachments.find((a) => a.type === "image");
    if (firstImage) {
      const messageElements =
        messagesContainer.querySelectorAll(".message.user");
      const lastMessage = messageElements[messageElements.length - 1];
      if (lastMessage) {
        const imgLink = showImageMessage({ b64_json: firstImage.base64 });
        lastMessage.querySelector(".message-content")?.appendChild(imgLink);
      }
    }
  }

  forceScrollToBottom();

  userInput.value = "";
  userInput.style.height = "auto";

  // 构建发送给 API 的消息
  const apiUserMessage = {
    role: "user",
    content: question,
  };

  // 🎯 诊断：检查 pendingAttachments 是否真的包含文件
  console.log(`\n🔍 ===== 附件诊断（chat.js 中）=====`);
  console.log(`pendingAttachments 长度: ${pendingAttachments.length}`);
  if (pendingAttachments.length > 0) {
    console.log(`附件详情:`);
    pendingAttachments.forEach((att, idx) => {
      console.log(`  [${idx}] 类型: ${att.type}, 名称: ${att.name}, Base64长度: ${att.base64 ? att.base64.length : 'null'}`);
    });
  }

  // 如果有图片或文件，添加到消息中
  if (pendingAttachments.length > 0) {
    const imageAttachments = pendingAttachments.filter((a) => a.type === "image").slice(0, 5);
    const docAttachments = pendingAttachments.filter((a) => a.type === "document");
    
    console.log(`📸 图片附件数: ${imageAttachments.length}`);
    console.log(`📄 文档附件数: ${docAttachments.length}`);
    
    // 打印附件信息
    if (imageAttachments.length > 0) {
      const totalImageSize = imageAttachments.reduce((sum, a) => sum + (a.base64 ? a.base64.length : 0), 0);
      console.log(`📸 发送 ${imageAttachments.length} 张图片，总数据大小: ${(totalImageSize / 1024 / 1024).toFixed(2)} MB`);
      imageAttachments.forEach((img, idx) => {
        const sizeKB = img.base64 ? (img.base64.length / 1024).toFixed(2) : 0;
        console.log(`   图片 ${idx + 1}: ${img.name} (${sizeKB} KB)`);
      });
    }
    
    if (docAttachments.length > 0) {
      console.log(`📄 发送 ${docAttachments.length} 个文档`);
      docAttachments.forEach((doc, idx) => {
        const sizeKB = doc.base64 ? (doc.base64.length / 1024).toFixed(2) : 0;
        console.log(`   文档 ${idx + 1}: ${doc.name} (${sizeKB} KB)`);
      });
    }
    
    // 只传递附件元数据，Base64数据直接在主进程中处理
    apiUserMessage.attachments = [
      ...imageAttachments.map((a) => ({
        type: "image",
        name: a.name,
        base64: a.base64, // 直接保留，主进程会处理
      })),
      ...docAttachments.map((a) => ({
        type: "document",
        name: a.name,
        base64: a.base64,
      })),
    ];
    
    console.log(`✅ 构建的 apiUserMessage.attachments 长度: ${apiUserMessage.attachments.length}`);
  } else {
    console.log(`⚠️ pendingAttachments 为空，不构建附件`);
  }

  // 更新 apiMessages
  apiMessages.push(apiUserMessage);

  // 🎯 关键诊断：在发送前检查消息中的附件
  console.log(`\n🔧 ===== 消息发送前最终检查 =====`);
  console.log(`apiUserMessage.attachments: ${apiUserMessage.attachments ? apiUserMessage.attachments.length : 'undefined'}`);
  console.log(`apiUserMessage.content 长度: ${apiUserMessage.content.length}`);
  if (apiUserMessage.attachments && apiUserMessage.attachments.length > 0) {
    console.log(`✅ 消息中包含 ${apiUserMessage.attachments.length} 个附件，准备发送`);
  } else {
    console.log(`⚠️ 消息中没有附件`);
  }

  // 清空预览和附件列表
  clearAllAttachments();

  showLoading();

  try {
    // 在发送前进行最终验证，确保所有数据都是可序列化的
    // 这是关键的防护步骤，防止"对象无法克隆"错误
    const cleanedApiMessages = apiMessages.map((msg) => {
      // 🎯 四层序列化防护
      
      // 第一层：移除非序列化的字段（如 File 对象、函数等）
      const cleanMsg = {
        role: String(msg.role || ""),
        content: typeof msg.content === "string" ? msg.content : String(msg.content || ""),
      };
      
      // 第二层：处理附件 - 完全重建对象，不使用扩展操作符
      if (msg.attachments && Array.isArray(msg.attachments)) {
        cleanMsg.attachments = msg.attachments.map((att) => {
          // 确保 base64 是纯字符串（关键！）
          let base64str = "";
          if (typeof att.base64 === "string") {
            base64str = att.base64;
          } else if (att.base64) {
            base64str = String(att.base64);
          }
          
          // 返回纯数据对象（不包含任何引用）
          return {
            type: String(att.type || ""),
            name: String(att.name || ""),
            base64: base64str,
            // 🎯 重要：移除 size 字段（它是 Number，在某些环境中可能无法序列化）
          };
        });
      }
      
      return cleanMsg;
    });
    
    // 🎯 第三层：在发送前再次验证可序列化性
    try {
      JSON.stringify(cleanedApiMessages);
      console.log("✅ 消息已验证为可序列化");
    } catch (e) {
      console.error("❌ 消息序列化失败，可能包含循环引用或不支持的类型:", e);
      throw new Error("消息格式异常，无法发送");
    }
    
    const response = mcpEnabled
      ? await window.electronAPI.sendMessageWithTools(cleanedApiMessages)
      : await window.electronAPI.sendMessage(cleanedApiMessages);

    hideLoading();

    if (response.success) {
      const answer = response.content;
      const model = response.model;
      console.log("AI 回答模型:", model, "内容:", answer, response);
      if (response.toolCalls && response.toolCalls.length > 0) {
        showStatus(`🛠️ 使用了 ${response.toolCalls.length} 个工具`, "info");
      }

      const result = await addMessageStreaming("assistant", answer, model);
      const displayedAnswer = result.messageDiv || answer;
      console.log("最终显示的回答内容:", result, displayedAnswer);
      apiMessages.push({
        role: "assistant",
        content: displayedAnswer,
      });

      conversationHistory.push({
        question: question,
        answer: displayedAnswer,
        model: model,
        toolCalls: response.toolCalls,
        attachments:
          pendingAttachments.length > 0 ? pendingAttachments : undefined,
      });
    } else {
      const friendlyError = window.formatApiError(response.error || "未知错误");
      const msg = window.getFriendlyMessage("apiCallFailed", friendlyError);
      addMessage("assistant", msg.text, "提示 💡");
      showStatus(String((msg && msg.text) || "").split("\n")[0], msg.type);
    }
  } catch (error) {
    hideLoading();
    console.error("发送消息失败:", error);
    const friendlyError = window.formatApiError(error.message);
    const msg = window.getFriendlyMessage("apiCallFailed", friendlyError);
    addMessage("assistant", msg.text, "提示 💡");
    showStatus(String((msg && msg.text) || "").split("\n")[0], msg.type);
  } finally {
    isGenerating = false;
    stopGeneration = false;
    updateButtonStates(false);
    userInput.focus();
  }
}

// 停止生成
function handleStopGeneration() {
  stopGeneration = true;
  showStatus("已请求停止生成...", "info");
}

// 更新按钮状态
function updateButtonStates(generating) {
  userInput.disabled = generating;
  sendBtn.disabled = generating;
  saveBtn.disabled = generating;
  screenshotBtn.disabled = generating;

  if (generating) {
    stopBtn.classList.remove("hidden");
    sendBtn.classList.add("hidden");
  } else {
    stopBtn.classList.add("hidden");
    sendBtn.classList.remove("hidden");
  }
}
//上传文件
// async function analyzeDocument(base64File, filename) {
//   // 添加用户消息
//   const question = `📄 请分析这个文件: ${filename}`;
//   addMessage("user", question, null, base64File);
//   forceScrollToBottom();
//   // 禁用输入区域
//   userInput.disabled = true;
//   sendBtn.disabled = true;
//   saveBtn.disabled = true;
//   screenshotBtn.disabled = true;
//   addImgBtn.disabled = true;
//   showLoading();
//   try {
//     const analyzingMsg = window.getFriendlyMessage(
//       "documentAnalyzing",
//       filename
//     );
//     showStatus(analyzingMsg.text, analyzingMsg.type);

//     const analysisResult = await window.electronAPI.analyzeDocument(
//       base64File,
//       filename
//     );
//     hideLoading();
//     console.log("文件分析结果:", analysisResult);
//     if (analysisResult.success) {
//       const answer = analysisResult.content;
//       const model = analysisResult.model;
//       console.log("分析模型:", model, "回答内容:", answer);
//       await addMessageStreaming("assistant", answer, model);
//       conversationHistory.push({
//         question: `📄 文件分析: ${filename}`,
//         answer: answer,
//         model: model,
//       });
//       const successMsg = window.getFriendlyMessage(
//         "documentAnalysisSuccess",
//         filename
//       );
//       showStatus(successMsg.text, successMsg.type);
//     } else {
//       const friendlyError = window.formatApiError(analysisResult.error);
//       const msg = window.getFriendlyMessage(
//         "documentAnalysisFailed",
//         friendlyError
//       );
//       addMessage("assistant", msg.text, "提示 💡");
//       showStatus(msg.text.split("\n")[0], msg.type);
//     }
//   } catch (error) {
//     hideLoading();
//     console.error("文件分析失败:", error);
//     const friendlyError = window.formatApiError(error.message);
//     const msg = window.getFriendlyMessage(
//       "documentAnalysisFailed",
//       friendlyError
//     );
//     addMessage("assistant", msg.text, "提示 💡");
//     showStatus(msg.text.split("\n")[0], msg.type);
//   } finally {
//     userInput.disabled = false;
//     sendBtn.disabled = false;
//     saveBtn.disabled = false;
//     screenshotBtn.disabled = false;
//     addImgBtn.disabled = false;
//   }
// }

// 截图分析
async function analyzeScreenshot() {
  const selectedId = configSelect.value;
  if (!selectedId) {
    const msg = window.getFriendlyMessage("noConfig");
    showStatus(msg.text, msg.type);
    return;
  }

  const supportsVision = checkCurrentVisionSupport();
  const currentConfig = apiConfigs.find((c) => c.id === selectedId);

  if (!supportsVision) {
    const template = appConfig.providerTemplates[currentConfig.provider];
    const currentModel = template?.models.find(
      (m) => m.id === currentConfig.selectedModel,
    );
    const visionModels = template?.models.filter((m) => m.supportsVision);

    const allVisionConfigs = apiConfigs
      .filter((c) => {
        const t = appConfig.providerTemplates[c.provider];
        const m = t?.models.find((model) => model.id === c.selectedModel);
        return m?.supportsVision === true;
      })
      .map((cfg) => {
        const t = appConfig.providerTemplates[cfg.provider];
        const m = t?.models.find((model) => model.id === cfg.selectedModel);
        return { name: cfg.name, model: m?.name };
      });

    const suggestions = window.generateVisionSuggestions(
      visionModels,
      allVisionConfigs,
    );
    const msg = window.getFriendlyMessage(
      "noVisionSupport",
      currentModel?.name || currentConfig.selectedModel,
      suggestions,
    );

    addMessage("assistant", msg.text, "柴柴助手 🐕");
    showStatus(String((msg && msg.text) || "").split("\n")[0], msg.type);
    return;
  }

  await window.electronAPI.setActiveConfig(selectedId);

  screenshotBtn.disabled = true;
  sendBtn.disabled = true;
  saveBtn.disabled = true;
  userInput.disabled = true;

  const capturingMsg = window.getFriendlyMessage("screenshotCapturing");
  showStatus(capturingMsg.text, capturingMsg.type);

  try {
    const captureResult = await window.electronAPI.captureScreen();
    console.log("📸 截图捕获结果:", captureResult);
    
    if (!captureResult.success) {
      const msg = window.getFriendlyMessage(
        "screenshotFailed",
        captureResult.error,
      );
      showStatus(String((msg && msg.text) || "").split("\n")[0], msg.type);
      return;
    }

    const screenshot = captureResult.data;
    console.log(`📸 截图大小: ${(screenshot.length / 1024).toFixed(2)} KB`);

    const analyzingMsg = window.getFriendlyMessage("screenshotAnalyzing");
    showStatus(analyzingMsg.text, analyzingMsg.type);

    // 将截图作为附件处理（与普通图片上传统一）
    showLoading();
    await processScreenshotImage(screenshot);
    hideLoading();

  } catch (error) {
    hideLoading();
    console.error("❌ 截图分析失败:", error);
    const friendlyError = window.formatApiError(error.message);
    const msg = window.getFriendlyMessage("screenshotFailed", friendlyError);
    addMessage("assistant", msg.text, "提示 💡");
    showStatus(String((msg && msg.text) || "").split("\n")[0], msg.type);
  } finally {
    screenshotBtn.disabled = false;
    sendBtn.disabled = false;
    saveBtn.disabled = false;
    userInput.disabled = false;
  }
}
// 上传图片
async function analyzeImage(base64Image, filename) {
  // 添加用户消息
  const question = `📷 请分析这张图片: ${filename}`;
  addMessage("user", question, null, base64Image);
  forceScrollToBottom();

  // 禁用输入区域
  userInput.disabled = true;
  sendBtn.disabled = true;
  saveBtn.disabled = true;
  screenshotBtn.disabled = true;
  addImgBtn.disabled = true;

  showLoading();

  try {
    const analyzingMsg = window.getFriendlyMessage("imageAnalyzing", filename);
    // console.log(analyzingMsg.text);
    showStatus(analyzingMsg.text, analyzingMsg.type);

    const analysisResult = await window.electronAPI.analyzeImage(base64Image);
    hideLoading();
    console.log("图片分析结果:", analysisResult);
    if (analysisResult.success) {
      const answer = analysisResult.content;
      const model = analysisResult.model;
      console.log("分析模型:", model, "回答内容:", answer);
      await addMessageStreaming("assistant", answer, model);

      conversationHistory.push({
        question: `📷 图片分析: ${filename}`,
        answer: answer,
        model: model,
      });

      const successMsg = window.getFriendlyMessage(
        "imageAnalysisSuccess",
        filename,
      );
      showStatus(successMsg.text, successMsg.type);
    } else {
      const friendlyError = window.formatApiError(analysisResult.error);
      const msg = window.getFriendlyMessage(
        "imageAnalysisFailed",
        friendlyError,
      );
      addMessage("assistant", msg.text, "提示 💡");
      showStatus(String((msg && msg.text) || "").split("\n")[0], msg.type);
    }
  } catch (error) {
    hideLoading();
    console.error("图片分析失败:", error);
    const friendlyError = window.formatApiError(error.message);
    const msg = window.getFriendlyMessage("imageAnalysisFailed", friendlyError);
    addMessage("assistant", msg.text, "提示 💡");
    showStatus(String((msg && msg.text) || "").split("\n")[0], msg.type);
  } finally {
    // 恢复输入区域
    userInput.disabled = false;
    sendBtn.disabled = false;
    saveBtn.disabled = false;
    screenshotBtn.disabled = false;
    addImgBtn.disabled = false;
  }
}
async function testImageUpload() {
  console.log("测试图片上传功能...");

  // 创建一个简单的测试图片（1x1 白色像素）
  const testCanvas = document.createElement("canvas");
  testCanvas.width = 1;
  testCanvas.height = 1;
  const ctx = testCanvas.getContext("2d");
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, 1, 1);

  // 转换为 Base64
  const _dataUrl = testCanvas.toDataURL();
  const base64Image = (_dataUrl && _dataUrl.split(",")[1]) || "";

  console.log("测试图片 Base64:", base64Image.substring(0, 50) + "...");

  try {
    const result = await window.electronAPI.analyzeImage(base64Image);
    console.log("API 调用结果:", result);

    if (result.success) {
      console.log("✅ 图片上传功能正常");
    } else {
      console.log("❌ 图片上传失败:", result.error);
    }
  } catch (error) {
    console.error("❌ API 调用异常:", error);
  }
}

// 保存对话
async function saveConversation() {
  if (conversationHistory.length === 0) {
    const msg = window.getFriendlyMessage("noConversation");
    showStatus(msg.text, msg.type);
    return;
  }

  saveBtn.disabled = true;

  const savingMsg = window.getFriendlyMessage("savingConversation");
  showStatus(savingMsg.text, savingMsg.type);

  try {
    const result =
      await window.electronAPI.saveConversation(conversationHistory);

    if (result.success) {
      const msg = window.getFriendlyMessage("saveSuccess", result.filename);
      showStatus(String((msg && msg.text) || "").split("\n")[0], msg.type);
    } else {
      const msg = window.getFriendlyMessage("saveFailed", result.error);
      showStatus(String((msg && msg.text) || "").split("\n")[0], msg.type);
    }
  } catch (error) {
    console.error("保存对话失败:", error);
    const msg = window.getFriendlyMessage("saveFailed", error.message);
    showStatus(String((msg && msg.text) || "").split("\n")[0], msg.type);
  } finally {
    saveBtn.disabled = false;
  }
}

// 上传图片
// 绑定图片上传事件
function bindImageUploadEvents() {
  // 点击按钮触发文件选择
  addImgBtn.addEventListener("click", () => {
    imageUpload.click();
  });

  // 处理文件选择
  imageUpload.addEventListener("change", handleImageUpload);
}

// 处理图片上传 - 添加到预览列表而不是直接分析
async function handleImageUpload(event) {
  const files = event.target.files;
  if (!files || files.length === 0) return;

  // 逐个处理文件
  for (let i = 0; i < files.length; i++) {
    const file = files[i];

    // 检查文件类型
    if (!file.type.startsWith("image/")) {
      showStatus(`文件 "${file.name}" 不是图片文件`, "error");
      continue;
    }

    // 检查文件大小
    if (file.size > MAX_FILE_SIZE) {
      showStatus(`图片 "${file.name}" 太大（最大5MB）`, "error");
      continue;
    }

    // 检查附件数量限制
    if (pendingAttachments.length >= MAX_ATTACHMENTS) {
      showStatus(`最多只能上传 ${MAX_ATTACHMENTS} 个文件`, "error");
      break;
    }

    await processImageFile(file);
  }

  // 重置文件输入
  imageUpload.value = "";
}

// 处理单个图片文件 - 添加到预览列表
async function processImageFile(file) {
  try {
    const base64 = await readFileAsBase64(file);
    
    // 确保 base64 是纯字符串，不包含任何对象或函数
    const cleanBase64 = typeof base64 === 'string' 
      ? base64.toString() 
      : String(base64 || '');
    
    const attachment = {
      type: "image",
      name: String(file.name || 'image'),
      base64: cleanBase64,
      size: file.size,
    };

    // 添加到待发送列表
    pendingAttachments.push(attachment);

    // 刷新预览
    renderAttachmentsPreview();
    showStatus(`已添加图片：${file.name}`, "success");
  } catch (error) {
    console.error("处理图片失败:", error);
    showStatus(`处理图片 "${file.name}" 失败`, "error");
  }
}
//截图添加到预览列表
async function processScreenshotImage(base64Image) {
  try {
    // 确保 base64Image 是纯字符串
    const cleanBase64 = typeof base64Image === 'string' 
      ? base64Image.toString() 
      : String(base64Image || '');
    
    const attachment = {
      type: "image",
      name: `screenshot-${Date.now()}.png`,
      base64: cleanBase64,
      size: cleanBase64.length * (3 / 4), // 估算大小
    };
    pendingAttachments.push(attachment);
    renderAttachmentsPreview();
    showStatus(`已添加截图`, "success");
  } catch (error) {
    console.error("处理截图失败:", error);
    showStatus(`处理截图失败`, "error");
  }
}


// 将文件读取为Base64
function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      // 移除data:image/png;base64,前缀
      const res = reader.result;
      const base64 = (res && String(res).split(",")[1]) || res || "";
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ========== 附件预览功能 ==========

// 渲染附件预览
function renderAttachmentsPreview() {
  attachmentsList.innerHTML = "";

  if (pendingAttachments.length === 0) {
    attachmentsPreview.classList.add("hidden");
    return;
  }

  attachmentsPreview.classList.remove("hidden");

  pendingAttachments.forEach((attachment, index) => {
    const itemDiv = document.createElement("div");
    itemDiv.className = "attachment-item";

    let contentHtml = "";

    if (attachment.type === "image") {
      // 显示图片缩略图
      contentHtml = `<img src="data:image/png;base64,${attachment.base64}" alt="${attachment.name}">`;
    } else {
      // 显示文件图标
      const icon = getFileIcon(attachment.name);
      contentHtml = `<div class="attachment-item-icon">${icon}</div>`;
    }

    const nameDiv = document.createElement("div");
    nameDiv.className = "attachment-item-name";
    nameDiv.title = attachment.name;
    nameDiv.textContent = attachment.name;

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "attachment-item-delete";
    deleteBtn.innerHTML = "×";
    deleteBtn.addEventListener("click", () => removeAttachment(index));

    itemDiv.innerHTML = contentHtml;
    itemDiv.appendChild(nameDiv);
    itemDiv.appendChild(deleteBtn);

    attachmentsList.appendChild(itemDiv);
  });
}

// 获取文件图标
function getFileIcon(filename) {
  const ext = filename.split(".").pop().toLowerCase();
  const icons = {
    pdf: "📕",
    doc: "📄",
    docx: "📄",
    txt: "📝",
    xls: "📊",
    xlsx: "📊",
    ppt: "🎯",
    pptx: "🎯",
    zip: "📦",
    rar: "📦",
    json: "{}",
    xml: "📋",
    csv: "📊",
    sql: "🗄️",
    py: "🐍",
    js: "⚙️",
  };
  return icons[ext] || "📎";
}

// 删除附件
function removeAttachment(index) {
  pendingAttachments.splice(index, 1);
  renderAttachmentsPreview();
  showStatus("已移除附件", "success");
}

// 清空所有附件
function clearAllAttachments() {
  pendingAttachments = [];
  renderAttachmentsPreview();
}
// ========== 文档上传功能 ==========
// 动态创建文件输入并绑定事件
function bindDocUploadEvents() {
  // 如果已经创建过则跳过
  if (docFileInput) return;

  docFileInput = document.createElement("input");
  docFileInput.type = "file";
  docFileInput.multiple = true;
  docFileInput.accept = "*/*"; // 不限制格式
  docFileInput.style.display = "none";
  docFileInput.addEventListener("change", handleDocUpload);
  document.body.appendChild(docFileInput);

  // 点击按钮触发文件选择
  addDocBtn.addEventListener("click", () => {
    docFileInput.click();
  });
}

// 处理文档上传选择 - 添加到预览列表
async function handleDocUpload(event) {
  console.log("选择了文档进行上传...", event);
  const files = event.target.files;
  if (!files || files.length === 0) return;

  // 逐个处理文件
  for (let i = 0; i < files.length; i++) {
    const file = files[i];

    // 检查文件大小
    if (file.size > MAX_FILE_SIZE) {
      showStatus(`文件 "${file.name}" 太大（最大5MB）`, "error");
      continue;
    }

    // 检查附件数量限制
    if (pendingAttachments.length >= MAX_ATTACHMENTS) {
      showStatus(`最多只能上传 ${MAX_ATTACHMENTS} 个文件`, "error");
      break;
    }

    await processDocumentFile(file);
  }

  // 重置输入
  docFileInput.value = "";
}

// 处理单个文档文件 - 添加到预览列表
async function processDocumentFile(file) {
  try {
    const base64File = await readFileAsBase64(file);
    console.log(`处理文档: ${file.name}, 大小: ${file.size} 字节`);

    // 🎯 四层防护：确保 base64 是纯字符串，无任何对象或 DOM 元素引用
    let cleanBase64 = base64File;
    
    // 第一层：类型检查 - 确保不是 DOM 对象
    if (typeof cleanBase64 !== 'string') {
      console.error(`❌ 严重错误：base64File 不是字符串，类型是: ${typeof cleanBase64}`);
      throw new Error(`文件处理失败：返回的不是字符串类型`);
    }
    
    // 检查是否包含 DOM 元素序列化
    if (cleanBase64.includes('[object ')) {
      console.error(`❌ 严重错误：base64 包含序列化的对象`);
      throw new Error(`文件包含无效数据`);
    }
    
    // 第二层：移除前缀（如果有的话）
    if (cleanBase64.startsWith('data:')) {
      // 格式可能是: data:application/octet-stream;base64,{base64}
      const commaIdx = cleanBase64.indexOf(',');
      if (commaIdx > 0) {
        cleanBase64 = cleanBase64.substring(commaIdx + 1);
        console.log(`✅ 移除 data: 前缀，纯 Base64 长度: ${cleanBase64.length}`);
      }
    }
    
    // 第三层：验证 base64 格式
    if (!cleanBase64 || cleanBase64.length === 0) {
      throw new Error("❌ 文件 Base64 为空");
    }
    
    // 第四层：强制转换和裁剪（防止超大文件）
    cleanBase64 = String(cleanBase64).trim(); // 移除空格
    cleanBase64 = cleanBase64.substring(0, 2 * 1024 * 1024);  // 最大 2M Base64
    
    // 最终验证 Base64 格式（只检查前 100 字符）
    const base64Test = cleanBase64.substring(0, 100).trim();
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64Test)) {
      console.error(`❌ 错误：Base64 格式异常: ${base64Test.substring(0, 50)}`);
      throw new Error("文件 Base64 格式无效");
    }

    const attachment = {
      type: "document",
      name: String(file.name || 'document'),
      base64: cleanBase64,  // 纯 Base64 字符串，已验证
      size: file.size,
    };

    // 🎯 在添加前再次验证对象可序列化性
    try {
      JSON.stringify(attachment);  // 测试序列化
    } catch (e) {
      console.error("❌ 附件无法序列化:", e);
      throw new Error("文件格式异常，无法处理");
    }

    // 添加到待发送列表
    pendingAttachments.push(attachment);

    // 刷新预览
    renderAttachmentsPreview();
    showStatus(`已添加文件：${file.name}`, "success");
  } catch (error) {
    console.error("处理文件失败:", error);
    showStatus(`处理文件 "${file.name}" 失败`, "error");
  }
}

// 事件监听
sendBtn.addEventListener("click", () => sendMessage(false));
stopBtn.addEventListener("click", handleStopGeneration);
screenshotBtn.addEventListener("click", analyzeScreenshot);
settingsBtn.addEventListener("click", () => window.electronAPI.openSettings());
saveBtn.addEventListener("click", saveConversation);

// 只有当addImgBtn存在时才添加事件监听（防止崩溃）
if (addImgBtn) {
  addImgBtn.addEventListener("click", handleImageUpload);
}

configSelect.addEventListener("change", async () => {
  await updateConfigInfo();
  // 重新渲染模板，以便按照新选择的模型显示或隐藏图片生成按钮
  renderQuickTemplates();
  const selectedId = configSelect.value;
  if (selectedId) {
    await window.electronAPI.setActiveConfig(selectedId);
    const msg = window.getFriendlyMessage("configActivated");
    showStatus(msg.text, msg.type);
  }
});

userInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    sendMessage(false);
  }
});

// 输入框自动调整高度
function autoResizeTextarea() {
  userInput.style.height = "auto";
  const minHeight = 24;
  const maxHeight = 150;
  const newHeight = Math.min(
    Math.max(userInput.scrollHeight, minHeight),
    maxHeight,
  );
  userInput.style.height = newHeight + "px";
}

userInput.addEventListener("input", autoResizeTextarea);

// ========== 快捷模板功能 ==========

// 初始化模板
async function initializeTemplates() {
  try {
    // 加载预设模板
    builtinTemplatesConfig = await window.electronAPI.getBuiltinTemplates();
    allTemplates = builtinTemplatesConfig?.templates || [];

    // 渲染快捷模板栏
    renderQuickTemplates();
  } catch (error) {
    console.error("初始化模板失败:", error);
  }
}

// 渲染快捷模板栏
function renderQuickTemplates() {
  if (!quickTemplates) return;

  quickTemplates.innerHTML = "";

  // 获取快捷访问的模板 ID
  const quickAccessIds = builtinTemplatesConfig?.quickAccess || [
    // "generateImage",
    "summarize",
    "translate",
    "polish",
    "explain",
  ];

  // 找到对应的模板并渲染
  quickAccessIds.forEach((id) => {
    const template = allTemplates.find((t) => t.id === id);
    if (!template) return;

    const btn = document.createElement("button");
    btn.className = "template-quick-btn";
    btn.dataset.templateId = template.id;
    btn.innerHTML = `
      <span class="template-icon">${template.icon}</span>
      <span>${template.name}</span>
    `;
    btn.addEventListener("click", () => applyTemplate(template));

    // 如果是生成图片模板，且当前选中模型支持图片生成，则显示图片生成按钮
    if (template.id === "generateImage") {
      const imageGenSupported = checkCurrentImageGenSupport();
      if (imageGenSupported) {
        const genBtn = document.createElement("button");
        genBtn.className = "template-genimg-btn";
        genBtn.style.marginLeft = "8px";
        genBtn.style.fontSize = "12px";
        genBtn.textContent = "🖼 生成图片";
        genBtn.title = "使用生成图片模型";

        genBtn.addEventListener("click", async (e) => {
          e.stopPropagation();
          const prompt = template.prompt || userInput.value.trim();
          await generateImageFromPrompt(prompt);
        });

        const wrapper = document.createElement("span");
        wrapper.appendChild(btn);
        wrapper.appendChild(genBtn);
        quickTemplates.appendChild(wrapper);
        return;
      }
    }

    quickTemplates.appendChild(btn);
  });
}

// 应用模板
function applyTemplate(template) {
  const currentText = userInput.value.trim();
  let promptText = template.prompt;

  // 替换占位符
  if (promptText.includes("{{text}}")) {
    promptText = promptText.replace(/\{\{text\}\}/g, currentText || "");
  } else if (currentText) {
    // 如果模板没有占位符但输入框有内容，追加到末尾
    promptText = promptText + "\n\n" + currentText;
  }

  userInput.value = promptText;
  autoResizeTextarea();
  userInput.focus();

  showStatus(`✨ 已应用模板「${template.name}」`, "success");
}

// 通用的图片生成触发函数（用于 generateImage 模板按钮）
async function generateImageFromPrompt(prompt) {
  if (!prompt || prompt.trim().length === 0) {
    showStatus("请输入文本后再生成图片", "info");
    return;
  }

  // 禁用相关输入
  userInput.disabled = true;
  sendBtn.disabled = true;
  saveBtn.disabled = true;
  screenshotBtn.disabled = true;

  showLoading();

  try {
    const result = await window.electronAPI.generateImage(prompt, {});
    // 打印完整返回，便于前端查看 rawResponse / debug 字段
    console.log("generateImage result:", result);
    hideLoading();
    // 兼容多种返回：
    // 1) result 是字符串（纯 base64）
    // 2) result.data 是单个 base64 字符串
    // 3) result.data 是数组，数组项包含 b64_json 或 url
    // 4) provider 返回的 base64 可能位于嵌套字段（output/outputs/data/...），尝试递归查找长 base64 字符串

    // 辅助：递归在对象中查找长的 base64-like 字符串
    function findBase64InObject(obj) {
      const base64Re = /[A-Za-z0-9+/=]{200,}/; // 长字符串倾向于是图片
      try {
        if (!obj) return null;
        if (typeof obj === "string") {
          const s = obj;
          const m = s.match(base64Re);
          return m ? m[0] : null;
        }
        if (Array.isArray(obj)) {
          for (const it of obj) {
            const found = findBase64InObject(it);
            if (found) return found;
          }
        } else if (typeof obj === "object") {
          for (const k of Object.keys(obj)) {
            const found = findBase64InObject(obj[k]);
            if (found) return found;
          }
        }
      } catch (e) {
        return null;
      }
      return null;
    }

    // 优先尝试常见字段
    const tryExtract = () => {
      if (typeof result === "string")
        return result.startsWith("data:") ? result.split(",")[1] : result;
      if (result && typeof result === "object") {
        if (typeof result.data === "string") return result.data;
        if (Array.isArray(result.data)) {
          for (const item of result.data) {
            if (!item) continue;
            if (item.b64_json) return item.b64_json;
            if (item.b64) return item.b64;
            if (item.image) return item.image;
            if (item.base64) return item.base64;
            if (item.url && String(item.url).startsWith("data:")) {
              return String(item.url).split(",")[1];
            }
            // 常见：某些 provider 返回 output: [{ mime_type, data }] 或 output: [{ image: "data:..." }]
            if (item.output) {
              const f = findBase64InObject(item.output);
              if (f) return f;
            }
          }
        }
        // rawResponse 或其它嵌套位置也尝试寻找
        const nested = findBase64InObject(result.rawResponse || result);
        if (nested) return nested;
      }
      return null;
    };

    const extracted = tryExtract();
    if (extracted) {
      // 如果 extracted 看起来是 data URI，去掉前缀
      const pure = String(extracted).startsWith("data:")
        ? String(extracted).split(",")[1]
        : extracted;
      addMessage("assistant", "🖼 生成图片", null, pure);
      showStatus("图片生成完成", "success");
      return;
    }
    if (typeof result === "string") {
      // 纯 base64 字符串
      const pure = result.startsWith("data:") ? result.split(",")[1] : result;
      addMessage("assistant", "🖼 生成图片", null, pure);
      showStatus("图片生成完成", "success");
    } else if (result && typeof result === "object") {
      // 如果 result.data 是数组
      const items = Array.isArray(result.data) ? result.data : [result.data];
      let anyShown = false;

      for (const item of items) {
        if (!item) continue;
        if (item.b64_json) {
          // b64_json 是纯 base64
          addMessage("assistant", "🖼 生成图片", null, item.b64_json);
          anyShown = true;
        } else if (item.url) {
          // 直接显示 URL（通常是 DALL·E 返回），并附加下载/放大功能
          const msg = addMessage("assistant", "🖼 生成图片：");
          const img = document.createElement("img");
          img.src = item.url;
          img.className = "screenshot-preview";
          img.style.cursor = "pointer";
          img.addEventListener("click", () => window.open(item.url, "_blank"));

          const controls = document.createElement("div");
          controls.className = "image-controls";
          const dl = document.createElement("a");
          dl.href = item.url;
          dl.textContent = "下载";
          dl.className = "image-download";
          dl.target = "_blank";
          controls.appendChild(dl);

          msg.appendChild(img);
          msg.appendChild(controls);
          anyShown = true;
        }
      }

      if (!anyShown) {
        const err = (result && result.error) || "未返回图片数据";
        showStatus("图片生成失败: " + err, "error");
      } else {
        showStatus("图片生成完成", "success");
      }
    } else {
      const err = (result && result.error) || "生成失败";
      showStatus("图片生成失败: " + err, "error");
    }
  } catch (error) {
    hideLoading();
    console.error("生成图片失败:", error);
    showStatus("图片生成出错: " + (error?.message || error), "error");
  } finally {
    userInput.disabled = false;
    sendBtn.disabled = false;
    saveBtn.disabled = false;
    screenshotBtn.disabled = false;
  }
}

// 可选：把 URL 转为纯 base64（当你想统一用 addMessage 的 base64 路径时可用）
async function urlToBase64(url) {
  const resp = await fetch(url);
  const blob = await resp.blob();
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const parts = reader.result.split(",");
      resolve(parts[1]);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// 初始化
userInput.focus();
initializeApp();
