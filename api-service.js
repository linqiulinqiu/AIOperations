// 多配置 API 服务 - 支持最新模型、智能视觉分析和MCP工具调用
const axios = require("axios");
const path = require("path");
const fs = require("fs");
const config = require("./config");
const store = require("./store");

// MCP客户端（延迟加载，避免循环依赖）
let mcpClient = null;
function getMcpClient() {
  if (!mcpClient) {
    mcpClient = require("./mcp-client");
  }
  return mcpClient;
}

// 友好的错误消息处理
function formatFriendlyError(error) {
  const errorStr = String(error).toLowerCase();

  if (errorStr.includes("api key") || errorStr.includes("401")) {
    return "🔑 API 密钥好像不对呢~ 请检查一下配置~";
  }
  if (errorStr.includes("quota") || errorStr.includes("balance")) {
    return "💰 配额用完啦！需要充值或等待重置哦~";
  }
  if (errorStr.includes("rate limit") || errorStr.includes("429")) {
    return "🚦 请求太频繁啦，柴柴累了，休息一下再试吧~";
  }
  if (errorStr.includes("timeout") || errorStr.includes("timed out")) {
    return "⏱️ 等待时间太长了，网络可能有点慢呢~";
  }
  if (
    errorStr.includes("network") ||
    errorStr.includes("enotfound") ||
    errorStr.includes("econnrefused")
  ) {
    return "🌐 网络连接似乎有点问题，检查一下网络吧~";
  }
  if (errorStr.includes("403")) {
    return "🚫 没有访问权限哦~ 可能需要开通或升级服务~";
  }
  if (errorStr.includes("404")) {
    return "🔍 找不到这个地址呢，确认 API URL 是否正确~";
  }
  if (
    errorStr.includes("500") ||
    errorStr.includes("502") ||
    errorStr.includes("503")
  ) {
    return "💥 服务器那边出了点问题，过会儿再试试吧~";
  }

  return `遇到了一点小问题：${error}`;
}

class APIService {
  // 检查配置是否支持视觉
  checkVisionSupport(apiConfig) {
    const { provider, selectedModel } = apiConfig;
    const template = config.providerTemplates[provider];

    if (!template) return false;

    const model = template.models.find((m) => m.id === selectedModel);
    return model?.supportsVision === true;
  }

  // 通用测试连接方法
  async testConnection(apiConfig) {
    const { provider, apiUrl, apiKey, selectedModel } = apiConfig;
    const template = config.providerTemplates[provider];
    console.log("API test Connection：", provider, apiUrl, selectedModel);
    if (!template) {
      return {
        success: false,
        error:
          "咦？这个提供商我还不认识呢 🤔\n\n试试选择 DeepSeek、Gemini 或 OpenAI 兼容的吧~",
      };
    }

    try {
      // Gemini 使用特殊的 API 格式
      if (provider === "gemini") {
        return await this.testGemini(apiUrl, apiKey, selectedModel);
      }

      // Claude 使用 Anthropic API 格式
      if (provider === "claude") {
        return await this.testClaude(apiUrl, apiKey, selectedModel);
      }

      // 如果所选模型是图片生成模型，使用图片生成接口测试
      // const providerTemplate = config.providerTemplates[provider];
      // const modelInfo = providerTemplate?.models?.find(
      //   (m) => m.id === selectedModel
      // );
      // if (modelInfo?.supportsImageGen) {
      //   return await this.testOpenAIImage(apiUrl, apiKey, selectedModel);
      // }

      // 其他所有供应商都使用 OpenAI 兼容格式（对话）
      // 包括: deepseek, openai, zhipu, moonshot, yi, siliconflow, groq, custom
      return await this.testOpenAICompatible(apiUrl, apiKey, selectedModel);
    } catch (error) {
      return { success: false, error: formatFriendlyError(error) };
    }
  }

  // 测试 OpenAI 兼容的图片生成接口（简单调用，验证模型可用）
  // async testOpenAIImage(apiUrl, apiKey, model) {
  //   try {
  //     // 推断 images endpoint
  //     let base = apiUrl;
  //     // 如果传入的是 chat completions endpoint，则替换为 images endpoint
  //     base = base.replace(/\/chat\/completions.*$/i, "");
  //     if (!/\/v1\//.test(base)) base = base.replace(/\/$/, "") + "/v1";
  //     const imagesUrl = base.replace(/\/$/, "") + "/images/generations";

  //     const resp = await axios.post(
  //       imagesUrl,
  //       {
  //         model: model,
  //         prompt: "test",
  //         n: 1,
  //         size: "256x256",
  //       },
  //       {
  //         headers: {
  //           "Content-Type": "application/json",
  //           Authorization: `Bearer ${apiKey}`,
  //         },
  //         timeout: 15000,
  //       }
  //     );

  //     return { success: true, message: "✅ 图片接口可用", response: resp.data };
  //   } catch (error) {
  //     console.error(
  //       "图片接口测试失败:",
  //       error?.response?.data || error?.message || error
  //     );
  //     const friendlyError = formatFriendlyError(
  //       error.response?.data?.error?.message || error.message || error
  //     );
  //     return { success: false, error: friendlyError };
  //   }
  // }

  // 测试 Claude (Anthropic) API
  async testClaude(apiUrl, apiKey, model) {
    try {
      const response = await axios.post(
        apiUrl,
        {
          model: model,
          max_tokens: 10,
          messages: [{ role: "user", content: "你好" }],
        },
        {
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          // timeout: 15000,
        },
      );

      return {
        success: true,
        message: "✅ 耶！Claude 连接成功啦~ 可以开始对话了！",
        response: response.data,
      };
    } catch (error) {
      console.error("Claude API测试失败:", error);
      const friendlyError = formatFriendlyError(
        error.response?.data?.error?.message || error.message,
      );
      return {
        success: false,
        error: friendlyError,
      };
    }
  }

  // 测试 OpenAI 兼容 API（DeepSeek、OpenAI、自定义）
  async testOpenAICompatible(apiUrl, apiKey, model) {
    let log;
    let finalUrl = apiUrl;
    if (apiUrl.endsWith("/v1") || apiUrl.endsWith("/v1/")) {
      finalUrl = apiUrl.replace(/\/v1\/?$/, "/v1/chat/completions");
    }
    let data = {};
    const text = "帮我生成图片：a cute puppy.";
    if (text.includes("帮我生成图片")) {
      data = {
        model: model,
        prompt: "a cute puppy playing in the park.",
        n: 1,
        size: "1024x1024",
        quality: "low",
      };
    } else {
      data = {
        model: model,
        messages: [{ role: "user", content: text }],
        max_tokens: 10,
      };
    }
    try {
      // 自动处理 URL：如果是 base URL (以 /v1 结尾)，自动追加 /chat/completions
      const response = await axios.post(finalUrl, data, {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        // timeout: 15000,
      });
      log = response;
      // window.ElectronAPI.saveLog(JSON.stringify(log), "apiSuc-testlog1.json");
      return {
        success: true,
        message: "✅ 耶！连接成功啦~ 可以开始对话了！",
        response: response.data,
      };
    } catch (error) {
      console.error("服务端返回错误 final：", error);
      const friendlyError = formatFriendlyError(
        error.response?.data?.error?.message || error.message,
      );
      log = error;
      window.ElectronAPI.saveLog(JSON.stringify(log), "apiErr-testlog1.json");
      return {
        success: false,
        error: friendlyError,
      };
    }
  }

