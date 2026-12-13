export function localeFor(requested, available) {
  const code = (requested || '').replaceAll('_', '-').toLowerCase();
  const base = code.split('-')[0];
  if (base === 'zh' && code.includes('-hans')) return 'zh-Hans';
  if (base === 'zh') return /-(hant|tw|hk|mo)(-|$)/.test(code) ? 'zh-Hant' : 'zh-Hans';
  if (base === 'pt') return 'pt-BR';
  return Object.hasOwn(available, base) ? base : 'en';
}

let messages = {};
export function tr(text) {
  const key = text.trim().replace(/\s+/g, ' ');
  if (!Object.hasOwn(messages, key)) return text;
  return text.replace(text.trim(), () => messages[key]);
}

async function catalog(file) {
  const response = await fetch(new URL('./i18n/' + file + '.json', import.meta.url));
  if (!response.ok) throw Error('AuraVR locale ' + response.status);
  return response.json();
}

export async function localize() {
  const selector = document.getElementById('uiLanguage');
  const fixed = new URLSearchParams(location.search).get('lang');
  let saved;
  try { saved = localStorage.getItem('auravr.language'); } catch {}
  try {
    const languages = await catalog('languages');
    const code = localeFor(fixed || new URLSearchParams(location.search).get('language') || saved || navigator.language, languages);
    messages = await catalog(code);
    globalThis.auravrTranslate = tr;
    document.documentElement.lang = code;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!['SCRIPT','STYLE'].includes(node.parentElement.tagName) && node.data.trim())
        node.data = tr(node.data);
    }
    for (const el of document.querySelectorAll('[aria-label],[title],[placeholder]')) {
      for (const attr of ['aria-label','title','placeholder'])
        if (el.hasAttribute(attr)) el.setAttribute(attr, tr(el.getAttribute(attr)));
    }
    if (selector && !fixed) {
      for (const [id, name] of Object.entries(languages)) selector.add(new Option(name,id));
      selector.value = code;
      selector.hidden = false;
      selector.onchange = () => {
        try {
          localStorage.setItem('auravr.language', selector.value);
          const next = new URL(location.href);
          if (next.searchParams.has('language')) {
            next.searchParams.delete('language');
            location.replace(next.href);
          } else location.reload();
        } catch {
          const url = new URL(location.href);
          url.searchParams.set('language',selector.value);
          location.replace(url);
        }
      };
    }
  } catch (e) { console.warn('AuraVR i18n',e); }
}
