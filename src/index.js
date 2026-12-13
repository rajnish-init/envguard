// Public API. Everything else under src/ is internal and may change.
export { scanWorkingTree, scanStaged, scanHistory, scanPush } from './scanner.js';
export { scanLine, scanText, riskyFile, redact, RULES } from './rules.js';
export { loadConfig, parseConfig } from './config.js';
export { fingerprint } from './baseline.js';
export { formatJson, formatSarif, formatText } from './format.js';
