const configuredOrigin = String(import.meta.env.VITE_PUBLIC_APP_URL || '').trim().replace(/\/$/, '');

export const publicAppOrigin = configuredOrigin
  || (import.meta.env.PROD ? 'https://www.musaagenda.com.br' : window.location.origin);

export const publicAppHost = publicAppOrigin.replace(/^https?:\/\//, '');

export const buildPublicUrl = (path = '') => {
  const normalizedPath = String(path).replace(/^\/+/, '');
  return normalizedPath ? `${publicAppOrigin}/${normalizedPath}` : publicAppOrigin;
};
