import { registerRootComponent } from 'expo';
import { File, Paths } from 'expo-file-system';
import { createElement, useEffect, useState, type ComponentType } from 'react';
import { AppRegistry, I18nManager } from 'react-native';

import { currentLanguage, isLanguage, languageOf, setLanguage, type LanguageChoice } from '../src/lib/i18n';
import { readTexts } from './src/languages';

/** The language before any other code loads: some texts are read as modules load. */
function chosenLanguage(): LanguageChoice {
  try {
    const file = new File(Paths.document, 'settings.json');
    if (file.exists) {
      const value: unknown = JSON.parse(file.textSync()).language;
      return isLanguage(value) ? value : 'auto';
    }
  } catch {
    /* as the system has it */
  }
  return 'auto';
}
const language = chosenLanguage();
setLanguage(language === 'auto' ? languageOf(I18nManager.getConstants().localeIdentifier) : language);
readTexts(currentLanguage());

const { restoreSettings } = require('./src/stores/settings') as typeof import('./src/stores/settings');

/** Settings first: the accent colour goes into every screen's styles as those are made. */
let booted: Promise<void> | null = null;
const boot = (): Promise<void> =>
  (booted ??= restoreSettings().then(() => {
    // From here on, the app's requests pass the switches in Settings → Network & privacy.
    (require('./src/netGate') as typeof import('./src/netGate')).installNetGate();
  }));

function Boot() {
  const [App, setApp] = useState<ComponentType | null>(null);
  useEffect(() => {
    void boot().then(() => {
      (require('./src/pressFix') as typeof import('./src/pressFix')).installPressFix();
      setApp(() => require('./App').default);
    });
  }, []);
  return App ? createElement(App) : null;
}

/** After the last question from outside, for as long as somebody may look on. */
const AWAKE_MS = 60_000;

/**
 * Asked for something from a car or the widget (src/asks.ts): Android starts this, also with the app closed, and
 * while it lasts the timers run, which otherwise stand still without a screen.
 */
AppRegistry.registerHeadlessTask('SongstaAsks', () => async () => {
  await boot();
  const { startApp } = require('./src/start') as typeof import('./src/start');
  const { lastAsked } = require('./src/asks') as typeof import('./src/asks');
  startApp();
  const since = Date.now();
  for (;;) {
    const left = Math.max(since, lastAsked()) + AWAKE_MS - Date.now();
    if (left <= 0) return;
    await new Promise((resolve) => setTimeout(resolve, left));
  }
});

// registerRootComponent calls AppRegistry.registerComponent('main', () => Boot);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(Boot);
