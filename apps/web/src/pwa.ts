// Registration is optional: the game and its IndexedDB saves also work in a normal tab.
if (import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator) {
  const script = new URL(import.meta.env.BASE_URL + 'sw.js', document.baseURI)
  const register = () => {
    void navigator.serviceWorker.register(script, { updateViaCache: 'none' }).catch((error: unknown) => {
      console.warn('オフライン起動の準備ができませんでした。', error)
    })
  }
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}
