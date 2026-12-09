export const shoppingSite = 'google-shopping';
export const shoppingOrigin = 'google_shopping';
export const shoppingTrace = 'shopping-v1';
export const shoppingCodes = ['unsafe_destination', 'unauthorized', 'duplicate', 'different_volume', 'unconfirmed_total', 'unconfirmed_packaging'];
const channels = new Set([shoppingSite, 'maps', 'google']);

/** @param {unknown} raw @param {unknown} store */
export function isShoppingMerchantLink(raw, store) {
  if (typeof raw !== 'string' || typeof store !== 'string' || channels.has(store) ||
      !/^[a-z][a-z0-9.-]*\.[a-z]{2,}$/.test(store) || raw.length > 2000) return false;
  const match = /^https:\/\/([a-z0-9.-]+)(\/[a-zA-Z0-9._~/-]+)$/.exec(raw);
  if (!match || match[2].startsWith('//') || match[2].split('/').some(part => part === '.' || part === '..') ||
      /(?:^|\/)(?:cart|carrinho|checkout|login|logout|conta|account|signin|jms|gz|add|comprar|buy)(?:[./_-]|$)/i.test(match[2])) return false;
  return match[1] === store || match[1].endsWith('.' + store);
}