  // 测试 Gemini API
  async testGemini(apiUrl, apiKey, model) {
    try {
      if (model.includes("image")) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro-image-preview:generateContent?x-goog-api-key=${apiKey}`;
        const response = await axios.post(
          url,
          {
            content: "生成一张可爱的狗狗在公园玩耍的图片。",
            imageConfig: {
              aspectRatio: "16:9",
              imageSize: "4K",
            },
          },
          {
            headers: {
              "Content-Type": "application/json",
            },
            // timeout: 160000,
          },
        );
        console.log("Gemini Image Test Response:", response);
        for (const part of response.candidates[0].content.parts) {
          if (part.inlineData) {
            const imageData = part.inlineData.data;
            const buffer = Buffer.from(imageData, "base64");
            fs.writeFileSync("weather_tokyo.png", buffer);
          }
        }
      } else {
        const url = `${apiUrl}/${model}:generateContent?key=${apiKey}`;

        const response = await axios.post(
          url,
          {
            contents: [
              {
                role: "user",
                parts: [{ text: "你好" }],
              },
            ],
          },
          {
            headers: {
              "Content-Type": "application/json",
            },
            // timeout: 15000,
          },
        );

        return {
          success: true,
          message: "✅ 耶！连接成功啦~ 可以开始对话了！",
          response: response.data,
        };
      }
    } catch (error) {
      console.error("Gemini测试失败:", error);
      const friendlyError = formatFriendlyError(
        error.response?.data?.error?.message || error.message,
      );
      return {
        success: false,
        error: friendlyError,
      };
    }
  }

  // 压缩 Base64 图片（真实压缩 - 转为 Buffer 并重新编码）
  async compressBase64Image(base64Image, maxSizeKB = 500) {
    try {
      // 检查原始大小
      const originalSizeKB = base64Image.length / 1024;
      console.log(`📊 原始图片大小: ${originalSizeKB.toFixed(2)} KB`);

      if (originalSizeKB <= maxSizeKB) {
        return base64Image; // 已经足够小
      }

      // 方案：使用 sharp 库进行真实压缩（如果可用）
      try {
        const sharp = require("sharp");

        // 将 base64 转为 Buffer
        const imageBuffer = Buffer.from(base64Image, "base64");

        // 逐步降低质量直到满足大小要求
        let quality = 80; // 初始质量
        let compressedBuffer = imageBuffer;
        let attempts = 0;

        while (
          compressedBuffer.length / 1024 > maxSizeKB &&
          quality > 10 &&
          attempts < 5
        ) {
          compressedBuffer = await sharp(imageBuffer)
            .jpeg({ quality: quality, progressive: true })
            .toBuffer();

          quality -= 15; // 每次降低15%的质量
          attempts++;
        }

        // 转回 base64
        const compressedBase64 = compressedBuffer.toString("base64");
        const compressedSizeKB = compressedBase64.length / 1024;

        console.log(
          `✅ 使用 sharp 压缩：${compressedSizeKB.toFixed(2)} KB (质量: ${quality + 15}%, ${attempts} 次迭代)`,
        );

        return compressedBase64;
      } catch (sharpError) {
        // 如果 sharp 不可用或出错，使用简单的质量降级方案
        console.log("⚠️ sharp 库不可用，使用备用压缩方案");

        // 备用方案：保留前 N 个字节的有效 base64 数据
        // 计算目标字节数
        const targetLength = Math.floor((maxSizeKB * 1024 * 3) / 4); // base64 = 原始的 4/3

        if (base64Image.length <= targetLength) {
          return base64Image;
        }

        // 安全地截断 base64（保持有效的 4 字符块）
        const safeLength = Math.floor(targetLength / 4) * 4;
        const truncated = base64Image.substring(0, safeLength);

        // 添加必要的填充
        let padded = truncated;
        while (padded.length % 4 !== 0) {
          padded += "=";
        }

        const compressedSizeKB = padded.length / 1024;
        console.log(`⚙️ 使用截断方案：${compressedSizeKB.toFixed(2)} KB`);

        return padded;
      }
    } catch (error) {
      console.error("❌ 图片压缩失败:", error.message);
      return base64Image; // 压缩失败则使用原始图片
    }
  }

  // DeepSeek 专用视觉 API（处理严格的 token 限制）
  async callDeepSeekWithVision(messages, base64Image, apiConfig) {
    const { apiUrl, apiKey, selectedModel, name } = apiConfig;

    try {
      console.log(`📸 DeepSeek 视觉分析 - ${name}`);

      // 🎯 DeepSeek 对 token 限制极其严格，必须极致压缩
      // 第一步：激进压缩到 150KB（远小于 200KB）
      let compressedImage = await this.compressBase64Image(base64Image, 150);

      // 验证 base64 数据
      if (!compressedImage || compressedImage.length === 0) {
        throw new Error("❌ 图片数据为空");
      }

      const base64Regex = /^[A-Za-z0-9+/]*={0,2}$/;
      if (!base64Regex.test(compressedImage)) {
        throw new Error("❌ 图片 base64 数据格式无效");
      }

      console.log(
        `✅ 图片已验证：${(compressedImage.length / 1024).toFixed(2)} KB`,
      );

      // 🎯 极简消息格式，最小化 token 消耗
      // 获取最后一条用户消息的内容（可能包含文档信息）
      const userContent = messages[messages.length - 1].content;

      const visionMessages = [
        ...messages.slice(0, -1),
        {
          role: "user",
          // 🎯 保留完整的用户消息（包含文档信息），然后添加图片
          content: `${userContent}\n\ndata:image/jpeg;base64,${compressedImage}`,
        },
      ];

      console.log(`🔗 ${name} API - 发送格式（带文档和图片）`);
      console.log(
        `   总消息字符数: ${visionMessages[visionMessages.length - 1].content.length}`,
      );

      const response = await axios.post(
        apiUrl,
        {
          model: selectedModel,
          messages: visionMessages,
          max_tokens: 500, // 🎯 进一步降低到 500（从 1000）
          temperature: 0.3, // 降低创意度，减少 token
        },
        {
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          timeout: 60000,
        },
      );

      const responseContent =
        response.data.choices?.[0]?.message?.content || "";
      if (!responseContent) {
        throw new Error(`❌ ${name} API 返回空响应`);
      }

      return {
        success: true,
        content: responseContent,
        model: `${name} (${selectedModel})`,
      };
    } catch (error) {
      console.error(`❌ DeepSeek 视觉 API 调用失败:`, error.message);

      if (error.response?.data?.error) {
        console.error("API 错误详情:", error.response.data.error);
      }

      const friendlyError = formatFriendlyError(
        error.response?.data?.error?.message || error.message,
      );
      return {
        success: false,
        error: friendlyError,
      };
    }
  }

  // 调用 OpenAI 兼容 API（支持视觉）- 简化版
  async callOpenAICompatibleWithVision(messages, base64Image, apiConfig) {
    const { apiUrl, apiKey, selectedModel, name } = apiConfig;

    try {
      console.log(`📸 OpenAI 兼容 API 视觉分析 - ${name}`);

      // 压缩图片到合理大小（300KB）
      let compressedImage = await this.compressBase64Image(base64Image, 300);

      // 验证 base64 数据
      if (!compressedImage || compressedImage.length === 0) {
        throw new Error("❌ 图片数据为空");
      }

      const base64Regex = /^[A-Za-z0-9+/]*={0,2}$/;
      if (!base64Regex.test(compressedImage)) {
        throw new Error("❌ 图片 base64 数据格式无效");
      }

      console.log(
        `✅ 图片已验证：${(compressedImage.length / 1024).toFixed(2)} KB`,
      );

      // 获取消息内容（可能包含文档信息）
      const userContent = messages[messages.length - 1].content;

      // 标准 OpenAI 格式：text + image_url
      const visionMessages = [
        ...messages.slice(0, -1),
        {
          role: "user",
          content: [
            {
              type: "text",
              text: userContent, // 这可能包含文档信息
            },
            {
              type: "image_url",
              image_url: {
                url: `data:image/jpeg;base64,${compressedImage}`,
              },
            },
          ],
        },
      ];

      console.log(`🔗 ${name} API - 发送标准格式（含图片 + 文档信息）`);

      const response = await axios.post(
        apiUrl,
        {
          model: selectedModel,
          messages: visionMessages,
          max_tokens: 2000,
        },
        {
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          timeout: 60000,
        },
      );

      const responseContent =
        response.data.choices?.[0]?.message?.content || "";
      if (!responseContent) {
        throw new Error(`❌ ${name} API 返回空响应`);
      }

      return {
        success: true,
        content: responseContent,
        model: `${name} (${selectedModel})`,
      };
    } catch (error) {
      console.error(`❌ OpenAI 兼容视觉 API 调用失败:`, error.message);

      if (error.response?.data?.error) {
        console.error("API 错误详情:", error.response.data.error);
      }

      const friendlyError = formatFriendlyError(
        error.response?.data?.error?.message || error.message,
      );
      return {
        success: false,
        error: friendlyError,
      };
    }
  }

  // 判断当前模型是否允许自定义 temperature（某些新模型只允许默认值）
  //function supportsCustomTemperature(apiConfig) {
  //   try {
  //     const model = apiConfig?.selectedModel || "";
  //     const disallowed = ["chatgpt-5-latest", "gpt-5"]; // 不支持自定义 temperature 的模型列表
  //     return !disallowed.includes(model);
  //   } catch (e) {
  //     return true;
  //   }
  // }

  // 调用 OpenAI 兼容 API（普通对话）
  async callOpenAICompatible(messages, apiConfig) {
    const { apiUrl, apiKey, selectedModel, name } = apiConfig;

    try {
      // 判断是否为图片生成请求（简单关键字检测）
      const lastUser = [...messages].reverse().find((m) => m.role === "user");
      const lastText = (lastUser && lastUser.content) || "";
      const wantsImage =
        /\*帮我生成图片\*|create image|generate image|dall-?e/i.test(lastText);
      console.log("callOpenAICompatible -> 是否生成图片:", wantsImage);
      if (wantsImage) {
        // 使用传入的 apiUrl 直接发起图片生成请求（不再构建或替换 URL）
        const url = (apiUrl || "").replace(/\/$/, "");
        const prompt = lastText || messages.map((m) => m.content).join("\n");
        const body = {
          model: selectedModel,
          prompt: prompt,
          n: 1,
          size: "1024x1024",
          quality: "low",
        };

        // 打印传入的数据以便调试（注意不要打印敏感的 apiKey）
        console.log("Image generation request -> url:", url);
        console.log("Image generation request -> body:", JSON.stringify(body));

        try {
          const response = await axios.post(url, body, {
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${apiKey}`,
            },
            responseType: "json",
            // timeout: 30000,
          });

          // 打印完整响应用于调试（status / headers / data）
          try {
            console.log("Image generation response status:", response.status);
            console.log("Image generation response headers:", response.headers);
            console.log(
              "Image generation response data:",
              JSON.stringify(response.data),
            );
          } catch (e) {
            console.log("Image generation response (raw):", response);
          }

          return {
            success: true,
            content: response.data?.data,
            model: `${name} (${selectedModel})`,
            endpointUsed: url,
            rawResponse: response.data,
            status: response.status,
            responseHeaders: response.headers,
          };
        } catch (err) {
          // 记录完整错误信息以便排查
          console.error("Image generation request failed full:", err);
          console.error("Error config:", err?.config);
          console.error("Error request:", err?.request);
          console.error("Error response:", err?.response);

          const friendlyError = formatFriendlyError(
            err?.response?.data?.error?.message || err?.message || err,
          );

          // 返回时包含调试字段，渲染进程可以展示或复制给我们排查
          return {
            success: false,
            error: friendlyError,
            debug: {
              status: err?.response?.status,
              headers: err?.response?.headers,
              data: err?.response?.data,
              message: err?.message,
            },
          };
        }
      }

      // 普通对话逻辑（与 testOpenAICompatible 保持一致的 finalUrl 处理）
      let finalUrl = apiUrl;
      if (apiUrl.endsWith("/v1") || apiUrl.endsWith("/v1/")) {
        console.log(
          "callOpenAICompatible -> API URL 以 /v1 结尾，自动替换为 /v1/chat/completions",
        );
        finalUrl = apiUrl.replace(/\/v1\/?$/, "/v1/chat/completions");
      }
      console.log("callOpenAICompatible -> 最终 URL:", finalUrl);

      // 🎯 关键诊断：查看最后一条消息的内容
      const lastMsg = messages[messages.length - 1];
      console.log(`\n📊 ===== 发送给 ${name} API 的最后一条消息 =====`);
      console.log(`消息长度: ${(lastMsg?.content || "").length} 字符`);
      if ((lastMsg?.content || "").includes("【文档附件】")) {
        console.log(`✅ 发现文档附件标记！`);
        const docMatch = (lastMsg?.content || "").match(/【文件.*?】/g);
        if (docMatch) {
          console.log(`📄 文档数量: ${docMatch.length}`);
          docMatch.forEach((m, i) => console.log(`   ${i + 1}. ${m}`));
        }
      } else if (
        (lastMsg?.content || "").includes("data:application/octet-stream")
      ) {
        console.log(`✅ 发现 Base64 数据!`);
        const base64Matches = (lastMsg?.content || "").match(
          /data:application\/octet-stream;base64,/g,
        );
        console.log(`📦 Base64 数据块: ${base64Matches?.length || 0} 个`);
      } else {
        console.log(`⚠️ 消息中未发现文档附件数据`);
        console.log(
          `消息摘录: ${(lastMsg?.content || "").substring(0, 150)}...`,
        );
      }
      console.log(`===== 消息内容结束 =====\n`);

      const body = {
        model: selectedModel,
        messages: messages,
        max_tokens: 8000,
      };

      const response = await axios.post(finalUrl, body, {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        // timeout: 50000,
      });

      return {
        success: true,
        content: response.data.choices[0].message.content,
        model: `${name} (${selectedModel})`,
      };
    } catch (error) {
      console.error("API调用失败:", error);
      const friendlyError = formatFriendlyError(
        error.response?.data?.error?.message || error.message,
      );
      return {
        success: false,
        error: friendlyError,
      };
    }
  }

  // 调用 OpenAI 兼容的图片生成模型
  // async generateImage(prompt, apiConfig, options = {}) {
  //   const { apiUrl, apiKey, selectedModel, name } = apiConfig;

  //   try {
  //     // 推断 images endpoint
  //     let base = apiUrl;
  //     base = base.replace(/\/chat\/completions.*$/i, "");
  //     if (!/\/v1\//.test(base)) base = base.replace(/\/$/, "") + "/v1";
  //     const imagesUrl = base.replace(/\/$/, "") + "/images/generations";

  //     const body = {
  //       model: selectedModel,
  //       prompt: prompt,
  //       n: options.n || 1,
  //       size: options.size || "1024x1024",
  //     };

  //     const response = await axios.post(imagesUrl, body, {
  //       headers: {
  //         "Content-Type": "application/json",
  //         Authorization: `Bearer ${apiKey}`,
  //       },
  //       responseType: "json",
  //     });

  //     // 支持两种返回：data[x].b64_json 或 data[x].url
  //     const item = response.data?.data?.[0];
  //     if (!item) throw new Error("无效的图片生成返回结果");

  //     if (item.b64_json) {
  //       return {
  //         success: true,
  //         data: item.b64_json,
  //         model: `${name} (${selectedModel})`,
  //       };
  //     }

  //     if (item.url) {
  //       // 如果返回 URL，则尝试下载并转换为 base64
  //       try {
  //         const imgResp = await axios.get(item.url, {
  //           responseType: "arraybuffer",
  //         });
  //         const b64 = Buffer.from(imgResp.data, "binary").toString("base64");
  //         return {
  //           success: true,
  //           data: b64,
  //           model: `${name} (${selectedModel})`,
  //         };
  //       } catch (err) {
  //         return {
  //           success: true,
  //           data: item.url,
  //           model: `${name} (${selectedModel})`,
  //         };
  //       }
  //     }

  //     return { success: false, error: "图片生成返回格式未知" };
  //   } catch (error) {
  //     console.error(
  //       "图片生成失败:",
  //       error?.response?.data || error?.message || error
  //     );
  //     const friendlyError = formatFriendlyError(
  //       error.response?.data?.error?.message || error.message || error
  //     );
  //     return { success: false, error: friendlyError };
  //   }
  // }

  // 调用 Gemini API（支持视觉）
  async callGeminiWithVision(messages, imageData, apiConfig) {
    const { apiUrl, apiKey, selectedModel, name } = apiConfig;

    try {
      // 支持单张或多张图片（imageData可能是字符串或数组）
      const imageArray = Array.isArray(imageData) ? imageData : [imageData];

      console.log(`📸 Gemini 视觉分析 - 处理 ${imageArray.length} 张图片`);

      // 压缩所有图片
      const compressedImages = await Promise.all(
        imageArray.map((img) => this.compressBase64Image(img, 300)), // Gemini 更严格，用 300KB 限制
      );

      // 验证 base64 数据的有效性
      const validImages = compressedImages.filter((img) => {
        if (!img || img.length === 0) return false;
        // 检查是否是有效的 base64（只包含 base64 字符集 + 填充）
        const base64Regex = /^[A-Za-z0-9+/]*={0,2}$/;
        return base64Regex.test(img);
      });

      if (validImages.length === 0) {
        throw new Error("❌ 图片压缩后无效，无法发送到 Gemini API");
      }

      if (validImages.length < imageArray.length) {
        console.warn(
          `⚠️ ${imageArray.length - validImages.length} 张图片验证失败，已过滤`,
        );
      }

      // 构建 parts 数组：文本 + 所有有效图片
      const parts = [
        { text: messages[messages.length - 1].content },
        ...validImages.map((img) => ({
          inline_data: {
            mime_type: "image/jpeg", // 使用 JPEG 提高兼容性
            data: img,
          },
        })),
      ];

      const url = `${apiUrl}/${selectedModel}:generateContent?key=${apiKey}`;

      console.log(`🔗 Gemini API 端点: ${url.replace(apiKey, "***")}`);

      const response = await axios.post(
        url,
        {
          contents: [
            {
              role: "user",
              parts,
            },
          ],
        },
        {
          headers: {
            "Content-Type": "application/json",
          },
          timeout: 60000, // 增加到 60 秒
        },
      );

      const responseText =
        response.data.candidates?.[0]?.content?.parts?.[0]?.text || "";
      if (!responseText) {
        throw new Error("❌ Gemini API 返回空响应");
      }

      return {
        success: true,
        content: responseText,
        model: `${name} (${selectedModel})`,
      };
    } catch (error) {
      console.error("❌ Gemini 视觉API调用失败:", error.message);

      // 详细的错误信息
      if (error.response?.data?.error) {
        console.error("Gemini 错误详情:", error.response.data.error);
      }

      const friendlyError = formatFriendlyError(
        error.response?.data?.error?.message || error.message,
      );
      return {
        success: false,
        error: friendlyError,
      };
    }
  }

  // 调用 Gemini API（普通对话）
  async callGemini(messages, apiConfig) {
    const { apiUrl, apiKey, selectedModel, name } = apiConfig;

    try {
      // 转换消息格式
      const contents = messages.map((msg) => ({
        role: msg.role === "assistant" ? "model" : "user",
        parts: [{ text: msg.content }],
      }));

      const url = `${apiUrl}/${selectedModel}:generateContent?key=${apiKey}`;

      const response = await axios.post(
        url,
        { contents },
        {
          headers: {
            "Content-Type": "application/json",
          },
        },
      );

      return {
        success: true,
        content: response.data.candidates[0].content.parts[0].text,
        model: `${name} (${selectedModel})`,
      };
    } catch (error) {
      console.error("Gemini调用失败:", error);
      const friendlyError = formatFriendlyError(
        error.response?.data?.error?.message || error.message,
      );
      return {
        success: false,
        error: friendlyError,
      };
    }
  }

  //图片- 截图分析 - 使用当前激活的配置（如果支持视觉）
  async analyzeScreenshot(base64Image) {
    const activeConfig = store.getActiveConfig();

    if (!activeConfig || !activeConfig.apiKey) {
      return {
        success: false,
        error: "汪汪~ 还没配置 API 呢！\n\n去设置页面添加一个吧~ 🔧",
      };
    }

    // 检查是否支持视觉
    if (!this.checkVisionSupport(activeConfig)) {
      const template = config.providerTemplates[activeConfig.provider];
      const model = template?.models.find(
        (m) => m.id === activeConfig.selectedModel,
      );

      // 查找该提供商下支持视觉的模型
      const visionModels = template?.models.filter((m) => m.supportsVision);
      const visionModelNames = visionModels?.map((m) => m.name).join("、");

      return {
        success: false,
        error: `🎨 当前模型 "${
          model?.name || activeConfig.selectedModel
        }" 还不会看图片呢~\n\n推荐试试这些支持视觉的模型：\n${
          visionModelNames || "DeepSeek-V3.2 Chat、Gemini 2.5 Flash、GPT-4o"
        }\n\n💡 在设置中切换模型就可以啦！`,
      };
    }

    const { provider } = activeConfig;

    // 构建分析消息
    const analysisMessage = [
      {
        role: "user",
        content:
          "请分析这张屏幕截图，告诉我用户遇到了什么问题，或者画面里有什么？请用中文回答。",
      },
    ];

    try {
      if (provider === "gemini") {
        return await this.callGeminiWithVision(
          analysisMessage,
          base64Image,
          activeConfig,
        );
      } else if (provider === "claude") {
        return await this.callClaudeWithVision(
          analysisMessage,
          base64Image,
          activeConfig,
        );
      } else {
        // DeepSeek、OpenAI等使用OpenAI兼容格式
        return await this.callOpenAICompatibleWithVision(
          analysisMessage,
          base64Image,
          activeConfig,
        );
      }
    } catch (error) {
      const friendlyError = formatFriendlyError(error.message);
      return {
        success: false,
        error: friendlyError,
      };
    }
  }

  // 调用 Claude API（支持视觉）
  async callClaudeWithVision(messages, imageData, apiConfig) {
    const { apiUrl, apiKey, selectedModel, name } = apiConfig;

    try {
      // 支持单张或多张图片（imageData可能是字符串或数组）
      const imageArray = Array.isArray(imageData) ? imageData : [imageData];

      console.log(`📸 Claude 视觉分析 - 处理 ${imageArray.length} 张图片`);

      // 压缩所有图片
      const compressedImages = await Promise.all(
        imageArray.map((img) => this.compressBase64Image(img, 400)), // Claude 限制 400KB
      );

      // 验证 base64 数据
      const validImages = compressedImages.filter((img) => {
        if (!img || img.length === 0) return false;
        const base64Regex = /^[A-Za-z0-9+/]*={0,2}$/;
        return base64Regex.test(img);
      });

      if (validImages.length === 0) {
        throw new Error("❌ 图片数据无效，无法发送到 Claude API");
      }

      // 构建 content 数组：文本 + 所有有效图片
      const content = [
        {
          type: "text",
          text: messages[messages.length - 1].content,
        },
        ...validImages.map((img) => ({
          type: "image",
          source: {
            type: "base64",
            media_type: "image/jpeg", // 使用 JPEG 兼容性更好
            data: img,
          },
        })),
      ];

      console.log(`🔗 Claude API - 准备发送 ${validImages.length} 张图片`);

      const response = await axios.post(
        apiUrl,
        {
          model: selectedModel,
          max_tokens: 4096,
          messages: [
            {
              role: "user",
              content,
            },
          ],
        },
        {
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          timeout: 60000, // 增加到 60 秒
        },
      );

      const responseContent = response.data.content?.[0]?.text || "";
      if (!responseContent) {
        throw new Error("❌ Claude API 返回空响应");
      }

      return {
        success: true,
        content: responseContent,
        model: `${name} (${selectedModel})`,
      };
    } catch (error) {
      console.error("❌ Claude 视觉API调用失败:", error.message);

      if (error.response?.data?.error) {
        console.error("Claude 错误详情:", error.response.data.error);
      }

      const friendlyError = formatFriendlyError(
        error.response?.data?.error?.message || error.message,
      );
      return {
        success: false,
        error: friendlyError,
      };
    }
  }

  // 文档分析：支持纯文本、Markdown、CSV、JSON，以及可选的 PDF/DOCX（如果安装了对应解析库）
  async analyzeDocument(base64File, fileName) {
    try {
      const activeConfig = store.getActiveConfig();
      if (!activeConfig || !activeConfig.apiKey) {
        return {
          success: false,
          error: "汪汪~ 还没配置 API 呢！\n\n去设置页面添加一个吧~ 🔧",
        };
      }

      const buffer = Buffer.from(base64File, "base64");
      const ext = (path.extname(fileName) || "").toLowerCase().replace(".", "");

      // 文本类直接读取
      const textExts = ["txt", "md", "markdown", "csv", "json", "html", "htm"];
      if (textExts.includes(ext)) {
        const content = buffer.toString("utf8");

        const messages = [
          {
            role: "user",
            content: `请作为文档分析助手，分析以下文件：${fileName}。请给出要点摘要、关键信息、可能的操作项（如有），并用中文回答。\n\n文件内容开始：\n${content}`,
          },
        ];

        const result = await this.sendMessage(messages);
        if (result.success) {
          return {
            success: true,
            content: result.content,
            model: result.model,
          };
        }
        return { success: false, error: result.error || "分析失败" };
      }

      // PDF 尝试使用 pdf-parse（如果可用）
      if (ext === "pdf") {
        try {
          const pdfParse = require("pdf-parse");
          const parsed = await pdfParse(buffer);
          const text = (parsed && parsed.text) || "";

          const messages = [
            {
              role: "user",
              content: `请分析并总结PDF文件：${fileName}，提取要点并列出任何可行动项。用中文回答。\n\n文件文本内容开始：\n${text}`,
            },
          ];

          const result = await this.sendMessage(messages);
          if (result.success)
            return {
              success: true,
              content: result.content,
              model: result.model,
            };
          return { success: false, error: result.error || "分析失败" };
        } catch (err) {
          // 如果没有安装 pdf-parse，回退到保存并提示
          console.warn("pdf-parse not available or failed:", err.message);
        }
      }

      // DOCX 尝试使用 mammoth（如果可用）
      if (ext === "docx" || ext === "doc") {
        try {
          const mammoth = require("mammoth");
          const res = await mammoth.extractRawText({ buffer });
          const text = res.value || "";

          const messages = [
            {
              role: "user",
              content: `请分析并总结文档：${fileName}，提取要点并列出任何可行动项。用中文回答。\n\n文件文本内容开始：\n${text}`,
            },
          ];

          const result = await this.sendMessage(messages);
          if (result.success)
            return {
              success: true,
              content: result.content,
              model: result.model,
            };
          return { success: false, error: result.error || "分析失败" };
        } catch (err) {
          console.warn("mammoth not available or failed:", err.message);
        }
      }

      // 对于其他或无法解析的文件，保存到 uploads 并提示用户
      try {
        const uploadsDir = path.join(process.cwd(), "uploads");
        if (!fs.existsSync(uploadsDir))
          fs.mkdirSync(uploadsDir, { recursive: true });
        const safeName = `${Date.now()}_${fileName.replace(
          /[^a-zA-Z0-9\.\-_]/g,
          "_",
        )}`;
        const savePath = path.join(uploadsDir, safeName);
        fs.writeFileSync(savePath, buffer);

        return {
          success: true,
          content: `文件已保存到：${savePath}。当前未检测到可直接解析的格式或未安装解析库。你可以安装 'pdf-parse' 或 'mammoth' 来启用 PDF/DOCX 解析，或上传文本类文件以获得自动分析。`,
          model: "local",
        };
      } catch (err) {
        console.error("保存上传文件失败:", err);
        return { success: false, error: err.message };
      }
    } catch (error) {
      console.error("analyzeDocument 失败:", error);
      return { success: false, error: error.message };
    }
  }

  // 发送消息（使用当前激活的配置，自动支持MCP工具）
  async sendMessage(messages, onToolCall = null) {
    const activeConfig = store.getActiveConfig();

    if (!activeConfig || !activeConfig.apiKey) {
      return {
        success: false,
        error:
          "汪~ 还没有 API 密钥呢！🔑\n\n去设置页面添加一个吧，我会等你回来的~",
      };
    }

    // 检查是否启用MCP
    const mcpEnabled = store.get("mcpEnabled", false);
    const { provider } = activeConfig;

    // 如果启用了MCP，使用工具调用
    if (mcpEnabled) {
      const mcp = getMcpClient();
      const tools = mcp.getToolsForAI();

      if (tools.length > 0) {
        // 添加系统提示，防止过度调用工具
        const messagesWithHint = this.addToolHint(messages);

        if (provider === "gemini") {
          return await this.callGeminiWithTools(
            messagesWithHint,
            tools,
            activeConfig,
            onToolCall,
          );
        } else if (provider === "claude") {
          // Claude 暂不支持工具调用，使用普通对话
          return await this.callClaude(messages, activeConfig);
        } else {
          // 所有 OpenAI 兼容的供应商都支持工具调用
          return await this.callOpenAIWithTools(
            messagesWithHint,
            tools,
            activeConfig,
            onToolCall,
          );
        }
      }
    }

    // 检查是否有附件（特别是图片）
    const lastMessage = messages[messages.length - 1];
    const hasAttachments =
      lastMessage &&
      lastMessage.attachments &&
      lastMessage.attachments.length > 0;
    const hasImage =
      hasAttachments && lastMessage.attachments.some((a) => a.type === "image");
    const hasDocument =
      hasAttachments &&
      lastMessage.attachments.some((a) => a.type === "document");

    // 如果有图片附件，提取前5张图片（最多5张限制）
    let imageBase64Array = [];
    let messagesForAPI = [...messages];
    const visionSupported = this.checkVisionSupport(activeConfig);

    // 🎯 调试：输出消息结构
    console.log(`\n📋 ===== 消息诊断 =====`);
    console.log(`收到消息数: ${messages.length}`);
    if (lastMessage) {
      console.log(
        `最后一条消息有附件字段: ${lastMessage.attachments ? "是" : "否"}`,
      );
      if (lastMessage.attachments) {
        console.log(`附件数量: ${lastMessage.attachments.length}`);
        if (lastMessage.attachments.length > 0) {
          console.log(
            `附件类型: ${lastMessage.attachments.map((a) => a.type).join(", ")}`,
          );
          lastMessage.attachments.forEach((att, idx) => {
            const base64Len = att.base64 ? att.base64.length : 0;
            console.log(
              `  [${idx}] ${att.type} - ${att.name} (Base64: ${base64Len} 字符)`,
            );
          });
        } else {
          console.log(`⚠️ 附件字段为空数组 []`);
        }
      }
    }

    if (hasAttachments) {
      // 1. 处理图片附件（用于视觉API）
      if (hasImage && visionSupported) {
        const imageAttachments = lastMessage.attachments
          .filter((a) => a.type === "image")
          .slice(0, 5);

        imageBase64Array = imageAttachments
          .map((a) => a.base64 || a.data)
          .filter(Boolean);

        if (imageBase64Array.length > 0) {
          console.log(
            `✅ 检测到 ${imageBase64Array.length} 张图片，当前API支持视觉`,
          );
          imageBase64Array.forEach((img, idx) => {
            const sizeKB = (img.length / 1024).toFixed(2);
            console.log(`   图片 ${idx + 1}: ${sizeKB} KB`);
          });
        }
      } else if (hasImage && !visionSupported) {
        console.log("⚠️ 检测到图片但当前API不支持视觉，已移除图片数据");
      }

      // 2. 处理所有附件（特别是文档）
      // 🎯 关键修复：将文档 Base64 数据包含在消息内容中（OpenAI 会处理）
      messagesForAPI = messages.map((msg, idx) => {
        if (idx === messages.length - 1 && msg.attachments) {
          const { attachments, ...msgWithoutAttachments } = msg;
          let attachmentContent = "";

          // 处理文档附件 - 包含完整的 Base64 数据
          const docAttachments = attachments.filter(
            (a) => a.type === "document",
          );
          if (docAttachments.length > 0) {
            console.log(`📄 发送 ${docAttachments.length} 个文档附件`);
            attachmentContent += `\n\n【文档附件】\n`;
            docAttachments.forEach((doc, idx) => {
              // 🎯 极其关键：确保 doc.base64 是纯字符串，不包含 DOM 元素或对象
              let base64Data = doc.base64;

              // 检查并移除任何非字符串内容
              if (typeof base64Data !== "string") {
                console.warn(
                  `⚠️ 警告：文件 ${idx + 1} 的 base64 不是字符串，类型为 ${typeof base64Data}`,
                );
                base64Data = String(base64Data || "");
              }

              // 如果 base64 包含 [object 这样的字符串，说明序列化出了问题
              if (base64Data.includes("[object ")) {
                console.error(
                  `❌ 错误：文件 ${idx + 1} 包含序列化的对象，已跳过此文件`,
                );
                return; // 跳过这个文件，不添加到消息中
              }

              const sizeKB = (base64Data.length / 1024).toFixed(2);
              // 🎯 关键：在消息内容中直接包含 Base64 数据，让 API 处理
              attachmentContent += `\n【文件 ${idx + 1}: ${String(doc.name || "unknown")} (${sizeKB} KB)】\n`;
              attachmentContent += `data:application/octet-stream;base64,${base64Data}\n`;
              console.log(
                `   ✅ 文件 ${idx + 1}: ${doc.name} (${sizeKB} KB) - Base64 数据完整`,
              );
            });
          }

          // 处理图片附件 - 如果 API 不支持视觉，也在文本中说明
          if (!visionSupported && hasImage) {
            const imageAttachments = attachments.filter(
              (a) => a.type === "image",
            );
            if (imageAttachments.length > 0) {
              attachmentContent += `\n【图片附件】(当前API不支持图片分析，但已包含)\n`;
              imageAttachments.forEach((img, idx) => {
                const sizeKB = (img.base64.length / 1024).toFixed(2);
                attachmentContent += `【图片 ${idx + 1}: ${img.name} (${sizeKB} KB)】\n`;
              });
            }
          }

          // 将附件内容添加到消息
          if (attachmentContent) {
            msgWithoutAttachments.content =
              (msg.content || "") + attachmentContent;
            console.log(
              `📨 最终消息内容长度: ${msgWithoutAttachments.content.length} 字符`,
            );

            // 🎯 最后验证：确保消息不包含 [object 这样的字符串
            if (msgWithoutAttachments.content.includes("[object ")) {
              console.error("❌ 严重错误：消息中仍然包含序列化的对象！");
              console.error(
                "内容摘录:",
                msgWithoutAttachments.content.substring(0, 300),
              );
            }
          }

          return msgWithoutAttachments;
        }
        return msg;
      });
    }

    // 如果有图片且支持视觉，使用相应的视觉API
    const hasValidImages = imageBase64Array.length > 0 && visionSupported;

    if (provider === "gemini") {
      if (hasValidImages) {
        // Gemini 支持多张图片
        return await this.callGeminiWithVision(
          messagesForAPI,
          imageBase64Array,
          activeConfig,
        );
      }
      return await this.callGemini(messagesForAPI, activeConfig);
    } else if (provider === "claude") {
      if (hasValidImages) {
        // Claude 支持多张图片
        return await this.callClaudeWithVision(
          messagesForAPI,
          imageBase64Array,
          activeConfig,
        );
      }
      return await this.callClaude(messagesForAPI, activeConfig);
    } else if (provider === "deepseek") {
      // DeepSeek 专用处理（严格的 token 限制）
      // 📌 注意：DeepSeek 中的 messagesForAPI 已经包含了文档信息
      if (hasValidImages) {
        // 如果有图片，使用视觉处理（但文档仍在消息文本中）
        const result = await this.callDeepSeekWithVision(
          messagesForAPI,
          imageBase64Array[0],
          activeConfig,
        );
        console.log(`📌 DeepSeek 视觉处理完成，消息中包含的文档已发送`);
        return result;
      }
      // 无图片时，普通处理（消息中包含的文档会被发送）
      console.log(`📌 DeepSeek 普通处理（如有文档已包含在消息中）`);
      return await this.callOpenAICompatible(messagesForAPI, activeConfig);
    } else {
      // 其他 OpenAI 兼容的 API（ChatGPT、OpenAI 等）
      if (hasValidImages) {
        return await this.callOpenAICompatibleWithVision(
          messagesForAPI,
          imageBase64Array[0],
          activeConfig,
        );
      }
      return await this.callOpenAICompatible(messagesForAPI, activeConfig);
    }
  }

  // 调用 Claude (Anthropic) API
  async callClaude(messages, apiConfig) {
    const { apiUrl, apiKey, selectedModel, name } = apiConfig;

    try {
      // 转换消息格式：提取 system 消息
      let systemPrompt = "";
      const claudeMessages = [];

      for (const msg of messages) {
        if (msg.role === "system") {
          systemPrompt = msg.content;
        } else {
          claudeMessages.push({
            role: msg.role,
            content: msg.content,
          });
        }
      }

      const requestBody = {
        model: selectedModel,
        max_tokens: 4096,
        messages: claudeMessages,
      };

      // 如果有 system 消息，添加到请求中
      if (systemPrompt) {
        requestBody.system = systemPrompt;
      }

      const response = await axios.post(apiUrl, requestBody, {
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        // timeout: 60000,
      });

      // Claude 响应格式不同
      const content = response.data.content?.[0]?.text || "";

      return {
        success: true,
        content: content,
        model: `${name} (${selectedModel})`,
      };
    } catch (error) {
      console.error("Claude API调用失败:", error);
      const friendlyError = formatFriendlyError(
        error.response?.data?.error?.message || error.message,
      );
      return {
        success: false,
        error: friendlyError,
      };
    }
  }

  // 添加工具使用提示
  addToolHint(messages) {
    const systemHint = {
      role: "system",
      content: `你是一个智能助手，可以使用工具来帮助用户。用中文回复。

【重要】工具使用规则（必须严格遵守）：
1. 每轮对话最多调用 1-2 个工具，然后必须给出回复
2. 工具调用失败或返回空结果时，直接告诉用户结果，绝不重试
3. 不要重复调用相同的工具和参数
4. 获取到信息后立即回复，不要继续查询

【新闻搜索工具注意事项】：
- 如果 search_news 返回 0 条结果，直接告诉用户"未找到相关新闻"
- 可以先用 list_news_sources 查看可用的新闻源
- 不要反复搜索同一个关键词

【浏览器工具注意事项】：
- puppeteer_evaluate 不支持 return 语句
- 元素找不到时不要重试，直接告诉用户`,
    };

    // 检查是否已有系统消息
    if (messages.length > 0 && messages[0].role === "system") {
      messages[0].content = systemHint.content + "\n\n" + messages[0].content;
      return messages;
    }

    return [systemHint, ...messages];
  }

  // ========== MCP 工具调用支持 ==========

  /**
   * 发送消息（支持MCP工具调用）
   * @param {Array} messages - 消息历史
   * @param {Function} onToolCall - 工具调用回调（用于UI显示）
   * @returns {Promise<Object>} - 响应结果
   */
  async sendMessageWithTools(messages, onToolCall = null) {
    const activeConfig = store.getActiveConfig();

    if (!activeConfig || !activeConfig.apiKey) {
      return {
        success: false,
        error:
          "汪~ 还没有 API 密钥呢！🔑\n\n去设置页面添加一个吧，我会等你回来的~",
      };
    }

    // 检查是否启用MCP
    const mcpEnabled = store.get("mcpEnabled", false);
    if (!mcpEnabled) {
      // 没有启用MCP，使用普通对话
      return await this.sendMessage(messages);
    }

    const mcp = getMcpClient();
    const tools = mcp.getToolsForAI();

    // 如果没有可用工具，使用普通对话
    if (tools.length === 0) {
      return await this.sendMessage(messages);
    }

    const { provider } = activeConfig;

    // 添加工具使用提示
    const messagesWithHint = this.addToolHint(messages);

    // 根据提供商选择不同的工具调用方式
    if (provider === "gemini") {
      return await this.callGeminiWithTools(
        messagesWithHint,
        tools,
        activeConfig,
        onToolCall,
      );
    } else if (provider === "claude") {
      // Claude 暂不支持工具调用，使用普通对话
      return await this.callClaude(messages, activeConfig);
    } else {
      // 所有 OpenAI 兼容的供应商（deepseek, openai, zhipu, moonshot, yi, siliconflow, groq, custom）
      return await this.callOpenAIWithTools(
        messagesWithHint,
        tools,
        activeConfig,
        onToolCall,
      );
    }
  }

  /**
   * 清理参数 schema，移除 Gemini 不支持的字段
   */
  cleanParametersForGemini(params) {
    if (!params || typeof params !== "object") {
      return params;
    }

    // 创建副本，避免修改原对象
    const cleaned = { ...params };

    // Gemini 不支持的字段
    const unsupportedFields = [
      "$schema",
      "additionalProperties",
      "exclusiveMinimum",
      "exclusiveMaximum",
      "$id",
      "$ref",
      "definitions",
      "examples",
    ];

    // 删除不支持的字段
    for (const field of unsupportedFields) {
      delete cleaned[field];
    }

    // 递归清理 properties
    if (cleaned.properties && typeof cleaned.properties === "object") {
      const cleanedProps = {};
      for (const [key, value] of Object.entries(cleaned.properties)) {
        cleanedProps[key] = this.cleanParametersForGemini(value);
      }
      cleaned.properties = cleanedProps;
    }

    // 递归清理 items (数组类型)
    if (cleaned.items) {
      cleaned.items = this.cleanParametersForGemini(cleaned.items);
    }

    return cleaned;
  }

  /**
   * 调用 Gemini API（带工具调用）
   * Gemini 的 Function Calling 格式与 OpenAI 不同
   */
  async callGeminiWithTools(
    messages,
    tools,
    apiConfig,
    onToolCall = null,
    maxIterations = 3,
  ) {
    const { apiUrl, apiKey, selectedModel, name } = apiConfig;

    // 转换 OpenAI 格式的 tools 到 Gemini 格式，并清理不支持的字段
    const geminiTools = [
      {
        function_declarations: tools.map((tool) => ({
          name: tool.function.name,
          description:
            tool.function.description || `Tool: ${tool.function.name}`,
          parameters: this.cleanParametersForGemini(
            tool.function.parameters,
          ) || { type: "object", properties: {} },
        })),
      },
    ];

    // 转换消息格式
    let contents = messages
      .filter((msg) => msg.role !== "system") // Gemini 不支持 system role，需要特殊处理
      .map((msg) => ({
        role: msg.role === "assistant" ? "model" : "user",
        parts: [{ text: msg.content }],
      }));

    // 如果有 system 消息，添加到第一条用户消息前
    const systemMsg = messages.find((msg) => msg.role === "system");
    if (systemMsg && contents.length > 0 && contents[0].role === "user") {
      contents[0].parts[0].text = `[系统指令]\n${systemMsg.content}\n\n[用户消息]\n${contents[0].parts[0].text}`;
    }

    let iteration = 0;
    let toolCallResults = [];

    while (iteration < maxIterations) {
      iteration++;

      try {
        const url = `${apiUrl}/${selectedModel}:generateContent?key=${apiKey}`;

        const requestBody = {
          contents,
          tools: geminiTools,
          tool_config: {
            function_calling_config: {
              mode: "AUTO",
            },
          },
        };

        const response = await axios.post(url, requestBody, {
          headers: { "Content-Type": "application/json" },
          // timeout: 60000,
        });

        const candidate = response.data.candidates?.[0];
        if (!candidate) {
          return {
            success: false,
            error: "Gemini 返回了空响应",
            toolCalls: toolCallResults,
          };
        }

        const parts = candidate.content?.parts || [];

        // 检查是否有函数调用
        const functionCalls = parts.filter((part) => part.functionCall);

        if (functionCalls.length > 0) {
          // 添加模型响应到对话历史
          contents.push({
            role: "model",
            parts: parts,
          });

          // 执行每个函数调用
          const functionResponses = [];

          for (const part of functionCalls) {
            const { name: toolName, args } = part.functionCall;

            // 回调通知UI
            if (onToolCall) {
              onToolCall({
                type: "calling",
                toolName,
                args,
              });
            }

            // 执行工具
            const mcp = getMcpClient();
            const result = await mcp.callTool(toolName, args);

            // 记录工具调用结果
            toolCallResults.push({
              toolName,
              args,
              result: result.result || result.error,
              success: result.success,
            });

            // 回调通知UI
            if (onToolCall) {
              onToolCall({
                type: "result",
                toolName,
                result: result.result || result.error,
                success: result.success,
              });
            }

            // 添加函数响应
            functionResponses.push({
              functionResponse: {
                name: toolName,
                response: {
                  result: result.success
                    ? result.result
                    : `Error: ${result.error}`,
                },
              },
            });
          }

          // 添加函数响应到对话历史
          contents.push({
            role: "user",
            parts: functionResponses,
          });

          // 继续循环，让AI处理工具结果
          continue;
        }

        // 没有函数调用，提取文本响应
        const textParts = parts.filter((part) => part.text);
        const responseText = textParts.map((part) => part.text).join("");

        return {
          success: true,
          content: responseText,
          model: `${name} (${selectedModel})`,
          toolCalls: toolCallResults.length > 0 ? toolCallResults : undefined,
        };
      } catch (error) {
        console.error("Gemini 带工具调用的API请求失败:", error);
        const friendlyError = formatFriendlyError(
          error.response?.data?.error?.message || error.message,
        );
        return {
          success: false,
          error: friendlyError,
          toolCalls: toolCallResults.length > 0 ? toolCallResults : undefined,
        };
      }
    }

    // 达到最大迭代次数，让 AI 根据已有结果回答
    try {
      contents.push({
        role: "user",
        parts: [{ text: "请根据以上工具返回的信息，给我一个总结性的回答。" }],
      });

      const url = `${apiUrl}/${selectedModel}:generateContent?key=${apiKey}`;

      const response = await axios.post(
        url,
        { contents },
        {
          headers: { "Content-Type": "application/json" },
          // timeout: 80000,
        },
      );

      const responseText =
        response.data.candidates?.[0]?.content?.parts?.[0]?.text || "";

      return {
        success: true,
        content: responseText,
        model: `${name} (${selectedModel})`,
        toolCalls: toolCallResults,
      };
    } catch (error) {
      return {
        success: false,
        error: "🔄 工具调用遇到了问题~\n\n试试其他问题吧~",
        toolCalls: toolCallResults,
      };
    }
  }

  /**
   * 调用OpenAI兼容API（带工具调用）
   * maxIterations 限制为3次，防止无限循环
   */
  async callOpenAIWithTools(
    messages,
    tools,
    apiConfig,
    onToolCall = null,
    maxIterations = 3,
  ) {
    const { apiUrl, apiKey, selectedModel, name } = apiConfig;

    let currentMessages = [...messages];
    let iteration = 0;
    let toolCallResults = [];

    while (iteration < maxIterations) {
      iteration++;

      try {
        const response = await axios.post(
          apiUrl,
          {
            model: selectedModel,
            messages: currentMessages,
            tools: tools.length > 0 ? tools : undefined,
            tool_choice: tools.length > 0 ? "auto" : undefined,
            // temperature may be disallowed for some models (e.g. GPT-5 family)
            ...(this.supportsCustomTemperature(apiConfig)
              ? { temperature: 0.7 }
              : {}),
            max_tokens: 4000,
          },
          {
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${apiKey}`,
            },
            // timeout: 6000000, // 增加超时时间
          },
        );

        const choice = response.data.choices[0];
        const message = choice.message;

        // 检查是否有工具调用
        if (message.tool_calls && message.tool_calls.length > 0) {
          // 添加AI的工具调用请求到消息历史
          currentMessages.push({
            role: "assistant",
            content: message.content || null,
            tool_calls: message.tool_calls,
          });

          // 执行每个工具调用
          for (const toolCall of message.tool_calls) {
            const toolName = toolCall.function.name;
            let args = {};

            try {
              args = JSON.parse(toolCall.function.arguments || "{}");
            } catch (e) {
              args = {};
            }

            // 回调通知UI
            if (onToolCall) {
              onToolCall({
                type: "calling",
                toolName,
                args,
              });
            }

            // 执行工具
            const mcp = getMcpClient();
            const result = await mcp.callTool(toolName, args);

            // 记录工具调用结果
            toolCallResults.push({
              toolName,
              args,
              result: result.result || result.error,
              success: result.success,
            });

            // 回调通知UI
            if (onToolCall) {
              onToolCall({
                type: "result",
                toolName,
                result: result.result || result.error,
                success: result.success,
              });
            }

            // 添加工具调用结果到消息历史
            currentMessages.push({
              role: "tool",
              tool_call_id: toolCall.id,
              content: result.success
                ? result.result
                : `Error: ${result.error}`,
            });
          }

          // 继续循环，让AI处理工具结果
          continue;
        }

        // 没有工具调用，返回最终结果
        return {
          success: true,
          content: message.content,
          model: `${name} (${selectedModel})`,
          toolCalls: toolCallResults.length > 0 ? toolCallResults : undefined,
        };
      } catch (error) {
        console.error("带工具调用的API请求失败:", error);
        const friendlyError = formatFriendlyError(
          error.response?.data?.error?.message || error.message,
        );
        return {
          success: false,
          error: friendlyError,
          toolCalls: toolCallResults.length > 0 ? toolCallResults : undefined,
        };
      }
    }

    // 达到最大迭代次数 - 直接让 AI 根据已有结果回答
    // 而不是返回错误
    try {
      // 添加一条系统消息，让 AI 根据已获取的信息直接回答
      currentMessages.push({
        role: "system",
        content:
          '工具调用已达到上限。请根据目前已获取的信息，直接给用户一个总结性的回答。如果没有获取到有用信息，请告诉用户"抱歉，没有找到相关信息"。',
      });

      const response = await axios.post(
        apiUrl,
        {
          model: selectedModel,
          messages: currentMessages,
          max_tokens: 2000,
        },
        {
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          timeout: 3000000,
        },
      );

      return {
        success: true,
        content: response.data.choices[0].message.content,
        model: `${name} (${selectedModel})`,
        toolCalls: toolCallResults,
      };
    } catch (error) {
      // 如果最终请求也失败了，返回错误
      return {
        success: false,
        error:
          "🔄 工具调用遇到了问题~\n\n可能是新闻源暂时不可用，试试其他问题吧~",
        toolCalls: toolCallResults,
      };
    }
  }
}

module.exports = new APIService();
