import { useEffect, useState } from 'react'
import { applyThemeClass, getStoredTheme, setStoredTheme, type ThemePreference } from '../lib/theme'

export function useTheme() {
  const [theme, setTheme] = useState<ThemePreference>(() => getStoredTheme() ?? 'light')

  useEffect(() => {
    applyThemeClass(theme)
    setStoredTheme(theme)
  }, [theme])

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))

  return { theme, setTheme, toggleTheme }
}
