/* src/i18n/dict/en.ts
 * 画面の固定の文言（英語）。日本語の辞書（ja.ts）と同じ形（Dict 型）。足りない項目は型エラーになる。
 */
import type { Dict } from './ja';

export const en: Dict = {
  langSwitch: {
    label: '日本語',
    aria: 'Switch to Japanese',
  },
  theme: {
    label: 'Theme',
    toDark: 'Switch to dark mode',
    toLight: 'Switch to light mode',
    light: 'Light',
    dark: 'Dark',
  },
  layout: {
    links: 'Links',
    newFeature: ' (new features)',
    accountSettings: (name: string) => `${name} (account settings)`,
    openMenu: 'Open menu',
    settings: 'Settings',
    debugTime: 'Debug time',
    debugAttend: 'Attendance test (nothing is sent)',
    reset: 'Reset',
    openMore: 'Open more menu',
    moreShowing: (label: string) => `More (showing ${label})`,
  },
  login: {
    title: 'Log in to FMS',
    lead: 'Use your LMS ID and password',
    reloginLead: 'Your LMS login has expired. Please enter your password again.',
    id: 'LMS ID',
    password: 'Password',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    site: 'LMS site',
    server: 'Server:',
    change: 'Change',
    submit: 'Log in',
    submitting: 'Logging in...',
    notStored: 'FMS does not store your password.',
    failed: 'Login failed',
    success: 'Logged in',
    oldEmail: 'An old email address was entered, so it was cleared. Please enter your LMS ID and password.',
  },
};
