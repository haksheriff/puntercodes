import { createWorker } from 'tesseract.js';
import os from 'node:os';
import { recognizeBookingCodes } from './codeRecognizer.js';

let workerPromise = null;

async function getOcrWorker() {
  if (!workerPromise) {
    workerPromise = createWorker('eng', 1, {
      cachePath: os.tmpdir()
    });
  }
  return workerPromise;
}

export async function terminateOcrWorker() {
  if (workerPromise) {
    const worker = await workerPromise;
    workerPromise = null;
    await worker.terminate();
  }
}

export async function extractTextFromImageBuffer(buffer) {
  const worker = await getOcrWorker();
  const { data } = await worker.recognize(buffer);
  return (data?.text || '').trim();
}

export async function extractTextFromImageUrl(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
      }
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch image (${res.status})`);
    }
    const arrayBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    return await extractTextFromImageBuffer(buf);
  } finally {
    clearTimeout(timer);
  }
}

export async function recognizeCodesFromImageBuffer(buffer, options = {}) {
  const ocrText = await extractTextFromImageBuffer(buffer);
  const codes = recognizeBookingCodes(ocrText, {
    defaultBookmaker: options.defaultBookmaker || 'General',
    isScreenshot: true
  });
  return { ocrText, codes };
}

export async function recognizeCodesFromImageUrl(url, options = {}) {
  const ocrText = await extractTextFromImageUrl(url);
  const codes = recognizeBookingCodes(ocrText, {
    defaultBookmaker: options.defaultBookmaker || 'General',
    isScreenshot: true
  });
  return { ocrText, codes };
}
