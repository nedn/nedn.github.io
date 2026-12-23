(() => {
  const buttons = document.querySelectorAll('.share-btn[data-share-url]');
  if (!buttons.length) return;

  const prefersNativeShare =
    typeof navigator.share === 'function' &&
    window.matchMedia &&
    window.matchMedia('(pointer: coarse)').matches;

  let liveRegion = document.getElementById('share-status');
  if (!liveRegion) {
    liveRegion = document.createElement('div');
    liveRegion.id = 'share-status';
    liveRegion.className = 'sr-only';
    liveRegion.setAttribute('role', 'status');
    liveRegion.setAttribute('aria-live', 'polite');
    document.body.appendChild(liveRegion);
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const input = document.createElement('textarea');
    input.value = text;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.opacity = '0';
    input.style.pointerEvents = 'none';
    document.body.appendChild(input);
    input.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } finally {
      document.body.removeChild(input);
    }
    return ok;
  }

  function showCopied(btn, title) {
    const label = btn.querySelector('.share-btn-label');
    const defaultLabel = btn.dataset.defaultLabel || (label ? label.textContent : 'Copy link');
    if (btn._copiedTimer) window.clearTimeout(btn._copiedTimer);
    btn.classList.add('is-copied');
    if (label) label.textContent = 'Copied!';
    liveRegion.textContent = `Link copied for ${title || 'page'}`;
    btn._copiedTimer = window.setTimeout(() => {
      btn.classList.remove('is-copied');
      if (label) label.textContent = defaultLabel;
    }, 1800);
  }

  buttons.forEach((btn) => {
    const label = btn.querySelector('.share-btn-label');
    if (prefersNativeShare && label) {
      label.textContent = 'Share';
    }
    if (label) {
      btn.dataset.defaultLabel = label.textContent;
    }

    btn.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();

      const rawUrl = btn.getAttribute('data-share-url') || window.location.href;
      const url = new URL(rawUrl, window.location.href).href;
      const title = btn.getAttribute('data-share-title') || document.title;

      if (prefersNativeShare) {
        try {
          await navigator.share({ title, url });
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }

      try {
        const copied = await copyText(url);
        if (copied) showCopied(btn, title);
      } catch {
        window.prompt('Copy link:', url);
      }
    });
  });
})();
