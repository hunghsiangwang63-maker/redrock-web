import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { installDomTranslateGuard } from './utils/domTranslateGuard.js'

installDomTranslateGuard()

// 測試環境（staging）build 才有：頁面最上方固定一條橘色提示，避免把測試站當成正式站（正式 build 不設 VITE_ENV_LABEL＝不顯示）
if (import.meta.env.VITE_ENV_LABEL) {
  const bar = document.createElement('div');
  bar.textContent = `⚠ ${import.meta.env.VITE_ENV_LABEL}（測試環境，資料皆為假資料）`;
  bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#E8590C;color:#fff;font-size:11px;line-height:16px;text-align:center;pointer-events:none;padding:1px 0';
  document.body.appendChild(bar);
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
