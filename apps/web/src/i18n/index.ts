import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './en'
import ru from './ru'

const saved = (() => {
  try {
    return localStorage.getItem('lang')
  } catch {
    return null
  }
})()

void i18n.use(initReactI18next).init({
  resources: { ru: { translation: ru }, en: { translation: en } },
  lng: saved ?? (navigator.language.startsWith('ru') ? 'ru' : 'en'),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
})

export function setLanguage(lng: 'ru' | 'en') {
  void i18n.changeLanguage(lng)
  try {
    localStorage.setItem('lang', lng)
  } catch {
    // В приватном режиме хранилище может быть недоступно. Тогда выбор не сохранится.
  }
}

export default i18n
