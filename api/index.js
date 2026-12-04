import { createApp } from '../server/index.js';

let cachedApp = null;

export default function handler(req, res) {
  if (!cachedApp) {
    cachedApp = createApp().app;
  }
  return cachedApp(req, res);
}
