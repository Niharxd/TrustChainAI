import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'

type Theme = 'light' | 'dark'

function getStoredTheme(): Theme {
  const saved = window.localStorage.getItem('trustchain-theme')
  return saved === 'light' || saved === 'dark' ? saved : 'dark'
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(getStoredTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem('trustchain-theme', theme)
  }, [theme])

  return (
    <button
      className="icon-button"
      type="button"
      aria-pressed={theme === 'light'}
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
    >
      {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  )
}
