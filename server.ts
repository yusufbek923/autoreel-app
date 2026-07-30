import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '10mb' }));

// Initialize Gemini Client
const getGeminiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn('GEMINI_API_KEY environment variable is not set. Gemini API calls will run in fallback/mock mode.');
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
};

// Curated HD stock videos library (9:16 vertical & looping) for seamless visual rendering
const FALLBACK_STOCK_VIDEOS: Record<string, string[]> = {
  rome: [
    'https://assets.mixkit.co/videos/preview/mixkit-colosseum-in-rome-41224-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-statue-in-a-museum-41221-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-roman-ruins-and-columns-41220-large.mp4',
  ],
  space: [
    'https://assets.mixkit.co/videos/preview/mixkit-stars-and-a-galaxy-in-the-sky-41584-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-flying-through-a-starry-galaxy-41585-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-planet-earth-in-space-41582-large.mp4',
  ],
  tech: [
    'https://assets.mixkit.co/videos/preview/mixkit-hands-holding-a-smartphone-with-a-green-screen-41544-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-digital-animation-of-screens-41539-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-motherboard-and-cpu-chip-41542-large.mp4',
  ],
  nature: [
    'https://assets.mixkit.co/videos/preview/mixkit-sun-shining-through-forest-trees-41548-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-waves-crashing-on-a-beach-41551-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-aerial-view-of-a-forest-41546-large.mp4',
  ],
  finance: [
    'https://assets.mixkit.co/videos/preview/mixkit-gold-coins-falling-41570-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-stock-market-data-on-a-screen-41572-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-counting-us-dollar-bills-41568-large.mp4',
  ],
  abstract: [
    'https://assets.mixkit.co/videos/preview/mixkit-abstract-glowing-neon-lines-41578-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-purple-and-blue-neon-tunnel-41575-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-fluid-abstract-motion-41579-large.mp4',
  ]
};

// Helper function to search Pexels API
async function searchPexelsVideos(query: string): Promise<string[]> {
  const pexelsKey = process.env.PEXELS_API_KEY;
  if (!pexelsKey) {
    return selectFallbackVideos(query);
  }

  try {
    const res = await fetch(`https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&orientation=portrait&per_page=5`, {
      headers: { Authorization: pexelsKey }
    });
    if (!res.ok) throw new Error(`Pexels API HTTP ${res.status}`);
    const data = await res.json();
    if (data.videos && data.videos.length > 0) {
      const urls: string[] = [];
      for (const v of data.videos) {
        const file = v.video_files.find((f: any) => f.width && f.height && f.height > f.width && f.link) || v.video_files[0];
        if (file && file.link) urls.push(file.link);
      }
      if (urls.length > 0) return urls;
    }
  } catch (err) {
    console.warn(`Pexels search failed for "${query}":`, err);
  }

  return selectFallbackVideos(query);
}

function selectFallbackVideos(query: string): string[] {
  const q = query.toLowerCase();
  if (q.includes('rome') || q.includes('gladiator') || q.includes('history') || q.includes('statue') || q.includes('ancient')) {
    return FALLBACK_STOCK_VIDEOS.rome;
  }
  if (q.includes('space') || q.includes('hole') || q.includes('star') || q.includes('planet') || q.includes('galaxy') || q.includes('universe')) {
    return FALLBACK_STOCK_VIDEOS.space;
  }
  if (q.includes('tech') || q.includes('ai') || q.includes('code') || q.includes('computer') || q.includes('data')) {
    return FALLBACK_STOCK_VIDEOS.tech;
  }
  if (q.includes('money') || q.includes('wealth') || q.includes('cash') || q.includes('finance') || q.includes('crypto')) {
    return FALLBACK_STOCK_VIDEOS.finance;
  }
  if (q.includes('nature') || q.includes('forest') || q.includes('ocean') || q.includes('tree') || q.includes('water')) {
    return FALLBACK_STOCK_VIDEOS.nature;
  }
  return FALLBACK_STOCK_VIDEOS.abstract;
}

// Helper to generate SRT string from scenes
function generateSRT(scenes: any[]): string {
  let srt = '';
  let counter = 1;

  for (const scene of scenes) {
    const startSec = scene.startTime;
    const endSec = scene.startTime + scene.duration;

    const formatTime = (totalSec: number) => {
      const hrs = Math.floor(totalSec / 3600);
      const mins = Math.floor((totalSec % 3600) / 60);
      const secs = Math.floor(totalSec % 60);
      const millis = Math.floor((totalSec % 1) * 1000);
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
    };

    srt += `${counter}\n`;
    srt += `${formatTime(startSec)} --> ${formatTime(endSec)}\n`;
    srt += `${scene.narration}\n\n`;
    counter++;
  }

  return srt;
}

