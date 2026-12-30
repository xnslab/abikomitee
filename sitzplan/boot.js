
(() => {
  const start = () => { const s = document.createElement('script'); s.src = 'app.js'; document.body.append(s); };
  if (new URLSearchParams(location.search).has('embed')) { // aussehen von abiApp
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const thema = () => { let t = null; try { t = localStorage.getItem('abi-theme'); } catch {} document.documentElement.dataset.theme = t || (mq.matches ? 'dark' : 'light'); };
    thema(); mq.addEventListener('change', thema); window.addEventListener('storage', thema); document.documentElement.classList.add('embed');
  }
  if (!new URLSearchParams(location.search).has('embed') || window.parent === window) return start();
  window.addEventListener('message', function init(e) {
    if (e.source !== window.parent || e.data?.type !== 'abi-init') return;
    window.removeEventListener('message', init); window.ABI = e.data; start();
  });
  window.parent.postMessage({ type: 'abi-ready' }, '*');
})();
