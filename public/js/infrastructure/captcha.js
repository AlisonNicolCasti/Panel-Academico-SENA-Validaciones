const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading;

function loadScript() {
  if (window.turnstile) return Promise.resolve();
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = SCRIPT;
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        loading = undefined;
        reject(new Error("No se pudo cargar la verificación CAPTCHA. Intenta de nuevo."));
      };
      document.head.append(script);
    });
  }
  return loading;
}

export async function mountCaptcha(container, siteKey, action) {
  if (!siteKey) return null;
  await loadScript();
  if (!container.isConnected) return null;
  const widget = window.turnstile.render(container, {
    sitekey: siteKey,
    action,
    language: "es",
    "response-field": false,
  });
  return {
    response: () => window.turnstile.getResponse(widget),
    reset: () => window.turnstile.reset(widget),
    remove: () => window.turnstile.remove(widget),
  };
}