// API Routes
app.post('/api/generate-script', async (req, res) => {
  try {
    const { topic, platform = 'tiktok', duration = '30s', tone = 'Energetic' } = req.body;

    if (!topic || typeof topic !== 'string') {
      return res.status(400).json({ error: 'Topic is required' });
    }

    const ai = getGeminiClient();

    if (!ai) {
      // Fallback response if GEMINI_API_KEY is not set
      const targetDurationSec = parseInt(duration) || 30;
      const sceneCount = Math.max(3, Math.floor(targetDurationSec / 6));
      const sceneDuration = targetDurationSec / sceneCount;

      const mockScenes = Array.from({ length: sceneCount }).map((_, i) => ({
        id: i + 1,
        startTime: +(i * sceneDuration).toFixed(1),
        duration: +sceneDuration.toFixed(1),
        narration: `Fact ${i + 1}: ${topic} is full of fascinating secrets that most people never realize!`,
        visualCue: `Cinematic high quality shot related to ${topic}, scene ${i + 1}`,
        pexelsQuery: topic,
        textOverlay: `FACT #${i + 1}`,
      }));

      const fullScript = mockScenes.map(s => s.narration).join(' ');

      return res.json({
        title: `Unbelievable ${topic} Secrets!`,
        hook: `You won't believe these facts about ${topic}!`,
        fullScript,
        scenes: mockScenes,
        bgMusicKeywords: 'energetic synth beat',
        srtSubtitles: generateSRT(mockScenes),
      });
    }

    const prompt = `You are a viral YouTube Shorts, TikTok, and Instagram Reels content director.
Generate a high-retention, engaging short video script about the topic: "${topic}".
Target Platform: ${platform}
Target Duration: ${duration}
Tone: ${tone}

Return ONLY a raw JSON object matching this structure:
{
  "title": "Short Catchy Video Title",
  "hook": "First 3-second viral text hook",
  "fullScript": "The full voiceover script text",
  "scenes": [
    {
      "id": 1,
      "startTime": 0.0,
      "duration": 5.0,
      "narration": "First spoken line...",
      "visualCue": "Detailed description of vertical visual background",
      "pexelsQuery": "3 word stock video query",
      "textOverlay": "SHORT BOLD OVERLAY TEXT"
    }
  ],
  "bgMusicKeywords": "epic cinematic orchestral beat"
}`;

    const response = await ai.models.generateContent({
      model: 'gemini-3.6-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.7,
      },
    });

    const responseText = response.text || '';
    let parsedData: any;

    try {
      parsedData = JSON.parse(responseText);
    } catch (e) {
      // Stripping potential markdown formatting if returned
      const cleanJson = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
      parsedData = JSON.parse(cleanJson);
    }

    if (!parsedData.scenes || !Array.isArray(parsedData.scenes)) {
      throw new Error('Invalid JSON format returned by AI model');
    }

    // Attach calculated timing and SRT
    let currentTime = 0;
    parsedData.scenes = parsedData.scenes.map((scene: any, idx: number) => {
      const sceneDur = parseFloat(scene.duration) || 5.0;
      const startTime = +currentTime.toFixed(1);
      currentTime += sceneDur;
      return {
        ...scene,
        id: idx + 1,
        startTime,
        duration: +sceneDur.toFixed(1),
        pexelsQuery: scene.pexelsQuery || topic,
      };
    });

    parsedData.srtSubtitles = generateSRT(parsedData.scenes);

    return res.json(parsedData);
  } catch (error: any) {
    console.error('Script generation error:', error);
    res.status(500).json({ error: error.message || 'Failed to generate script' });
  }
});

