// script.js - frontend logic for chat UI (Vanilla JS)

(function () {
  const form = document.getElementById("chat-form");
  const input = document.getElementById("user-input");
  const chatBox = document.getElementById("chat-box");

  const createMessageEl = (role, text) => {
    const wrap = document.createElement("div");
    wrap.className = `message ${role === "user" ? "msg-user" : "msg-bot"}`;
    const body = document.createElement("div");
    body.className = "message-body";

    if (role === "bot") {
      // Parse dan format response untuk bot
      body.innerHTML = formatBotResponse(text);
    } else {
      body.textContent = text;
    }

    wrap.appendChild(body);
    return wrap;
  };

  const formatBotResponse = (text) => {
    // Escape HTML characters untuk security (XSS prevention)
    let formatted = text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

    // Remove ALL markdown symbols
    // Remove **bold** → bold
    formatted = formatted.replace(/\*\*(.*?)\*\*/g, "$1");

    // Remove italic *text* → text
    formatted = formatted.replace(/\*(.*?)\*/g, "$1");

    // Remove headers (#, ##, ###)
    formatted = formatted.replace(/^#+\s+/gm, "");

    // Remove inline code `text` → text
    formatted = formatted.replace(/`([^`]+)`/g, "$1");

    // Remove bullet points and numbered lists markers
    // Remove "- " at line start
    formatted = formatted.replace(/^\s*[-*]\s+/gm, "");
    // Remove "1. ", "2. " etc at line start
    formatted = formatted.replace(/^\s*\d+\.\s+/gm, "");

    // Wrap text dengan <p> tags untuk spacing
    const lines = formatted.split("\n");
    let htmlOutput = [];
    let inParagraph = false;

    for (const line of lines) {
      const trimmed = line.trim();

      // Skip empty lines
      if (!trimmed) {
        if (inParagraph) {
          htmlOutput.push("</p>");
          inParagraph = false;
        }
        continue;
      }

      // Wrap regular text dengan <p>
      if (!inParagraph) {
        htmlOutput.push("<p>");
        inParagraph = true;
      }
      htmlOutput.push(line);
    }
    if (inParagraph) {
      htmlOutput.push("</p>");
    }

    return htmlOutput.join("\n");
  };

  const scrollToBottom = () => {
    chatBox.scrollTop = chatBox.scrollHeight;
  };

  const findFirstString = (value, seen = new Set()) => {
    if (value == null) return null;
    if (typeof value === "string") return value;
    if (typeof value !== "object") return null;
    if (seen.has(value)) return null;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const v of value) {
        const s = findFirstString(v, seen);
        if (s) return s;
      }
    } else {
      for (const k of Object.keys(value)) {
        const s = findFirstString(value[k], seen);
        if (s) return s;
      }
    }
    return null;
  };

  const extractResultText = (result) => {
    if (result == null) return null;
    if (typeof result === "string") return result;
    if (result.outputText && typeof result.outputText === "string")
      return result.outputText;
    if (result.text && typeof result.text === "string") return result.text;
    if (result.content && typeof result.content === "string")
      return result.content;
    const first = findFirstString(result);
    if (first) return first;
    try {
      const json = JSON.stringify(result);
      return json.length > 1000 ? json.slice(0, 1000) + "… (truncated)" : json;
    } catch {
      return null;
    }
  };

  const makeThinking = () => {
    const el = createMessageEl("bot", "Thinking");
    const dots = document.createElement("span");
    dots.className = "dots";
    dots.textContent = "...";
    el.querySelector(".message-body").appendChild(dots);

    let count = 0;
    const interval = setInterval(() => {
      count = (count + 1) % 4;
      dots.textContent = ".".repeat(count);
    }, 400);

    chatBox.appendChild(el);
    scrollToBottom();
    return { el, interval };
  };

  const replaceThinking = (thinkingEl, text, interval) => {
    clearInterval(interval);
    const body = thinkingEl.querySelector(".message-body");
    body.textContent = text;
    scrollToBottom();
  };

  const showErrorOnThinking = (thinkingEl, interval, msg) => {
    replaceThinking(thinkingEl, msg, interval);
    thinkingEl.classList.add("error");
  };

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const userText = input.value.trim();
    if (!userText) return;

    const userEl = createMessageEl("user", userText);
    chatBox.appendChild(userEl);
    scrollToBottom();

    const { el: thinkingEl, interval } = makeThinking();

    input.disabled = true;
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    try {
      const payload = {
        conversation: [{ role: "user", content: userText }],
      };

      const resp = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!resp.ok) {
        let errText = `Failed to get response from server (status ${resp.status})`;
        try {
          const errJson = await resp.json();
          if (errJson?.error) {
            errText =
              typeof errJson.error === "string"
                ? errJson.error
                : JSON.stringify(errJson.error);
          }
        } catch {}
        showErrorOnThinking(thinkingEl, interval, errText);
        return;
      }

      const data = await resp.json();
      const result = data?.result ?? null;
      const reply = extractResultText(result) ?? "Sorry, no response received.";

      replaceThinking(thinkingEl, reply, interval);
    } catch (err) {
      const msg = err?.message
        ? `Network error: ${err.message}`
        : "Network error";
      showErrorOnThinking(thinkingEl, interval, msg);
    } finally {
      input.disabled = false;
      if (submitBtn) submitBtn.disabled = false;
      input.value = "";
      input.focus();
    }
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
})();
