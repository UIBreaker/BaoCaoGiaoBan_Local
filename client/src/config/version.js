// Semantic Versioning (SemVer) Configuration
// Automatically synced from root package.json (injected via Vite __APP_VERSION__)
// with fallback to client/package.json.
import clientPkg from '../../package.json';
import { stripVersionPrefix } from '../utils/changelogHelpers';

const rawVersion =
  stripVersionPrefix(typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : clientPkg.version) ||
  '2.0.0';

export const APP_VERSION = rawVersion;
export const APP_VERSION_TAG = `v${rawVersion}`;
export const APP_RELEASE_DATE = 'Tháng 08/2026';
