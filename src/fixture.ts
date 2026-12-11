// Deliberately local. The preview has no network-backed browser until its
// egress boundary can be tested independently of Electron's renderer sandbox.
export const fixtureUrl = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
  <title>GoldenBoy · 浏览器测试页</title>
  <style>
    :root{color-scheme:light dark;font:16px/1.7 system-ui,sans-serif;background:#fffcf6;color:#232019}
    body{max-width:620px;margin:9vh auto;padding:0 24px} h1{font-size:clamp(22px,4vw,36px);line-height:1.2}
    p{color:#625b4e} details{border:1px solid #a48d61;border-radius:12px;padding:12px 16px}
    summary{cursor:pointer;font-weight:650} summary:focus-visible{outline:2px solid #76531e}
    @media(prefers-color-scheme:dark){:root{background:#22201b;color:#f5f0e7}p{color:#b9afa0}summary:focus-visible{outline-color:#e5c47f}}
  </style>
</head>
<body>
  <p>GOLDENBOY · BROWSER FIXTURE</p>
  <h1>工作区浏览器已打开</h1>
  <p>这是随应用提供的离线测试页。当前页面在独立的 Chromium 会话中运行。</p>
  <details><summary>展开测试信息</summary><p>你可以操作页面，再用上方的「保存截图」把当前视图保存到这个工作区。</p></details>
</body>
</html>`)}`
