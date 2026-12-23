/* global window, document, localStorage, require, Buffer, FileReader, Image */
(function () {
  "use strict";

  const fs = require("fs");
  const path = require("path");
  const os = require("os");
  const https = require("https");
  const http = require("http");
  const crypto = require("crypto");
  const urlMod = require("url");
  const childProcess = require("child_process");

  const APP_VERSION = "2.1.1";
  const UPDATE_REPO = "tmmrpile/huajie-chonggou-ps";
  const UPDATE_BRANCHES = ["main", "master"];
  const FALLBACK_CHANGELOG = {
    version: APP_VERSION,
    title: `画界重构 AI v${APP_VERSION} 更新公告`,
    notes: "新增版本更新公告弹窗，以后每次升级完自动告诉你更新了啥！",
    changelog: [
      "📣 新增「更新公告弹窗」：每次在线升级完成、或重启 PS 首次打开新版时，自动弹出本次更新亮点。",
      "📌 点击右上角版本号（v2.1.1）可随时重温当前版本的更新说明。",
      "🚀 搭配云端一键升级 + 顶部智能排错引导条，彻底告别反复解压安装包！"
    ]
  };

  const APIYI_BASE = "https://api.apiyi.com/v1";
  const REGISTER_URL = "https://api.apiyi.com/register/?aff_code=Uuipn8V9oVvt";
  const REQUEST_TIMEOUT_MS = 180000;
  const REF_MAX_EDGE = 1024;

  const STORAGE_KEYS = {
    apiyiKey: "apiyi_ps_inpaint_api_key",
    apiyiModel: "apiyi_ps_inpaint_model",
    padding: "apiyi_ps_inpaint_padding",
    feather: "apiyi_ps_inpaint_feather",
    fullContext: "apiyi_ps_inpaint_full_context",
    refMode: "apiyi_ps_inpaint_ref_mode",
    guideDismissed: "apiyi_ps_inpaint_guide_dismissed",
    lastSeenVersion: "apiyi_ps_inpaint_last_seen_version"
  };

  // 参考图槽位状态（最多 2 张）
  const refImages = [null, null];
  let activeFileSlotIndex = 0;
  let currentGuideAction = null;
  let pendingRemoteUpdate = null;

  // DOM 元素
  const btnCheckUpdate = document.getElementById("btnCheckUpdate");
  const btnToggleGuide = document.getElementById("btnToggleGuide");
  const versionBadge = document.getElementById("versionBadge");
  const changelogModal = document.getElementById("changelogModal");
  const changelogTitle = document.getElementById("changelogTitle");
  const changelogSummary = document.getElementById("changelogSummary");
  const changelogList = document.getElementById("changelogList");
  const changelogNotice = document.getElementById("changelogNotice");
  const changelogCloseBtn = document.getElementById("changelogCloseBtn");
  const changelogOkBtn = document.getElementById("changelogOkBtn");
  const guideBar = document.getElementById("guideBar");
  const guideTitle = document.getElementById("guideTitle");
  const guideDesc = document.getElementById("guideDesc");
  const guideActionBtn = document.getElementById("guideActionBtn");
  const guideCloseBtn = document.getElementById("guideCloseBtn");

  const apiKeyInput = document.getElementById("apiKey");
  const btnGetKey = document.getElementById("btnGetKey");
  const toggleKeyBtn = document.getElementById("toggleKeyBtn");
  const balanceText = document.getElementById("balanceText");
  const btnRefreshBalance = document.getElementById("btnRefreshBalance");
  const modelSelect = document.getElementById("modelSelect");

  const btnSelectSubject = document.getElementById("btnSelectSubject");
  const btnSelectBg = document.getElementById("btnSelectBg");
  const btnAnalyzeStyle = document.getElementById("btnAnalyzeStyle");
  const semanticTargetInput = document.getElementById("semanticTargetInput");
  const btnSemanticSelect = document.getElementById("btnSemanticSelect");
  const btnGrabRef = document.getElementById("btnGrabRef");

  const refSlots = [
    document.getElementById("refSlot0"),
    document.getElementById("refSlot1")
  ];
  const refImgs = [
    document.getElementById("refImg0"),
    document.getElementById("refImg1")
  ];
  const refClears = [
    document.getElementById("refClear0"),
    document.getElementById("refClear1")
  ];
  const refFileInput = document.getElementById("refFileInput");
  const refModeField = document.getElementById("refModeField");
  const refModeSelect = document.getElementById("refModeSelect");

  const promptInput = document.getElementById("promptInput");
  const btnNativePrompt = document.getElementById("btnNativePrompt");
  const paddingInput = document.getElementById("paddingInput");
  const featherInput = document.getElementById("featherInput");
  const fullContextCheck = document.getElementById("fullContextCheck");
  const runBtn = document.getElementById("runBtn");
  const logBox = document.getElementById("logBox");
  const clearLogBtn = document.getElementById("clearLogBtn");

  // ---------- 日志与 UI 状态 ----------
  function formatTime() {
    const now = new Date();
    const pad2 = (n) => String(n).padStart(2, "0");
    return `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
  }

  function appendLog(message, level = "info") {
    const entry = document.createElement("div");
    entry.className = "log-entry";

    const timeSpan = document.createElement("span");
    timeSpan.className = "log-time";
    timeSpan.textContent = `[${formatTime()}]`;

    const msgSpan = document.createElement("span");
    msgSpan.className = `log-${level}`;
    msgSpan.textContent = message;

    entry.appendChild(timeSpan);
    entry.appendChild(msgSpan);
    logBox.appendChild(entry);
    logBox.scrollTop = logBox.scrollHeight;
  }

  // ---------- 动态智能引导条与报错诊断 ----------
  function isGuideDismissed() {
    return localStorage.getItem(STORAGE_KEYS.guideDismissed) === "1";
  }

  function setGuide(level, title, desc, action, forceShow) {
    if (!guideBar) return;
    guideBar.className = `guide-bar guide-${level || "info"}`;
    guideTitle.textContent = title || "";
    guideDesc.textContent = desc || "";

    if (action && action.label && typeof action.onClick === "function") {
      currentGuideAction = action.onClick;
      guideActionBtn.textContent = action.label;
      guideActionBtn.style.display = "inline-block";
    } else {
      currentGuideAction = null;
      guideActionBtn.style.display = "none";
    }

    if (forceShow) {
      guideBar.classList.remove("hidden");
    } else if (isGuideDismissed()) {
      guideBar.classList.add("hidden");
    } else {
      guideBar.classList.remove("hidden");
    }
  }

  function switchToOtherModel() {
    const nextModel =
      modelSelect.value === "gemini-3.1-flash-image-preview"
        ? "gpt-image-2.6-all"
        : "gemini-3.1-flash-image-preview";
    modelSelect.value = nextModel;
    localStorage.setItem(STORAGE_KEYS.apiyiModel, nextModel);
    appendLog(`已自动切换模型为：${nextModel}`, "info");
    setGuide(
      "info",
      `🔄 已切换为 ${nextModel}`,
      "现在可以再次点击【生成并贴回选区】试试效果。",
      null,
      true
    );
  }

  function updateIdleGuide(forceShow) {
    const key = apiKeyInput.value.trim();
    if (!key) {
      setGuide(
        "warn",
        "👉 第 1 步：填入 APIYI Key",
        "点右侧【去获取 Key】注册并复制 sk- 密钥粘到下方。若公司网注册报 Network Error，请改用手机流量注册。",
        {
          label: "去获取 Key",
          onClick: () => {
            openExternalUrl(REGISTER_URL);
            appendLog("已在浏览器中打开 APIYI 注册页面。", "info");
          }
        },
        true
      );
      return;
    }

    const promptVal = promptInput.value.trim();
    if (!promptVal) {
      setGuide(
        "info",
        "✨ 准备就绪：3 步完成局部改图",
        "① 在画布圈选区域（或用下方 AI 选区）→ ② 输入修改指令 → ③ 点生成。PS 2018 打不出中文请点【弹窗输中文】。",
        {
          label: "弹窗输中文",
          onClick: () => btnNativePrompt.click()
        },
        !!forceShow
      );
      return;
    }

    setGuide(
      "info",
      "🚀 指令已填好，可直接点击【生成并贴回选区】",
      "小技巧：选区后按 Ctrl+V 可直接粘贴参考图；生成结果会自动新建图层并带羽化蒙版，完全不破坏原图。",
      null,
      !!forceShow
    );
  }

  function diagnoseErrorToGuide(errOrMsg) {
    const msg = String((errOrMsg && errOrMsg.message) || errOrMsg || "").trim();

    if (/没有打开|打开.*文档|activeDocument/i.test(msg)) {
      setGuide(
        "error",
        "⚠️ 还没打开图片文档",
        "请先在 Photoshop 中打开一张要修改的图片，然后再使用插件。",
        null,
        true
      );
      return;
    }

    if (/选区|selection|请先.*框选|圈选/i.test(msg) && !/语义选区/i.test(msg)) {
      setGuide(
        "warn",
        "⚠️ 还没圈出要修改的区域",
        "请先用 PS 左侧的【套索 / 选框工具】圈一块区域，或者点右侧按钮直接输入物体名称让 AI 帮你框选。",
        {
          label: "用 AI 选区",
          onClick: () => {
            semanticTargetInput.focus();
            semanticTargetInput.select();
          }
        },
        true
      );
      return;
    }

    if (/401|invalid_api_key|incorrect api key|unauthorized|无效.*key|APIYI Key/i.test(msg)) {
      setGuide(
        "error",
        "⚠️ Key 无效或未填完整",
        "请检查 APIYI Key 是否以 sk- 开头、首尾没有多余空格；或者点右侧重新打开官网核对密钥。",
        {
          label: "核对/获取 Key",
          onClick: () => openExternalUrl(REGISTER_URL)
        },
        true
      );
      return;
    }

    if (/402|insufficient|quota|余额不足|额度|credit/i.test(msg)) {
      setGuide(
        "error",
        "⚠️ 账号余额不足或额度已用完",
        "当前 Key 剩余额度不够本次请求，请点右侧【刷新余额】确认，或前往 APIYI 充值后再试。",
        {
          label: "刷新余额",
          onClick: () => refreshBalance(false)
        },
        true
      );
      return;
    }

    if (/429|rate limit|too many requests|繁忙|overload/i.test(msg)) {
      setGuide(
        "warn",
        "⚠️ 接口繁忙或请求过快",
        "当前排队人数较多，稍等 5~10 秒再点一次，或点右侧直接切换另一个模型试试。",
        {
          label: "切换模型",
          onClick: switchToOtherModel
        },
        true
      );
      return;
    }

    if (/超时|ETIMEDOUT|ECONNRESET|ENOTFOUND|ECONNREFUSED|网络请求异常|socket hang up/i.test(msg)) {
      setGuide(
        "error",
        "⚠️ 网络连接超时或临时波动",
        "可能是选区太大导致上传/生图较慢，或网络临时抖动。建议适当缩小选区范围，稍等几秒再点一次。",
        null,
        true
      );
      return;
    }

    if (/未找到图片|未返回|没有返回|safety|policy|审核|拒绝|blocked/i.test(msg)) {
      setGuide(
        "warn",
        "⚠️ 模型本次没有返回图片",
        "可能是修改指令太抽象或触发了安全拦截。建议换个更具体的描述词，或点右侧切换另一个模型重试。",
        {
          label: "切换模型",
          onClick: switchToOtherModel
        },
        true
      );
      return;
    }

    if (/autoCutout|不支持.*选主体|主体识别/i.test(msg)) {
      setGuide(
        "warn",
        "⚠️ 当前 PS 版本不支持原生“选主体”",
        "旧版 PS（如 2018）没有内置选主体命令，点右侧直接用【AI 语义选区】，输入目标名字照样一键框选！",
        {
          label: "用 AI 选区",
          onClick: () => {
            semanticTargetInput.focus();
            semanticTargetInput.select();
          }
        },
        true
      );
      return;
    }

    const shortMsg = msg.length > 72 ? msg.slice(0, 72) + "..." : msg || "未知异常";
    setGuide(
      "error",
      "⚠️ 操作未能完成",
      `原因：${shortMsg}。可重试一次、点右侧切换模型，或截图下方日志排查。`,
      {
        label: "切换模型",
        onClick: switchToOtherModel
      },
      true
    );
  }

  function setBusy(busy, runLabel) {
    runBtn.disabled = busy;
    btnSelectSubject.disabled = busy;
    btnSelectBg.disabled = busy;
    btnAnalyzeStyle.disabled = busy;
    btnSemanticSelect.disabled = busy;
    btnGrabRef.disabled = busy;
    if (runLabel) {
      runBtn.textContent = runLabel;
    } else {
      runBtn.textContent = busy ? "处理中，请稍候..." : "生成并贴回选区";
    }
  }

  function openExternalUrl(url) {
    if (
      window.__adobe_cep__ &&
      typeof window.__adobe_cep__.openURLInDefaultBrowser === "function"
    ) {
      window.__adobe_cep__.openURLInDefaultBrowser(url);
    } else if (window.cep && window.cep.util && window.cep.util.openURLInDefaultBrowser) {
      window.cep.util.openURLInDefaultBrowser(url);
    } else {
      window.open(url, "_blank");
    }
  }

  // 仅向 Photoshop 注册常用编辑快捷键（不拦截普通字母与 IME 键，避免干扰 PS 2018 CEP 8）
  function registerCepKeyboardInterest() {
    try {
      if (
        !window.__adobe_cep__ ||
        typeof window.__adobe_cep__.registerKeyEventsInterest !== "function"
      ) {
        return;
      }
      const keyEvents = [];
      for (const c of [65, 67, 86, 88, 90]) {
        keyEvents.push({
          keyCode: c,
          ctrlKey: true,
          shiftKey: false,
          altKey: false,
          metaKey: false
        });
      }
      window.__adobe_cep__.registerKeyEventsInterest(JSON.stringify(keyEvents));
    } catch (_) {}
  }

  function renderRefSlots() {
    let count = 0;
    for (let i = 0; i < 2; i++) {
      const item = refImages[i];
      if (item) {
        count++;
        refImgs[i].src = item.dataUrl;
        refSlots[i].classList.add("has-img");
      } else {
        refImgs[i].src = "";
        refSlots[i].classList.remove("has-img");
      }
    }
    refModeField.style.display = count > 0 ? "flex" : "none";
  }

  function getFirstEmptyRefSlot() {
    if (!refImages[0]) return 0;
    if (!refImages[1]) return 1;
    return -1;
  }

  function compressImageDataUrl(dataUrl, maxEdge) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          const longest = Math.max(w, h);
          if (longest > maxEdge) {
            const scale = maxEdge / longest;
            w = Math.max(1, Math.round(w * scale));
            h = Math.max(1, Math.round(h * scale));
          }
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const outUrl = canvas.toDataURL("image/jpeg", 0.86);
          const base64 = outUrl.replace(/^data:image\/jpeg;base64,/, "");
          resolve({
            mimeType: "image/jpeg",
            base64: base64,
            buffer: Buffer.from(base64, "base64"),
            dataUrl: outUrl
          });
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error("图片解码失败，请确认文件格式有效"));
      img.src = dataUrl;
    });
  }

  async function setRefFromBlob(blob, slotIndex, sourceLabel) {
    const targetIdx = slotIndex >= 0 ? slotIndex : getFirstEmptyRefSlot();
    if (targetIdx < 0) {
      appendLog("参考图已满 2 张，请先点击右上角 × 移除一张后再添加。", "warn");
      return;
    }

    const rawDataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("读取图片文件失败"));
      reader.readAsDataURL(blob);
    });

    const compressed = await compressImageDataUrl(rawDataUrl, REF_MAX_EDGE);
    refImages[targetIdx] = compressed;
    renderRefSlots();
    appendLog(
      `已加载参考图 ${targetIdx + 1}（${sourceLabel}，${Math.round(
        compressed.buffer.length / 1024
      )} KB）。`,
      "success"
    );
  }

  // ---------- CEP ExtendScript 调用封装 ----------
  function evalScript(script) {
    return new Promise((resolve, reject) => {
      if (!window.__adobe_cep__ || typeof window.__adobe_cep__.evalScript !== "function") {
        reject(new Error("未检测到 Adobe CEP 运行环境，请在 Photoshop 扩展面板中运行。"));
        return;
      }
      window.__adobe_cep__.evalScript(script, (result) => {
        if (result === "EvalScript error.") {
          reject(new Error("Photoshop 脚本执行失败 (EvalScript error)"));
          return;
        }
        resolve(result);
      });
    });
  }

  function escapeJsxString(str) {
    return String(str)
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/\r/g, "\\r")
      .replace(/\n/g, "\\n");
  }

  // ---------- HTTP / HTTPS 请求工具（兼容 Node 7.7+ 与旧版 PS 过期根证书自动兼容） ----------
  function isCertError(err) {
    if (!err) return false;
    const msg = String(err.message || "") + " " + String(err.code || "");
    return /unable to get local issuer certificate|certificate has expired|unable to verify the first certificate|self signed certificate|CERT_HAS_EXPIRED|UNABLE_TO_GET_ISSUER_CERT|UNABLE_TO_VERIFY_LEAF_SIGNATURE|DEPTH_ZERO_SELF_SIGNED_CERT/i.test(
      msg
    );
  }

  function sendRequestOnce(urlStr, options, allowLegacyTls) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn, val) => {
        if (settled) return;
        settled = true;
        fn(val);
      };

      const parsed = urlMod.parse(urlStr);
      const isHttps = parsed.protocol !== "http:";
      const transport = isHttps ? https : http;

      const reqOptions = {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: parsed.path || "/",
        method: options.method || "GET",
        headers: options.headers || {}
      };

      if (isHttps && allowLegacyTls) {
        reqOptions.rejectUnauthorized = false;
      }

      const timeoutMs = options.timeout || REQUEST_TIMEOUT_MS;

      const req = transport.request(reqOptions, (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          done(resolve, {
            statusCode: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks)
          });
        });
      });

      req.setTimeout(timeoutMs, () => {
        req.abort();
        done(reject, new Error(`网络请求超时（超过 ${Math.round(timeoutMs / 1000)} 秒）`));
      });

      req.on("error", (err) => {
        done(reject, err);
      });

      if (options.body) {
        req.write(options.body);
      }
      req.end();
    });
  }

  let legacyTlsMode = false;

  async function sendRequest(urlStr, options) {
    try {
      return await sendRequestOnce(urlStr, options, legacyTlsMode);
    } catch (err) {
      if (!legacyTlsMode && isCertError(err)) {
        legacyTlsMode = true;
        appendLog("检测到旧版 PS 根证书库过期，已自动启用兼容 TLS 模式重试...", "warn");
        try {
          return await sendRequestOnce(urlStr, options, true);
        } catch (retryErr) {
          throw new Error(`网络请求异常: ${retryErr.message}`);
        }
      }
      throw new Error(
        err && err.message && err.message.startsWith("网络请求超时")
          ? err.message
          : `网络请求异常: ${err.message || String(err)}`
      );
    }
  }

  async function downloadImageToFile(imageUrl, destPath, redirectCount = 0) {
    if (redirectCount > 5) {
      throw new Error("图片下载重定向次数过多");
    }

    const res = await sendRequest(imageUrl, {
      method: "GET",
      headers: { "User-Agent": "APIYI-PS-Inpaint/2.0" },
      timeout: REQUEST_TIMEOUT_MS
    });

    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      const nextUrl = urlMod.resolve(imageUrl, res.headers.location);
      return downloadImageToFile(nextUrl, destPath, redirectCount + 1);
    }

    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw new Error(`下载生成图片失败，HTTP ${res.statusCode}`);
    }

    if (!res.body || res.body.length === 0) {
      throw new Error("下载的图片内容为空");
    }

    fs.writeFileSync(destPath, res.body);
    return destPath;
  }

  // ---------- 响应解析 ----------
  function parseImageString(text) {
    if (typeof text !== "string" || !text.trim()) {
      return null;
    }

    const dataUriMatch = text.match(/data:image\/[a-zA-Z0-9.+-]+;base64,([A-Za-z0-9+/=\r\n]+)/);
    if (dataUriMatch && dataUriMatch[1]) {
      return { type: "base64", data: dataUriMatch[1].replace(/\s+/g, "") };
    }

    const mdImgMatch = text.match(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/i);
    if (mdImgMatch && mdImgMatch[1]) {
      return { type: "url", url: mdImgMatch[1] };
    }

    const urlMatch = text.match(/https?:\/\/[^\s"'<>()]+/i);
    if (urlMatch && urlMatch[0]) {
      return { type: "url", url: urlMatch[0].replace(/[.,;]+$/, "") };
    }

    return null;
  }

  function extractImageFromJson(json) {
    if (!json || typeof json !== "object") return null;

    if (Array.isArray(json.data) && json.data.length > 0) {
      for (const item of json.data) {
        if (!item) continue;
        if (typeof item.b64_json === "string" && item.b64_json.length > 100) {
          return { type: "base64", data: item.b64_json.replace(/\s+/g, "") };
        }
        if (typeof item.url === "string" && item.url.startsWith("http")) {
          return { type: "url", url: item.url };
        }
        if (typeof item.url === "string" && item.url.startsWith("data:image/")) {
          const parsed = parseImageString(item.url);
          if (parsed) return parsed;
        }
      }
    }

    if (Array.isArray(json.choices) && json.choices.length > 0) {
      for (const choice of json.choices) {
        const msg = choice && choice.message;
        if (!msg) continue;

        if (Array.isArray(msg.images)) {
          for (const img of msg.images) {
            if (typeof img === "string") {
              const parsed = parseImageString(img);
              if (parsed) return parsed;
            } else if (img && typeof img === "object") {
              if (img.b64_json) {
                return { type: "base64", data: img.b64_json.replace(/\s+/g, "") };
              }
              const u = (img.image_url && img.image_url.url) || img.url;
              if (u) {
                const parsed = parseImageString(u);
                if (parsed) return parsed;
              }
            }
          }
        }

        if (Array.isArray(msg.content)) {
          for (const part of msg.content) {
            if (!part) continue;
            if (part.b64_json) {
              return { type: "base64", data: part.b64_json.replace(/\s+/g, "") };
            }
            if (part.inline_data && part.inline_data.data) {
              return { type: "base64", data: part.inline_data.data.replace(/\s+/g, "") };
            }
            if (part.inlineData && part.inlineData.data) {
              return { type: "base64", data: part.inlineData.data.replace(/\s+/g, "") };
            }
            if (part.image_url && part.image_url.url) {
              const parsed = parseImageString(part.image_url.url);
              if (parsed) return parsed;
            }
            if (typeof part.text === "string") {
              const parsed = parseImageString(part.text);
              if (parsed) return parsed;
            }
          }
        }

        if (typeof msg.content === "string") {
          const parsed = parseImageString(msg.content);
          if (parsed) return parsed;
        }
      }
    }

    if (Array.isArray(json.candidates)) {
      for (const cand of json.candidates) {
        const parts = cand && cand.content && cand.content.parts;
        if (!Array.isArray(parts)) continue;
        for (const part of parts) {
          if (part && part.inlineData && part.inlineData.data) {
            return { type: "base64", data: part.inlineData.data.replace(/\s+/g, "") };
          }
          if (part && part.inline_data && part.inline_data.data) {
            return { type: "base64", data: part.inline_data.data.replace(/\s+/g, "") };
          }
          if (part && typeof part.text === "string") {
            const parsed = parseImageString(part.text);
            if (parsed) return parsed;
          }
        }
      }
    }

    return null;
  }

  function extractTextFromJson(json) {
    if (!json || typeof json !== "object") return "";
    if (Array.isArray(json.choices) && json.choices[0] && json.choices[0].message) {
      const c = json.choices[0].message.content;
      if (typeof c === "string") return c.trim();
      if (Array.isArray(c)) {
        return c
          .filter((p) => p && typeof p.text === "string")
          .map((p) => p.text)
          .join("\n")
          .trim();
      }
    }
    return "";
  }

  function extractErrorMessage(bodyText, statusCode) {
    try {
      const parsed = JSON.parse(bodyText);
      if (parsed && parsed.error) {
        if (typeof parsed.error === "string") return `HTTP ${statusCode}: ${parsed.error}`;
        if (parsed.error.message) return `HTTP ${statusCode}: ${parsed.error.message}`;
      }
      if (parsed && parsed.message) {
        return `HTTP ${statusCode}: ${parsed.message}`;
      }
    } catch (_) {}
    const snippet = (bodyText || "").slice(0, 300).trim();
    return `HTTP ${statusCode}${snippet ? ": " + snippet : ""}`;
  }

  // ---------- 多图提示词构造 ----------
  function buildFinalPrompt(userPrompt, hasFullContext, refCount, refMode) {
    const lines = [];
    lines.push(
      "Image 1 is the local target region to edit. Strictly keep everything outside the target area completely unchanged, matching the original lighting, perspective, and art style."
    );

    let nextIdx = 2;
    if (hasFullContext) {
      lines.push(
        `Image ${nextIdx} shows the full scene background for global lighting, color palette, perspective, and art style context (the red rectangle indicates where Image 1 sits in the full scene). Do NOT output the full scene or any red box; output ONLY the edited version of Image 1 with the exact same crop and framing.`
      );
      nextIdx++;
    }

    if (refCount > 0) {
      const refIdxText =
        refCount === 1
          ? `Image ${nextIdx}`
          : `Image ${nextIdx} and Image ${nextIdx + 1}`;
      const modeMap = {
        object: `${refIdxText} is the object/design reference. Incorporate its shape and design into the target area of Image 1 while strictly adapting it to Image 1's art style, lighting, and perspective.`,
        style: `${refIdxText} is the art style and material reference. Apply its brushstroke, texture, and visual style to the edited region of Image 1 while keeping Image 1's structure and composition.`,
        color: `${refIdxText} is the color palette and lighting mood reference. Match its color harmony and atmosphere in the edited region of Image 1.`,
        free: `${refIdxText} is provided as visual reference according to the user's instruction.`
      };
      lines.push(modeMap[refMode] || modeMap.object);
    }

    lines.push(`Modify Image 1 only as instructed: ${userPrompt}`);
    return lines.join(" ");
  }

  // ---------- APIYI 中转接口（多图支持） ----------
  async function callApiyiChat(apiKey, model, finalPrompt, imagesList) {
    const contentParts = [{ type: "text", text: finalPrompt }];
    for (const img of imagesList) {
      contentParts.push({
        type: "image_url",
        image_url: {
          url: `data:${img.mimeType};base64,${img.base64}`
        }
      });
    }

    const payload = JSON.stringify({
      model: model,
      messages: [{ role: "user", content: contentParts }]
    });

    const payloadBuffer = Buffer.from(payload, "utf8");
    const res = await sendRequest(`${APIYI_BASE}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": payloadBuffer.length,
        Authorization: `Bearer ${apiKey}`
      },
      body: payloadBuffer,
      timeout: REQUEST_TIMEOUT_MS
    });

    const bodyText = res.body.toString("utf8");
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw new Error(extractErrorMessage(bodyText, res.statusCode));
    }

    let json;
    try {
      json = JSON.parse(bodyText);
    } catch (_) {
      throw new Error(`接口返回非 JSON 内容: ${bodyText.slice(0, 200)}`);
    }

    const imageInfo = extractImageFromJson(json);
    if (!imageInfo) {
      const hint = extractTextFromJson(json).slice(0, 200) || bodyText.slice(0, 200);
      throw new Error(`未在返回结果中解析到图片数据。模型返回：${hint}`);
    }

    return imageInfo;
  }

  function buildMultipartBody(fields, files) {
    const boundary = `----APIYIPsBoundary${crypto.randomBytes(12).toString("hex")}`;
    const chunks = [];

    for (const [key, value] of Object.entries(fields)) {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\n` +
            `Content-Disposition: form-data; name="${key}"\r\n\r\n` +
            `${value}\r\n`,
          "utf8"
        )
      );
    }

    for (const file of files) {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\n` +
            `Content-Disposition: form-data; name="${file.fieldName}"; filename="${file.fileName}"\r\n` +
            `Content-Type: ${file.contentType}\r\n\r\n`,
          "utf8"
        )
      );
      chunks.push(file.buffer);
      chunks.push(Buffer.from("\r\n", "utf8"));
    }

    chunks.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));
    return { boundary, body: Buffer.concat(chunks) };
  }

  async function callApiyiImagesEdits(apiKey, model, finalPrompt, imagesList) {
    const isMulti = imagesList.length > 1;
    const files = imagesList.map((img, idx) => ({
      fieldName: isMulti ? "image[]" : "image",
      fileName: img.fileName || `image_${idx + 1}.png`,
      contentType: img.mimeType,
      buffer: img.buffer
    }));

    const { boundary, body } = buildMultipartBody(
      { model: model, prompt: finalPrompt },
      files
    );

    const res = await sendRequest(`${APIYI_BASE}/images/edits`, {
      method: "POST",
      headers: {
        "Content-Type": `multipart/form-data; boundary=${boundary}`,
        "Content-Length": body.length,
        Authorization: `Bearer ${apiKey}`
      },
      body: body,
      timeout: REQUEST_TIMEOUT_MS
    });

    const bodyText = res.body.toString("utf8");
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw new Error(extractErrorMessage(bodyText, res.statusCode));
    }

    let json;
    try {
      json = JSON.parse(bodyText);
    } catch (_) {
      throw new Error(`Edits 接口返回非 JSON 内容: ${bodyText.slice(0, 200)}`);
    }

    const imageInfo = extractImageFromJson(json);
    if (!imageInfo) {
      throw new Error(`Edits 接口未返回有效图片数据: ${bodyText.slice(0, 200)}`);
    }

    return imageInfo;
  }

  async function requestApiyiImage(apiKey, model, finalPrompt, imagesList) {
    if (model === "gpt-image-2.6-all") {
      if (imagesList.length > 1) {
        appendLog(
          `多图模式（共 ${imagesList.length} 张），优先通过 APIYI /v1/chat/completions 请求 gpt-image-2.6-all...`,
          "info"
        );
        try {
          return await callApiyiChat(apiKey, model, finalPrompt, imagesList);
        } catch (chatErr) {
          appendLog(
            `/v1/chat/completions 失败（${chatErr.message}），尝试回退至 /v1/images/edits 多图接口...`,
            "warn"
          );
          return await callApiyiImagesEdits(apiKey, model, finalPrompt, imagesList);
        }
      }

      appendLog("正在通过 APIYI /v1/images/edits 请求 gpt-image-2.6-all...", "info");
      try {
        return await callApiyiImagesEdits(apiKey, model, finalPrompt, imagesList);
      } catch (editsErr) {
        appendLog(
          `/v1/images/edits 失败（${editsErr.message}），自动切换至 /v1/chat/completions 透传协议重试...`,
          "warn"
        );
        return await callApiyiChat(apiKey, model, finalPrompt, imagesList);
      }
    }

    appendLog(
      `正在通过 APIYI /v1/chat/completions 请求 ${model}（共 ${imagesList.length} 张输入图）...`,
      "info"
    );
    return await callApiyiChat(apiKey, model, finalPrompt, imagesList);
  }

  // ---------- 画风 / 背景视觉识别 ----------
  async function analyzeStyleWithApiyi(apiKey, currentModel, jpegBase64) {
    const analyzePrompt =
      "你是一位资深游戏原画与平面设计指导。请分析这张图片的画风与环境背景，直接输出一段 50~90 字的精炼中文描述，包含：画风类型、主光源方向与色调、材质笔触特点、整体背景氛围。不要输出任何标题、序号或多余解释，仅输出可直接作为 AI 改图风格约束的中文短句。";

    const candidates = ["gemini-2.5-flash", "gpt-4o-mini", currentModel];
    let lastErr = null;
    for (const m of candidates) {
      try {
        const payloadBuf = Buffer.from(
          JSON.stringify({
            model: m,
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: analyzePrompt },
                  {
                    type: "image_url",
                    image_url: { url: `data:image/jpeg;base64,${jpegBase64}` }
                  }
                ]
              }
            ]
          }),
          "utf8"
        );
        const res = await sendRequest(`${APIYI_BASE}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": payloadBuf.length,
            Authorization: `Bearer ${apiKey}`
          },
          body: payloadBuf,
          timeout: 60000
        });
        const textBody = res.body.toString("utf8");
        if (res.statusCode >= 200 && res.statusCode < 300) {
          const text = extractTextFromJson(JSON.parse(textBody));
          if (text) return text;
        }
        lastErr = new Error(extractErrorMessage(textBody, res.statusCode));
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error("画风识别失败");
  }

  // ---------- AI 语义目标定位（0~1000 归一化 box_2d） ----------
  function parseBoxesFromAiText(rawText) {
    if (!rawText) return [];
    let cleaned = String(rawText).trim();
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();

    let parsed = null;
    try {
      parsed = JSON.parse(cleaned);
    } catch (_) {
      const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          parsed = JSON.parse(jsonMatch[0]);
        } catch (__) {}
      }
      if (!parsed) {
        const arrMatch = cleaned.match(/\[[\s\S]*\]/);
        if (arrMatch) {
          try {
            parsed = JSON.parse(arrMatch[0]);
          } catch (__) {}
        }
      }
    }

    let rawBoxes = [];
    if (parsed && typeof parsed === "object") {
      if (Array.isArray(parsed.boxes)) {
        rawBoxes = parsed.boxes;
      } else if (Array.isArray(parsed.box_2d)) {
        rawBoxes = Array.isArray(parsed.box_2d[0]) ? parsed.box_2d : [parsed.box_2d];
      } else if (Array.isArray(parsed)) {
        if (parsed.length === 4 && typeof parsed[0] === "number") {
          rawBoxes = [parsed];
        } else {
          for (const item of parsed) {
            if (Array.isArray(item) && item.length === 4) {
              rawBoxes.push(item);
            } else if (item && Array.isArray(item.box_2d) && item.box_2d.length === 4) {
              rawBoxes.push(item.box_2d);
            }
          }
        }
      }
    }

    const valid = [];
    for (const b of rawBoxes) {
      if (!Array.isArray(b) || b.length !== 4) continue;
      let y1 = Number(b[0]);
      let x1 = Number(b[1]);
      let y2 = Number(b[2]);
      let x2 = Number(b[3]);
      if ([y1, x1, y2, x2].some((v) => isNaN(v))) continue;
      if (y1 > y2) { const t = y1; y1 = y2; y2 = t; }
      if (x1 > x2) { const t = x1; x1 = x2; x2 = t; }
      y1 = Math.max(0, Math.min(1000, y1));
      x1 = Math.max(0, Math.min(1000, x1));
      y2 = Math.max(0, Math.min(1000, y2));
      x2 = Math.max(0, Math.min(1000, x2));
      if (y2 - y1 > 5 && x2 - x1 > 5) {
        valid.push([Math.round(y1), Math.round(x1), Math.round(y2), Math.round(x2)]);
      }
    }
    return valid;
  }

  async function detectSemanticBoxesWithApiyi(apiKey, currentModel, targetDesc, jpegBase64) {
    const detectPrompt =
      `You are a precise 2D object detector. Locate the exact bounding box(es) for the target described as: "${targetDesc}". ` +
      `Return ONLY valid JSON with NO markdown and NO extra explanation in this exact format: ` +
      `{"found": true, "boxes": [[ymin, xmin, ymax, xmax]]} where all coordinates are integers normalized to 0..1000 (0 is top/left, 1000 is bottom/right). ` +
      `Include the full extent of the target tightly. If multiple matching objects are requested (e.g. "all pillars"), include all their boxes. If the target does not exist in the image, return {"found": false, "boxes": []}.`;

    const candidates = ["gemini-2.5-flash", currentModel, "gpt-4o-mini"];
    let lastErr = null;
    for (const m of candidates) {
      try {
        const payloadBuf = Buffer.from(
          JSON.stringify({
            model: m,
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: detectPrompt },
                  {
                    type: "image_url",
                    image_url: { url: `data:image/jpeg;base64,${jpegBase64}` }
                  }
                ]
              }
            ]
          }),
          "utf8"
        );
        const res = await sendRequest(`${APIYI_BASE}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": payloadBuf.length,
            Authorization: `Bearer ${apiKey}`
          },
          body: payloadBuf,
          timeout: 60000
        });
        const textBody = res.body.toString("utf8");
        if (res.statusCode >= 200 && res.statusCode < 300) {
          const text = extractTextFromJson(JSON.parse(textBody));
          if (text) return parseBoxesFromAiText(text);
        }
        lastErr = new Error(extractErrorMessage(textBody, res.statusCode));
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error("语义目标定位失败");
  }

  async function handleSemanticSelect() {
    const apiKey = apiKeyInput.value.trim();
    const targetDesc = semanticTargetInput.value.trim();

    if (!apiKey) {
      appendLog("请先输入 APIYI Key。", "error");
      updateIdleGuide(true);
      apiKeyInput.focus();
      return;
    }

    if (!targetDesc) {
      appendLog("请先输入要选中的目标描述（如：女人 / 左边的神庙 / 武器）。", "warn");
      setGuide(
        "warn",
        "⚠️ 还没填要圈选的目标名称",
        "先在【AI 选区】左边的输入框写上想选的东西（比如：女人、左边的神庙、角色的武器），再点【AI 选区】。",
        null,
        true
      );
      semanticTargetInput.focus();
      return;
    }

    const tmpCtxPath = path.join(
      os.tmpdir(),
      `apiyi_sem_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.jpg`
    );

    setBusy(true, "AI 定位目标中...");
    try {
      appendLog(`正在导出画布并让 AI 识别目标「${targetDesc}」...`, "info");
      const expRes = await evalScript(
        `exportFullContext("${escapeJsxString(tmpCtxPath)}", 1024, 0, 0, 0, 0)`
      );
      if (!expRes || expRes.startsWith("ERR:")) {
        throw new Error(expRes ? expRes.slice(4) : "导出当前画布失败");
      }

      const buf = fs.readFileSync(tmpCtxPath);
      const boxes = await detectSemanticBoxesWithApiyi(
        apiKey,
        modelSelect.value,
        targetDesc,
        buf.toString("base64")
      );

      if (!boxes || boxes.length === 0) {
        appendLog(`未在画面中找到「${targetDesc}」，请换个更具体的描述再试。`, "warn");
        return;
      }

      const boxesStr = boxes.map((b) => b.join(",")).join(";");
      const selRes = await evalScript(`selectNormalizedBoxes("${boxesStr}")`);
      if (!selRes || selRes.startsWith("ERR:")) {
        throw new Error(selRes ? selRes.slice(4) : "创建选区失败");
      }

      const count = selRes.replace("OK:", "");
      appendLog(`AI 语义选区成功！已为您框选 ${count} 处「${targetDesc}」区域。`, "success");
      setGuide(
        "success",
        `✅ 已帮你框出「${targetDesc}」选区`,
        "确认画布上的虚线选区没问题后，在下方输入修改指令，直接点击【生成并贴回选区】即可！",
        null,
        false
      );
    } catch (err) {
      appendLog(`AI 语义选区失败：${err.message || String(err)}`, "error");
      diagnoseErrorToGuide(err);
    } finally {
      setBusy(false);
      try {
        if (fs.existsSync(tmpCtxPath)) fs.unlinkSync(tmpCtxPath);
      } catch (_) {}
    }
  }

  // ---------- 更新公告弹窗 ----------
  function showChangelogModal(info, noticeText) {
    if (!changelogModal) return;
    const ver = (info && info.version) || APP_VERSION;
    const title = (info && info.title) || `画界重构 AI v${ver} 更新公告`;
    const notes = (info && info.notes) || "";
    const items =
      info && Array.isArray(info.changelog) && info.changelog.length > 0
        ? info.changelog
        : notes
        ? [notes]
        : ["优化了使用体验并修复了已知问题。"];

    changelogTitle.textContent = `🎉 ${title}`;
    changelogSummary.textContent = notes;
    changelogSummary.style.display = notes ? "block" : "none";

    changelogList.innerHTML = "";
    for (const line of items) {
      const li = document.createElement("li");
      li.textContent = String(line);
      changelogList.appendChild(li);
    }

    if (noticeText) {
      changelogNotice.textContent = noticeText;
      changelogNotice.style.display = "block";
    } else {
      changelogNotice.textContent = "";
      changelogNotice.style.display = "none";
    }

    changelogModal.classList.add("open");
  }

  function closeChangelogModal() {
    if (changelogModal) {
      changelogModal.classList.remove("open");
    }
  }

  function readLocalVersionMeta() {
    try {
      const dirs = getInstalledPluginDirs();
      for (const dir of dirs) {
        const verFile = path.join(dir, "version.json");
        if (fs.existsSync(verFile)) {
          const raw = fs.readFileSync(verFile, "utf8").replace(/^\uFEFF/, "");
          const parsed = JSON.parse(raw);
          if (parsed && parsed.version) {
            return parsed;
          }
        }
      }
    } catch (_) {}
    return FALLBACK_CHANGELOG;
  }

  function checkAndShowPostUpdateAnnouncement() {
    const lastSeen = localStorage.getItem(STORAGE_KEYS.lastSeenVersion) || "";
    if (lastSeen !== APP_VERSION) {
      localStorage.setItem(STORAGE_KEYS.lastSeenVersion, APP_VERSION);
      const localMeta = readLocalVersionMeta();
      showChangelogModal(localMeta, "");
    }
  }

  // ---------- 在线检查更新与一键升级（GitHub Raw） ----------
  function ensureDirSync(dirPath) {
    if (!dirPath || fs.existsSync(dirPath)) return;
    const parent = path.dirname(dirPath);
    if (parent && parent !== dirPath && !fs.existsSync(parent)) {
      ensureDirSync(parent);
    }
    try {
      fs.mkdirSync(dirPath);
    } catch (err) {
      if (!fs.existsSync(dirPath)) throw err;
    }
  }

  function removeDirSyncSafe(dirPath) {
    try {
      if (!dirPath || !fs.existsSync(dirPath)) return;
      const entries = fs.readdirSync(dirPath);
      for (const name of entries) {
        const full = path.join(dirPath, name);
        const st = fs.lstatSync(full);
        if (st.isDirectory()) {
          removeDirSyncSafe(full);
        } else {
          fs.unlinkSync(full);
        }
      }
      fs.rmdirSync(dirPath);
    } catch (_) {}
  }

  function compareVersions(vA, vB) {
    const a = String(vA || "0")
      .replace(/^v/i, "")
      .split(".")
      .map((n) => parseInt(n, 10) || 0);
    const b = String(vB || "0")
      .replace(/^v/i, "")
      .split(".")
      .map((n) => parseInt(n, 10) || 0);
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      const na = a[i] || 0;
      const nb = b[i] || 0;
      if (na > nb) return 1;
      if (na < nb) return -1;
    }
    return 0;
  }

  function getInstalledPluginDirs() {
    const dirs = [];
    const seen = {};
    const addDir = (p) => {
      if (!p) return;
      const norm = path.normalize(p);
      const key = norm.toLowerCase();
      if (!seen[key]) {
        seen[key] = true;
        dirs.push(norm);
      }
    };

    // 1. 当前插件实际运行目录
    try {
      const parsed = urlMod.parse(window.location.href || "");
      let pathname = decodeURIComponent(parsed.pathname || "");
      if (/^\/[A-Za-z]:/.test(pathname)) {
        pathname = pathname.slice(1);
      }
      const curDir = path.dirname(pathname);
      if (curDir && fs.existsSync(curDir)) {
        addDir(curDir);
      }
    } catch (_) {}

    // 2. 当前用户 CEP 扩展目录
    try {
      const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
      const userDir = path.join(appData, "Adobe", "CEP", "extensions", "apiyi-ps-inpaint");
      if (fs.existsSync(userDir) || dirs.length === 0) {
        addDir(userDir);
      }
    } catch (_) {}

    // 3. 系统级 CEP 扩展目录（仅当已存在时同步更新）
    try {
      const sysDir = "C:\\Program Files (x86)\\Common Files\\Adobe\\CEP\\extensions\\apiyi-ps-inpaint";
      if (fs.existsSync(sysDir)) {
        addDir(sysDir);
      }
    } catch (_) {}

    return dirs;
  }

  async function fetchRemoteVersion() {
    let lastErr = null;
    const bust = Date.now();

    for (const branch of UPDATE_BRANCHES) {
      const verUrl = `https://raw.githubusercontent.com/${UPDATE_REPO}/${branch}/version.json?t=${bust}`;
      try {
        const res = await sendRequest(verUrl, {
          method: "GET",
          headers: { "User-Agent": `HuajieChonggou-PS/${APP_VERSION}` },
          timeout: 15000
        });
        if (res.statusCode >= 200 && res.statusCode < 300) {
          const text = res.body.toString("utf8").replace(/^\uFEFF/, "");
          const data = JSON.parse(text);
          if (data && data.version) {
            return {
              branch: branch,
              version: String(data.version).trim(),
              title: String(data.title || "").trim(),
              notes: String(data.notes || "").trim(),
              changelog: Array.isArray(data.changelog) ? data.changelog : [],
              files:
                Array.isArray(data.files) && data.files.length > 0
                  ? data.files
                  : ["CSXS/manifest.xml", "index.html", "main.js", "host.jsx", "version.json"]
            };
          }
        } else {
          lastErr = new Error(`HTTP ${res.statusCode}`);
        }
      } catch (err) {
        lastErr = err;
      }
    }

    throw lastErr || new Error("无法连接到更新服务器");
  }

  function runElevatedCopy(stageDir, protectedDirs) {
    return new Promise((resolve, reject) => {
      const psPath = path.join(os.tmpdir(), `huajie_elevate_${Date.now()}.ps1`);
      const escPs = (s) => String(s).replace(/'/g, "''");
      const lines = [
        "$ErrorActionPreference = 'Stop'",
        `$src = '${escPs(stageDir)}'`
      ];
      for (const dir of protectedDirs) {
        lines.push(`$dst = '${escPs(dir)}'`);
        lines.push("if (-not (Test-Path $dst)) { New-Item -ItemType Directory -Path $dst -Force | Out-Null }");
        lines.push("Copy-Item -Path (Join-Path $src '*') -Destination $dst -Recurse -Force");
      }
      fs.writeFileSync(psPath, "\uFEFF" + lines.join("\r\n"), "utf8");

      const cmd = `Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File "${psPath}"'`;
      childProcess.execFile(
        "powershell.exe",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", cmd],
        { windowsHide: true },
        (err) => {
          try {
            if (fs.existsSync(psPath)) fs.unlinkSync(psPath);
          } catch (_) {}
          if (err) {
            reject(new Error(`管理员提权复制被取消或失败：${err.message}`));
          } else {
            resolve();
          }
        }
      );
    });
  }

  async function performOnlineUpdate(remoteInfo) {
    if (!remoteInfo) return;
    const stageDir = path.join(
      os.tmpdir(),
      `huajie_update_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`
    );

    setBusy(true, "正在升级插件...");
    if (btnCheckUpdate) {
      btnCheckUpdate.disabled = true;
      btnCheckUpdate.textContent = "升级中...";
    }

    try {
      ensureDirSync(stageDir);
      const bust = Date.now();
      appendLog(`开始在线升级至 v${remoteInfo.version}，共 ${remoteInfo.files.length} 个文件...`, "info");

      const downloadedFiles = [];
      for (const relPath of remoteInfo.files) {
        const cleanRel = String(relPath).replace(/^[\\/]+/, "").replace(/\\/g, "/");
        if (!cleanRel || cleanRel.indexOf("..") !== -1) {
          throw new Error(`非法文件路径: ${relPath}`);
        }
        const fileUrl = `https://raw.githubusercontent.com/${UPDATE_REPO}/${remoteInfo.branch}/${cleanRel}?t=${bust}`;
        const res = await sendRequest(fileUrl, {
          method: "GET",
          headers: { "User-Agent": `HuajieChonggou-PS/${APP_VERSION}` },
          timeout: 30000
        });
        if (res.statusCode < 200 || res.statusCode >= 300 || !res.body || res.body.length === 0) {
          throw new Error(`下载 ${cleanRel} 失败（HTTP ${res.statusCode}）`);
        }

        // 基本完整性校验，防止下到错误页面
        if (cleanRel.endsWith("manifest.xml") && res.body.toString("utf8").indexOf("ExtensionManifest") === -1) {
          throw new Error("下载的 manifest.xml 内容校验未通过");
        }
        if (cleanRel.endsWith("index.html") && res.body.toString("utf8").indexOf("</html>") === -1) {
          throw new Error("下载的 index.html 内容校验未通过");
        }

        const localStageFile = path.join(stageDir, cleanRel.replace(/\//g, path.sep));
        ensureDirSync(path.dirname(localStageFile));
        fs.writeFileSync(localStageFile, res.body);
        downloadedFiles.push({ rel: cleanRel, buf: res.body });
      }

      const targetDirs = getInstalledPluginDirs();
      const protectedDirs = [];
      let updatedCount = 0;

      for (const dir of targetDirs) {
        try {
          ensureDirSync(dir);
          for (const item of downloadedFiles) {
            const destFile = path.join(dir, item.rel.replace(/\//g, path.sep));
            ensureDirSync(path.dirname(destFile));
            fs.writeFileSync(destFile, item.buf);
          }
          updatedCount++;
        } catch (writeErr) {
          if (writeErr && (writeErr.code === "EACCES" || writeErr.code === "EPERM")) {
            protectedDirs.push(dir);
          } else {
            throw writeErr;
          }
        }
      }

      if (protectedDirs.length > 0) {
        appendLog("检测到受系统保护的 PS 目录，正在请求管理员权限完成覆盖...", "warn");
        await runElevatedCopy(stageDir, protectedDirs);
        updatedCount += protectedDirs.length;
      }

      pendingRemoteUpdate = null;
      if (btnCheckUpdate) {
        btnCheckUpdate.classList.remove("has-update");
        btnCheckUpdate.textContent = "请重启 PS";
      }

      appendLog(
        `🎉 升级成功（v${APP_VERSION} → v${remoteInfo.version}，已同步 ${updatedCount} 处目录）！请重启 Photoshop 生效。`,
        "success"
      );
      setGuide(
        "success",
        `🎉 已升级到 v${remoteInfo.version}！请重启 PS 生效`,
        "所有插件文件已自动更新到位，你的 APIYI Key 和设置已完整保留。关闭并重新打开 Photoshop 即可使用新版！",
        null,
        true
      );
      showChangelogModal(
        remoteInfo,
        "✅ 新版本文件已自动覆盖到位，你的 APIYI Key 已完整保留。请关闭并重启 Photoshop 生效！"
      );
    } catch (err) {
      appendLog(`在线升级失败：${err.message || String(err)}`, "error");
      setGuide(
        "error",
        "⚠️ 在线升级未能完成",
        `原因：${err.message || String(err)}。可稍后再点一次【检查更新】重试。`,
        {
          label: "重试升级",
          onClick: () => performOnlineUpdate(remoteInfo)
        },
        true
      );
      if (btnCheckUpdate) {
        btnCheckUpdate.textContent = `升级 v${remoteInfo.version}`;
      }
    } finally {
      setBusy(false);
      if (btnCheckUpdate) btnCheckUpdate.disabled = false;
      removeDirSyncSafe(stageDir);
    }
  }

  async function checkForUpdates(silent) {
    if (btnCheckUpdate && !silent) {
      btnCheckUpdate.disabled = true;
      btnCheckUpdate.textContent = "检查中...";
    }

    try {
      const remote = await fetchRemoteVersion();
      if (compareVersions(remote.version, APP_VERSION) > 0) {
        pendingRemoteUpdate = remote;
        if (btnCheckUpdate) {
          btnCheckUpdate.classList.add("has-update");
          btnCheckUpdate.textContent = `升级 v${remote.version}`;
        }
        const notesText = remote.notes ? `更新内容：${remote.notes}。` : "";
        appendLog(`发现新版本 v${remote.version}（当前 v${APP_VERSION}）。${notesText}`, "success");
        setGuide(
          "success",
          `🎉 发现新版本 v${remote.version}（当前 v${APP_VERSION}）`,
          `${notesText}点右侧【一键升级】自动更新，无需重新解压安装包！`,
          {
            label: "一键升级",
            onClick: () => performOnlineUpdate(remote)
          },
          true
        );
      } else {
        pendingRemoteUpdate = null;
        if (btnCheckUpdate) {
          btnCheckUpdate.classList.remove("has-update");
          btnCheckUpdate.textContent = "检查更新";
        }
        if (!silent) {
          appendLog(`当前已是最新版本（v${APP_VERSION}）。`, "success");
          setGuide(
            "success",
            `✅ 当前已是最新版本（v${APP_VERSION}）`,
            "后续有新功能发布时，打开插件会自动提醒你一键升级。",
            null,
            true
          );
        }
      }
    } catch (err) {
      if (btnCheckUpdate) {
        btnCheckUpdate.textContent = pendingRemoteUpdate
          ? `升级 v${pendingRemoteUpdate.version}`
          : "检查更新";
      }
      if (!silent) {
        appendLog(`检查更新失败：${err.message || String(err)}`, "warn");
        setGuide(
          "warn",
          "⚠️ 暂时无法连接更新服务器",
          `原因：${err.message || String(err)}。请确认 GitHub 仓库已上传文件且网络正常。`,
          null,
          true
        );
      }
    } finally {
      if (btnCheckUpdate && !silent) {
        btnCheckUpdate.disabled = false;
      }
    }
  }

  // ---------- 余额查询（兼容 One API / New API / OpenAI Billing 格式） ----------
  async function fetchJsonGet(urlStr, apiKey) {
    const res = await sendRequest(urlStr, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`
      },
      timeout: 20000
    });
    const text = res.body.toString("utf8");
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw new Error(extractErrorMessage(text, res.statusCode));
    }
    return JSON.parse(text);
  }

  async function queryApiyiBalance(apiKey) {
    const origins = ["https://api.apiyi.com/v1", "https://api.apiyi.com"];
    let lastErr = null;

    for (const base of origins) {
      try {
        const sub = await fetchJsonGet(`${base}/dashboard/billing/subscription`, apiKey);
        const hardLimit =
          typeof sub.hard_limit_usd === "number"
            ? sub.hard_limit_usd
            : typeof sub.system_hard_limit_usd === "number"
            ? sub.system_hard_limit_usd
            : null;

        if (hardLimit !== null) {
          let usedUsd = 0;
          try {
            const now = new Date();
            const start = new Date(now.getTime() - 90 * 24 * 3600 * 1000);
            const fmtDate = (d) =>
              `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
                d.getDate()
              ).padStart(2, "0")}`;
            const usage = await fetchJsonGet(
              `${base}/dashboard/billing/usage?start_date=${fmtDate(start)}&end_date=${fmtDate(now)}`,
              apiKey
            );
            if (typeof usage.total_usage === "number") {
              usedUsd = usage.total_usage / 100;
            }
          } catch (_) {
            // 部分平台 usage 不传日期也可返回
            try {
              const usage2 = await fetchJsonGet(`${base}/dashboard/billing/usage`, apiKey);
              if (typeof usage2.total_usage === "number") {
                usedUsd = usage2.total_usage / 100;
              }
            } catch (__) {}
          }

          if (hardLimit >= 9999999) {
            return {
              unlimited: true,
              usedUsd: usedUsd
            };
          }
          const remainUsd = Math.max(0, hardLimit - usedUsd);
          return {
            unlimited: false,
            remainUsd: remainUsd,
            usedUsd: usedUsd,
            totalUsd: hardLimit
          };
        }
      } catch (err) {
        lastErr = err;
      }

      // 尝试 credit_grants 兜底
      try {
        const cg = await fetchJsonGet(`${base}/dashboard/billing/credit_grants`, apiKey);
        if (typeof cg.total_available === "number") {
          return {
            unlimited: false,
            remainUsd: cg.total_available,
            usedUsd: typeof cg.total_used === "number" ? cg.total_used : 0,
            totalUsd: typeof cg.total_granted === "number" ? cg.total_granted : cg.total_available
          };
        }
      } catch (err2) {
        lastErr = err2;
      }
    }

    throw lastErr || new Error("暂不支持通过接口查询该 Key 余额");
  }

  async function refreshBalance(silent) {
    const apiKey = apiKeyInput.value.trim();
    if (!apiKey) {
      balanceText.className = "balance-text";
      balanceText.textContent = "余额：请先填入 APIYI Key";
      if (!silent) appendLog("请先输入 APIYI Key 再查询余额。", "warn");
      return;
    }

    btnRefreshBalance.disabled = true;
    balanceText.className = "balance-text";
    balanceText.textContent = "余额：查询中...";

    try {
      const info = await queryApiyiBalance(apiKey);
      if (info.unlimited) {
        balanceText.className = "balance-text ok";
        balanceText.textContent = `余额：不限额（已用 $${info.usedUsd.toFixed(2)}）`;
      } else {
        const remainStr = `$${info.remainUsd.toFixed(2)}`;
        const usedStr = `$${info.usedUsd.toFixed(2)}`;
        balanceText.className = info.remainUsd < 1 ? "balance-text low" : "balance-text ok";
        balanceText.textContent = `剩余 ${remainStr}（已用 ${usedStr}）`;
      }
      if (!silent) {
        appendLog(`余额查询成功：${balanceText.textContent}`, "success");
      }
    } catch (err) {
      balanceText.className = "balance-text err";
      balanceText.textContent = "余额：查询失败（点日志查看）";
      if (!silent) {
        appendLog(`余额查询失败：${err.message || String(err)}`, "warn");
      }
    } finally {
      btnRefreshBalance.disabled = false;
    }
  }

  // ---------- 辅助按钮事件 ----------
  async function handleSelectAuto(invertToBg) {
    setBusy(true, invertToBg ? "正在选背景..." : "正在选主体...");
    try {
      appendLog(
        invertToBg ? "正在调用 PS 自动识别主体并反选背景..." : "正在调用 PS 自动识别并选中主体...",
        "info"
      );
      const res = await evalScript(`selectSubjectOrBackground(${invertToBg ? "true" : "false"})`);
      if (!res || res.startsWith("ERR:")) {
        throw new Error(res ? res.slice(4) : "自动选择失败");
      }
      appendLog(
        invertToBg ? "已自动选中画面背景区域！" : "已自动选中画面主体区域！",
        "success"
      );
      setGuide(
        "success",
        invertToBg ? "✅ 已选中画面背景" : "✅ 已选中画面主体",
        "接下来在下方输入修改指令，点击【生成并贴回选区】即可无损改图。",
        null,
        false
      );
    } catch (err) {
      appendLog(err.message || String(err), "error");
      diagnoseErrorToGuide(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleGrabRefFromPS() {
    const slotIdx = getFirstEmptyRefSlot();
    if (slotIdx < 0) {
      appendLog("参考图已满 2 张，请先移除一张再从 PS 抓取。", "warn");
      return;
    }

    const tmpRefPath = path.join(
      os.tmpdir(),
      `apiyi_grab_ref_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.jpg`
    );

    setBusy(true, "正在抓取参考图...");
    try {
      appendLog("正在从 PS 抓取当前选区（无选区则抓取全图）作为参考图...", "info");
      const res = await evalScript(
        `exportReferenceFromPS("${escapeJsxString(tmpRefPath)}", ${REF_MAX_EDGE})`
      );
      if (!res || res.startsWith("ERR:")) {
        throw new Error(res ? res.slice(4) : "从 PS 抓取参考图失败");
      }
      if (!fs.existsSync(tmpRefPath)) {
        throw new Error("未找到导出的参考图临时文件");
      }
      const buf = fs.readFileSync(tmpRefPath);
      const base64 = buf.toString("base64");
      refImages[slotIdx] = {
        mimeType: "image/jpeg",
        base64: base64,
        buffer: buf,
        dataUrl: `data:image/jpeg;base64,${base64}`
      };
      renderRefSlots();
      appendLog(
        `已从 PS ${res === "OK:SEL" ? "选区" : "画布"}抓取至参考图 ${slotIdx + 1}（${Math.round(
          buf.length / 1024
        )} KB）。`,
        "success"
      );
    } catch (err) {
      appendLog(`抓取失败：${err.message || String(err)}`, "error");
    } finally {
      setBusy(false);
      try {
        if (fs.existsSync(tmpRefPath)) fs.unlinkSync(tmpRefPath);
      } catch (_) {}
    }
  }

  async function handleAnalyzeStyle() {
    const apiKey = apiKeyInput.value.trim();
    if (!apiKey) {
      appendLog("请先输入 APIYI Key。", "error");
      updateIdleGuide(true);
      apiKeyInput.focus();
      return;
    }

    const tmpCtxPath = path.join(
      os.tmpdir(),
      `apiyi_style_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.jpg`
    );

    setBusy(true, "正在识别画风...");
    try {
      appendLog("正在导出当前画布并调用 AI 识别画风与背景光影...", "info");
      const expRes = await evalScript(
        `exportFullContext("${escapeJsxString(tmpCtxPath)}", 1024, 0, 0, 0, 0)`
      );
      if (!expRes || expRes.startsWith("ERR:")) {
        throw new Error(expRes ? expRes.slice(4) : "导出当前画布失败");
      }
      const buf = fs.readFileSync(tmpCtxPath);
      const styleText = await analyzeStyleWithApiyi(
        apiKey,
        modelSelect.value,
        buf.toString("base64")
      );

      const cleanStyle = styleText.replace(/\s+/g, " ").trim();
      const existing = promptInput.value.trim();
      promptInput.value = existing
        ? `${existing}\n保持原图画风与背景：${cleanStyle}`
        : `保持原图画风与背景：${cleanStyle}`;
      appendLog("画风与背景识别完成，已自动填入修改指令栏！", "success");
      setGuide(
        "success",
        "✅ 画风与光影已识别并填入指令栏",
        "你可以在这段描述前面补充具体要改的内容（如“把左边建筑换成石拱门”），然后点击生成。",
        null,
        false
      );
    } catch (err) {
      appendLog(`画风识别失败：${err.message || String(err)}`, "error");
      diagnoseErrorToGuide(err);
    } finally {
      setBusy(false);
      try {
        if (fs.existsSync(tmpCtxPath)) fs.unlinkSync(tmpCtxPath);
      } catch (_) {}
    }
  }

  // ---------- 主生成流程 ----------
  async function handleRun() {
    const apiKey = apiKeyInput.value.trim();
    const model = modelSelect.value;
    const userPrompt = promptInput.value.trim();
    const padding = Math.max(0, parseInt(paddingInput.value, 10) || 0);
    const feather = Math.max(0, parseFloat(featherInput.value) || 0);
    const useFullContext = !!fullContextCheck.checked;
    const refMode = refModeSelect.value;
    const activeRefs = refImages.filter((r) => r !== null);

    if (!apiKey) {
      appendLog("请先输入 APIYI Key。", "error");
      updateIdleGuide(true);
      apiKeyInput.focus();
      return;
    }

    if (!userPrompt) {
      appendLog("请输入修改指令（Prompt）。", "error");
      setGuide(
        "warn",
        "⚠️ 还没填写修改指令",
        "请先在下方【修改指令】框告诉 AI 想怎么改。如果 PS 2018 打不出中文，请点右侧【弹窗输中文】。",
        {
          label: "弹窗输中文",
          onClick: () => btnNativePrompt.click()
        },
        true
      );
      promptInput.focus();
      return;
    }

    localStorage.setItem(STORAGE_KEYS.apiyiKey, apiKey);
    localStorage.setItem(STORAGE_KEYS.apiyiModel, model);
    localStorage.setItem(STORAGE_KEYS.padding, String(padding));
    localStorage.setItem(STORAGE_KEYS.feather, String(feather));
    localStorage.setItem(STORAGE_KEYS.fullContext, useFullContext ? "1" : "0");
    localStorage.setItem(STORAGE_KEYS.refMode, refMode);

    const tempDir = os.tmpdir();
    const stamp = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const exportPngPath = path.join(tempDir, `apiyi_in_${stamp}.png`);
    const fullCtxPath = path.join(tempDir, `apiyi_ctx_${stamp}.jpg`);
    const resultImgPath = path.join(tempDir, `apiyi_out_${stamp}.png`);

    setBusy(true, "处理中，请稍候...");

    try {
      // 1. 导出选区外扩图
      appendLog(`步骤 1/4：裁切选区并外扩 ${padding} px，正在导出 PNG...`, "info");
      const exportCall = `exportSelection("${escapeJsxString(exportPngPath)}", ${padding})`;
      const exportRaw = await evalScript(exportCall);

      if (!exportRaw || exportRaw.startsWith("ERR:")) {
        throw new Error(exportRaw ? exportRaw.slice(4) : "导出选区失败，未收到返回结果");
      }

      let rect;
      try {
        rect = JSON.parse(exportRaw);
      } catch (_) {
        throw new Error(`解析选区坐标失败: ${exportRaw}`);
      }

      if (!fs.existsSync(exportPngPath)) {
        throw new Error(`导出的临时图片不存在: ${exportPngPath}`);
      }

      const pngBuffer = fs.readFileSync(exportPngPath);
      const imagesList = [
        {
          mimeType: "image/png",
          base64: pngBuffer.toString("base64"),
          buffer: pngBuffer,
          fileName: "selection.png"
        }
      ];

      appendLog(
        `选区导出成功：位置 (${rect.x}, ${rect.y})，尺寸 ${rect.w}×${rect.h} px（${Math.round(
          pngBuffer.length / 1024
        )} KB）。`,
        "info"
      );

      // 可选：导出全图背景参考（红框标出当前选区位置）
      let hasFullContext = false;
      if (useFullContext) {
        const ctxRes = await evalScript(
          `exportFullContext("${escapeJsxString(fullCtxPath)}", 1024, ${rect.x}, ${rect.y}, ${rect.w}, ${rect.h})`
        );
        if (ctxRes === "OK" && fs.existsSync(fullCtxPath)) {
          const ctxBuf = fs.readFileSync(fullCtxPath);
          imagesList.push({
            mimeType: "image/jpeg",
            base64: ctxBuf.toString("base64"),
            buffer: ctxBuf,
            fileName: "full_context.jpg"
          });
          hasFullContext = true;
          appendLog(
            `已附带全图背景参考（${Math.round(ctxBuf.length / 1024)} KB），帮助 AI 精准对齐整图光影与画风。`,
            "info"
          );
        }
      }

      // 可选：附带用户参考图（1~2 张）
      for (let i = 0; i < activeRefs.length; i++) {
        imagesList.push({
          mimeType: activeRefs[i].mimeType,
          base64: activeRefs[i].base64,
          buffer: activeRefs[i].buffer,
          fileName: `reference_${i + 1}.jpg`
        });
      }
      if (activeRefs.length > 0) {
        appendLog(`已附带 ${activeRefs.length} 张用户参考图。`, "info");
      }

      // 2. 请求 APIYI 生成接口
      appendLog("步骤 2/4：发送图像与指令到 APIYI，请耐心等待...", "info");
      const finalPrompt = buildFinalPrompt(userPrompt, hasFullContext, activeRefs.length, refMode);
      const imageInfo = await requestApiyiImage(apiKey, model, finalPrompt, imagesList);

      // 3. 保存或下载生成结果
      if (imageInfo.type === "base64") {
        appendLog("步骤 3/4：收到 Base64 图像，正在写入本地临时文件...", "info");
        const imgBuf = Buffer.from(imageInfo.data, "base64");
        if (imgBuf.length < 100) {
          throw new Error("解码后的 Base64 图片数据异常或过小");
        }
        fs.writeFileSync(resultImgPath, imgBuf);
      } else if (imageInfo.type === "url") {
        appendLog("步骤 3/4：收到图片 URL，正在下载结果图...", "info");
        await downloadImageToFile(imageInfo.url, resultImgPath);
      } else {
        throw new Error("未知的图片返回格式");
      }

      appendLog("结果图准备就绪。", "info");

      // 4. 贴回 Photoshop 原文档并添加羽化蒙版
      appendLog(`步骤 4/4：正在无损贴回原选区（羽化 ${feather} px）...`, "info");
      const placeCall = `placeBack("${escapeJsxString(resultImgPath)}", ${rect.x}, ${rect.y}, ${rect.w}, ${rect.h}, ${feather})`;
      const placeRes = await evalScript(placeCall);

      if (placeRes !== "OK") {
        throw new Error(
          placeRes && placeRes.startsWith("ERR:")
            ? placeRes.slice(4)
            : `贴回失败: ${placeRes || "未知错误"}`
        );
      }

      appendLog("完成！已创建新图层 画界重构_Result 并应用选区羽化蒙版。", "success");
      setGuide(
        "success",
        "✅ 重构完成！已无损新建图层「画界重构_Result」",
        "不满意可直接删掉新图层重试，或用柔边画笔擦拭蒙版微调过渡边缘。",
        null,
        false
      );
      // 生成成功后静默刷新一次余额
      refreshBalance(true);
    } catch (err) {
      appendLog(`执行失败：${err.message || String(err)}`, "error");
      diagnoseErrorToGuide(err);
    } finally {
      setBusy(false);
      for (const f of [exportPngPath, fullCtxPath, resultImgPath]) {
        try {
          if (fs.existsSync(f)) fs.unlinkSync(f);
        } catch (_) {}
      }
    }
  }

  // ---------- 参考图交互绑定（点击、拖拽、粘贴） ----------
  function bindRefInteractions() {
    for (let i = 0; i < 2; i++) {
      const slot = refSlots[i];
      const clearBtn = refClears[i];

      slot.addEventListener("click", (e) => {
        if (e.target === clearBtn) return;
        activeFileSlotIndex = i;
        refFileInput.value = "";
        refFileInput.click();
      });

      clearBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        refImages[i] = null;
        renderRefSlots();
        appendLog(`已移除参考图 ${i + 1}。`, "info");
      });

      slot.addEventListener("dragover", (e) => {
        e.preventDefault();
        slot.classList.add("dragover");
      });

      slot.addEventListener("dragleave", () => {
        slot.classList.remove("dragover");
      });

      slot.addEventListener("drop", async (e) => {
        e.preventDefault();
        slot.classList.remove("dragover");
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (!file || !file.type.startsWith("image/")) {
          appendLog("请拖入有效的图片文件（PNG / JPG / WEBP）。", "warn");
          return;
        }
        try {
          await setRefFromBlob(file, i, file.name || "拖拽图片");
        } catch (err) {
          appendLog(`加载参考图失败：${err.message}`, "error");
        }
      });
    }

    refFileInput.addEventListener("change", async () => {
      const file = refFileInput.files && refFileInput.files[0];
      if (!file) return;
      try {
        await setRefFromBlob(file, activeFileSlotIndex, file.name || "本地图片");
      } catch (err) {
        appendLog(`加载参考图失败：${err.message}`, "error");
      }
    });

    document.addEventListener("paste", async (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.startsWith("image/")) {
          e.preventDefault();
          const blob = items[i].getAsFile();
          if (blob) {
            try {
              await setRefFromBlob(blob, -1, "剪贴板粘贴");
            } catch (err) {
              appendLog(`粘贴参考图失败：${err.message}`, "error");
            }
          }
          return;
        }
      }
    });
  }

  // ---------- 初始化 ----------
  function init() {
    const savedKey = localStorage.getItem(STORAGE_KEYS.apiyiKey) || "";
    const savedModel = localStorage.getItem(STORAGE_KEYS.apiyiModel);
    const savedPadding = localStorage.getItem(STORAGE_KEYS.padding);
    const savedFeather = localStorage.getItem(STORAGE_KEYS.feather);
    const savedFullCtx = localStorage.getItem(STORAGE_KEYS.fullContext);
    const savedRefMode = localStorage.getItem(STORAGE_KEYS.refMode);

    apiKeyInput.value = savedKey;
    if (savedModel) modelSelect.value = savedModel;
    if (savedPadding !== null) paddingInput.value = savedPadding;
    if (savedFeather !== null) featherInput.value = savedFeather;
    if (savedFullCtx !== null) fullContextCheck.checked = savedFullCtx === "1";
    if (savedRefMode) refModeSelect.value = savedRefMode;

    renderRefSlots();
    bindRefInteractions();

    apiKeyInput.addEventListener("change", () => {
      localStorage.setItem(STORAGE_KEYS.apiyiKey, apiKeyInput.value.trim());
      updateIdleGuide(false);
      if (apiKeyInput.value.trim()) {
        refreshBalance(true);
      }
    });

    promptInput.addEventListener("input", () => {
      if (guideBar.classList.contains("guide-info")) {
        updateIdleGuide(false);
      }
    });

    guideActionBtn.addEventListener("click", () => {
      if (typeof currentGuideAction === "function") {
        currentGuideAction();
      }
    });

    guideCloseBtn.addEventListener("click", () => {
      guideBar.classList.add("hidden");
      localStorage.setItem(STORAGE_KEYS.guideDismissed, "1");
    });

    btnToggleGuide.addEventListener("click", () => {
      if (guideBar.classList.contains("hidden")) {
        localStorage.setItem(STORAGE_KEYS.guideDismissed, "0");
        updateIdleGuide(true);
      } else {
        guideBar.classList.add("hidden");
        localStorage.setItem(STORAGE_KEYS.guideDismissed, "1");
      }
    });

    btnCheckUpdate.addEventListener("click", () => {
      if (pendingRemoteUpdate) {
        performOnlineUpdate(pendingRemoteUpdate);
      } else {
        checkForUpdates(false);
      }
    });

    versionBadge.addEventListener("click", () => {
      showChangelogModal(readLocalVersionMeta(), "");
    });

    changelogCloseBtn.addEventListener("click", closeChangelogModal);
    changelogOkBtn.addEventListener("click", closeChangelogModal);
    changelogModal.addEventListener("click", (e) => {
      if (e.target === changelogModal) closeChangelogModal();
    });

    btnRefreshBalance.addEventListener("click", () => refreshBalance(false));

    modelSelect.addEventListener("change", () => {
      localStorage.setItem(STORAGE_KEYS.apiyiModel, modelSelect.value);
    });

    fullContextCheck.addEventListener("change", () => {
      localStorage.setItem(STORAGE_KEYS.fullContext, fullContextCheck.checked ? "1" : "0");
    });

    refModeSelect.addEventListener("change", () => {
      localStorage.setItem(STORAGE_KEYS.refMode, refModeSelect.value);
    });

    btnGetKey.addEventListener("click", () => {
      openExternalUrl(REGISTER_URL);
      appendLog("已在浏览器中打开 APIYI 注册页面。", "info");
    });

    toggleKeyBtn.addEventListener("click", () => {
      const isPwd = apiKeyInput.type === "password";
      apiKeyInput.type = isPwd ? "text" : "password";
      toggleKeyBtn.textContent = isPwd ? "隐藏" : "显示";
    });

    clearLogBtn.addEventListener("click", () => {
      logBox.innerHTML = "";
    });

    btnSelectSubject.addEventListener("click", () => handleSelectAuto(false));
    btnSelectBg.addEventListener("click", () => handleSelectAuto(true));
    btnAnalyzeStyle.addEventListener("click", handleAnalyzeStyle);
    btnSemanticSelect.addEventListener("click", handleSemanticSelect);
    semanticTargetInput.addEventListener("keydown", (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Enter") {
        e.preventDefault();
        handleSemanticSelect();
      }
    });
    btnNativePrompt.addEventListener("click", async () => {
      try {
        const cur = promptInput.value || "";
        const res = await evalScript(
          `promptNativeTextInput("${escapeJsxString(cur)}", "输入修改指令（支持所有中文输入法）")`
        );
        if (res && res.startsWith("OK:")) {
          promptInput.value = res.slice(3);
          appendLog("已通过 PS 原生输入框填入修改指令。", "success");
        } else if (res && res.startsWith("ERR:")) {
          appendLog(`原生输入框打开失败：${res.slice(4)}`, "error");
        }
      } catch (err) {
        appendLog(`原生输入框异常：${err.message || String(err)}`, "error");
      }
    });

    btnGrabRef.addEventListener("click", handleGrabRefFromPS);
    runBtn.addEventListener("click", handleRun);

    registerCepKeyboardInterest();
    updateIdleGuide(false);
    checkAndShowPostUpdateAnnouncement();

    appendLog(`画界重构 AI v${APP_VERSION} 已就绪：支持在线一键升级、更新公告弹窗、智能引导与语义选区。`, "info");
    if (savedKey) {
      refreshBalance(true);
    }
    setTimeout(() => checkForUpdates(true), 2500);
  }

  init();
})();
