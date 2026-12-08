import LexerInterface from './components/LexerInterface';
import About from './components/About';
import CoverPage from './components/CoverPage';
import { useState, useEffect } from 'react';
import './App.css';

function App() {
  const [currentView, setCurrentView] = useState('LexerInterface');
  const [theme, setTheme] = useState('dark');
  const [showCover, setShowCover] = useState(true);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  function enableLightMode() {
    setTheme('light');
  }

  function enableDarkMode() {
    setTheme('dark');
  }

  return (
    <>
      {currentView === 'LexerInterface'
        ? <LexerInterface
            setLightMode={enableLightMode}
            setDarkMode={enableDarkMode}
            onAbout={() => setCurrentView('about')}
          />
        : <About onBack={() => setCurrentView('LexerInterface')} />}

      {showCover && <CoverPage onFinish={() => setShowCover(false)} />}
    </>
  );
}

export default App;