import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __filenameDir = path.dirname(__filename);

// load .env from this file directory (ensures correct path when starting from outside)
dotenv.config({ path: path.join(__filenameDir, ".env") });

// validasi API key
if (!process.env.GEMINI_API_KEY) {
  console.error("GEMINI_API_KEY belum diset. Periksa file .env");
  process.exit(1);
}

const app = express();
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const GEMINI_MODEL = "gemini-2.5-flash";

// Helper function to clean text by removing asterisks
const cleanText = (text) => text.replace(/\*/g, "");

app.use(express.json());
app.use(cors());
app.use(express.static(path.join(__filenameDir, "public")));

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => console.log(`Server ready on http://localhost:${PORT}`));

app.post("/api/chat", async (req, res) => {
  const { conversation } = req.body;

  try {
    if (!Array.isArray(conversation)) {
      throw new Error("Message must be an array");
    }

    const messages = conversation.map(({ role, content, text: txt }) => {
      const messageText = content ?? txt;
      if (!messageText) {
        throw new Error("Each message must have a 'content' or 'text' field");
      }
      return {
        role,
        parts: [{ text: messageText }],
      };
    });

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: messages,
      config: {
        temperature: 0.9,
        systemInstruction: "Jawab dalam bahasa Indonesia.",
      },
    });

    // helper: consider common body paths, prefer longest non-header string
    const isHeaderLike = (s) => {
      if (typeof s !== "string") return false;
      const t = s.trim();
      if (/\balt-svc\b/i.test(t)) return true;
      if (/\bh3=/.test(t) || /\bh2=/.test(t)) return true;
      if (/:\\d+/.test(t) || /\bma=\\d+\\b/.test(t)) return true;
      if (/^[A-Za-z0-9\\-]+=/.test(t)) return true;
      return false;
    };

    const collectStrings = (value, seen = new Set(), out = []) => {
      if (value == null) return out;
      if (typeof value === "string") {
        if (!isHeaderLike(value)) out.push(value.trim());
        return out;
      }
      if (typeof value !== "object") return out;
      if (seen.has(value)) return out;
      seen.add(value);
      if (Array.isArray(value)) {
        for (const v of value) collectStrings(v, seen, out);
      } else {
        for (const k of Object.keys(value)) collectStrings(value[k], seen, out);
      }
      return out;
    };

    // preferred quick paths for Gemini-like SDK responses
    const tryPaths = (obj) => {
      const pick = (o, path) => {
        try {
          return path.split(".").reduce((cur, p) => {
            const m = p.match(/(\\w+)\\[(\\d+)\\]/);
            if (m) return cur?.[m[1]]?.[Number(m[2])];
            return cur?.[p];
          }, obj);
        } catch {
          return undefined;
        }
      };
      const paths = [
        "candidates[0].content",
        "candidates[0].message.content",
        "output[0].content",
        "message.content",
        "messages[0].content",
        "text",
        "content",
        "outputText",
      ];
      for (const p of paths) {
        const v = pick(obj, p);
        if (typeof v === "string" && !isHeaderLike(v))
          return cleanText(v.trim());
        if (Array.isArray(v)) {
          const s = v.find((x) => typeof x === "string" && !isHeaderLike(x));
          if (s) return cleanText(s.trim());
        }
      }
      return null;
    };

    const quick = tryPaths(response);
    if (quick) return res.status(200).json({ result: cleanText(quick) });

    // fallback: collect all non-header strings and pick longest (most likely reply)
    const all = collectStrings(response);
    if (all.length > 0) {
      all.sort((a, b) => b.length - a.length);
      return res.status(200).json({ result: all[0] });
    }

    // last resort: don't return header-like string; return friendly error
    console.error(
      "No valid text found in model response; response preview:",
      JSON.stringify(response).slice(0, 1000),
    );
    return res.status(500).json({
      error: "No valid model text found. Check server logs for raw response.",
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
