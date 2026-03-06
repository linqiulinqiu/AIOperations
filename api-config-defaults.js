// config-defaults.js
function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2);
}
module.exports = {
  defaultApiConfigs: [
    // {
    //   name: "deepseek-Test",
    //   provider: "deepseek",
    //   apiUrl: "https://chat.deepseek.com/api/v0/chat/completion",
    //   apiKey: "sk-1140a4efb4d74f569ad279ca983430bd",
    //   selectedModel: "deepseek-reasoner",
    // },
    {
      name: "wgg",
      provider: "deepseek",
      apiUrl: "https://api.deepseek.com/v1/chat/completions",
      apiKey: "sk-1140a4efb4d74f569ad279ca983430bd",
      selectedModel: "deepseek-reasoner",
    },
    {
      name: "gemini-3-pro-image",
      provider: "openai",
      apiUrl:
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro-image-preview:generateContent",
      apiKey: "sk-FL0916a1e415b247a0d12e0687a410c4e512f3ee946JahVl",
      selectedModel: "gemini-3-pro-image-preview",
    },
    {
      name: "ChatGPT",
      provider: "openai",
      apiUrl: "https://api.gptsapi.net/v1/chat/completions",
      apiKey: "sk-FL0916a1e415b247a0d12e0687a410c4e512f3ee946JahVl",
      // sk-FL0916a1e415b247a0d12e0687a410c4e512f3ee946JahVl
      selectedModel: "gpt-5.2",
    },
    {
      name: "GPT-Image-1.5",
      provider: "openai",
      apiUrl: "https://api.gptsapi.net/v1/images/generations",
      apiKey: "sk-FL0916a1e415b247a0d12e0687a410c4e512f3ee946JahVl",
      // sk-FL0916a1e415b247a0d12e0687a410c4e512f3ee946JahVl
      selectedModel: "gpt-image-1.5",
    },

    // curl -i -X POST "https://api.gptsapi.net/v1/images/generations" \
    //   -H "Authorization: Bearer sk-FL0916a1e415b247a0d12e0687a410c4e512f3ee946JahVl" \
    //   -H "Content-Type: application/json" \
    //   -d '{"model":"gpt-image-1.5","prompt":"a cute puppy","n":1,"size":"1024x1024"}'
  ],
};