// Voice synthesis API endpoint
app.post('/api/synthesize-voice', async (req, res) => {
  try {
    const { text, voice = 'kore' } = req.body;

    if (!text) {
      return res.status(400).json({ error: 'Text parameter required' });
    }

    const ai = getGeminiClient();

    if (ai) {
      try {
        const voiceNameMap: Record<string, string> = {
          kore: 'Kore',
          puck: 'Puck',
          fenrir: 'Fenrir',
          zephyr: 'Zephyr',
          charon: 'Charon',
        };

        const selectedVoice = voiceNameMap[voice.toLowerCase()] || 'Kore';

        const ttsResponse = await ai.models.generateContent({
          model: 'gemini-3.1-flash-tts-preview',
          contents: [{ parts: [{ text: `Say with natural engaging short video voiceover enthusiasm: ${text}` }] }],
          config: {
            responseModalities: ['AUDIO' as any],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: selectedVoice },
              },
            },
          },
        });

        const base64Audio = ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

        if (base64Audio) {
          return res.json({
            audioBase64: `data:audio/pcm;base64,${base64Audio}`,
            mimeType: 'audio/pcm',
            voice: selectedVoice,
          });
        }
      } catch (ttsErr) {
        console.warn('Gemini TTS preview failed, returning synthetic audio signal response:', ttsErr);
      }
    }

    return res.json({
      audioBase64: null,
      synthetic: true,
      text,
      voice,
    });
  } catch (err: any) {
    console.error('Voice synthesis error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Fetch Visual Stock Videos API Endpoint
app.post('/api/fetch-visuals', async (req, res) => {
  try {
    const { scenes } = req.body;

    if (!scenes || !Array.isArray(scenes)) {
      return res.status(400).json({ error: 'Scenes array required' });
    }

    const updatedScenes = await Promise.all(
      scenes.map(async (scene: any) => {
        const query = scene.pexelsQuery || scene.visualCue || 'abstract background';
        const videoUrls = await searchPexelsVideos(query);
        const selectedVideo = videoUrls[Math.floor(Math.random() * videoUrls.length)] || videoUrls[0];
        return {
          ...scene,
          videoUrl: selectedVideo,
          fallbackThumbnail: videoUrls[0],
        };
      })
    );

    return res.json({ scenes: updatedScenes });
  } catch (err: any) {
    console.error('Fetch visuals error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Full Backend Source Code endpoint for the user's reference & export modal
app.get('/api/backend-code', (req, res) => {
  const code = `
// =========================================================================
// AutoReel AI - Node.js Express Backend Architecture (Part 2)
// =========================================================================
// Dependencies needed:
// npm install express @google/genai dotenv fluent-ffmpeg pexels

const express = require('express');
const { GoogleGenAI } = require('@google/genai');
const ffmpeg = require('fluent-ffmpeg');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const app = express();
app.use(express.json());

// Initialize Google Gemini Client (Make sure GEMINI_API_KEY is in .env)
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// -------------------------------------------------------------------------
// 1. Script Expansion Engine (Gemini 3.6 Flash)
// -------------------------------------------------------------------------
app.post('/api/generate-script', async (req, res) => {
  try {
    const { topic, platform = 'tiktok', duration = '30s' } = req.body;
    
    const prompt = \`Act as a viral short-form video director. Expand topic "\${topic}" for \${platform} (\${duration}).
    Return JSON:
    {
      "title": "Title",
      "hook": "3s Hook",
      "fullScript": "Full voiceover",
      "scenes": [
        { "id": 1, "duration": 5.0, "narration": "Line...", "visualCue": "Description", "pexelsQuery": "Keywords", "textOverlay": "Text" }
      ]
    }\`;

    const response = await ai.models.generateContent({
      model: 'gemini-3.6-flash',
      contents: prompt,
      config: { responseMimeType: 'application/json' }
    });

    const scriptData = JSON.parse(response.text);
    res.json(scriptData);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------------------
// 2. TTS Voice Synthesizer (Gemini TTS / Google TTS / ElevenLabs)
// -------------------------------------------------------------------------
app.post('/api/synthesize-voice', async (req, res) => {
  try {
    const { text, voice = 'Kore' } = req.body;

    const ttsResponse = await ai.models.generateContent({
      model: 'gemini-3.1-flash-tts-preview',
      contents: [{ parts: [{ text }] }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } }
      }
    });

    const audioBase64 = ttsResponse.candidates[0].content.parts[0].inlineData.data;
    res.json({ audioBase64: \`data:audio/pcm;base64,\${audioBase64}\` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------------------
// 3. Stock Video Fetcher (Pexels API)
// -------------------------------------------------------------------------
app.post('/api/fetch-visuals', async (req, res) => {
  try {
    const { query } = req.body;
    const pexelsKey = process.env.PEXELS_API_KEY;

    const response = await fetch(\`https://api.pexels.com/videos/search?query=\${encodeURIComponent(query)}&orientation=portrait&per_page=3\`, {
      headers: { Authorization: pexelsKey }
    });

    const data = await response.json();
    const videoUrl = data.videos[0].video_files.find(f => f.height > f.width)?.link;
    res.json({ videoUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------------------------
// 4. FFmpeg Video Stitcher & Subtitle Burner
// -------------------------------------------------------------------------
// Command logic: Merges video clips, overlays audio voiceover, burns SRT subtitles in 9:16 vertical format
function renderMontageWithFFmpeg(videoFiles, audioFile, srtFile, outputFile) {
  return new Promise((resolve, reject) => {
    // FFmpeg command string equivalent:
    // ffmpeg -i input1.mp4 -i voiceover.mp3 -vf "subtitles=sub.srt:force_style='FontName=Impact,FontSize=24,PrimaryColour=&H00FFFF&',scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920" -c:v libx264 -c:a aac output.mp4
    
    let command = ffmpeg();
    videoFiles.forEach(file => command.input(file));
    command.input(audioFile);

    command
      .complexFilter([
        \`subtitles=\${srtFile}:force_style='FontName=Arial,FontSize=20,PrimaryColour=&H00FFFF&,Alignment=2'\`,
        \`scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920\`
      ])
      .outputOptions(['-c:v libx264', '-preset fast', '-crf 22', '-c:a aac', '-shortest'])
      .output(outputFile)
      .on('end', () => resolve(outputFile))
      .on('error', (err) => reject(err))
      .run();
  });
}

app.listen(3000, () => console.log('AutoReel AI Backend listening on port 3000'));
  `;
  res.setHeader('Content-Type', 'text/plain');
  res.send(code);
});

// Setup Vite Development Server or Static Serving
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AutoReel AI Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
