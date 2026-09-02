const noop = () => {};

const silentConsole = Object.freeze({
  log: noop,
  info: noop,
  warn: noop,
  error: noop,
  group: noop,
  groupCollapsed: noop,
  groupEnd: noop,
  debug: noop,
});

// Diagnósticos detalhados podem conter IDs e estruturas internas. Eles ficam
// desligados por padrão e só são habilitados deliberadamente em ambiente local.
export const debugConsole = import.meta.env.DEV
  && import.meta.env.VITE_ENABLE_DEBUG_LOGS === 'true'
  ? globalThis.console
  : silentConsole;
