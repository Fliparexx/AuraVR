const storageKey = 'auravr-vio-pairing';
const fragmentPrefix = '#vio=';
const pairingPattern = /^([a-f0-9]{64})\.([a-f0-9]{64})$/;

export function readVioPairing(browser = window) {
  const { hash, origin, pathname, protocol, search } = browser.location;
  const fromQr = hash.startsWith(fragmentPrefix);
  if (fromQr) {
    try { browser.history.replaceState(browser.history.state, '', origin + pathname + search); } catch {}
  }
  if (protocol !== 'https:') return null;

  let pair = fromQr ? pairingPattern.exec(hash.slice(fragmentPrefix.length)) : null;
  try {
    if (pair) browser.sessionStorage.setItem(storageKey, pair[0]);
    else pair = pairingPattern.exec(browser.sessionStorage.getItem(storageKey) || '');
  } catch {}
  if (!pair) return null;

  const [, key, pin] = pair;
  const params = new URLSearchParams({ server: origin, key, pin });
  return {
    key,
    androidLink: `intent://connect?${params}#Intent;scheme=auravr;package=com.auravr.vio;end`,
    viewerLink: `${origin}/${fragmentPrefix}${pair[0]}`
  };
}
