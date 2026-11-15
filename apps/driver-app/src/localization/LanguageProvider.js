import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { translate } from './messages';

const LanguageContext = createContext(null);
const KEY = 'saheli_driver_language';
export function LanguageProvider({ children }) {
  const [language, setLanguage] = useState('en');
  const [ready, setReady] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const saved = Platform.OS === 'web' ? window.localStorage.getItem(KEY) : await SecureStore.getItemAsync(KEY);
        if (alive) setLanguage(saved === 'ur' ? 'ur' : 'en');
      } catch { /* Storage may be disabled. English remains the default. */ }
      finally { if (alive) setReady(true); }
    })();
    return () => { alive = false; };
  }, []);
  const selectLanguage = (next) => {
    if (!['en', 'ur'].includes(next)) return;
    setLanguage(next);
    queue.current = queue.current.catch(() => {}).then(async () => {
      try {
        if (Platform.OS === 'web') window.localStorage.setItem(KEY, next);
        else await SecureStore.setItemAsync(KEY, next);
        setSaveError(false);
      } catch { setSaveError(true); }
    });
  };
  return <LanguageContext.Provider value={{ language, ready, saveError, selectLanguage, rtl: language === 'ur', t: (key) => translate(language, key) }}>{children}</LanguageContext.Provider>;
}
export const useLanguage = () => useContext(LanguageContext);
