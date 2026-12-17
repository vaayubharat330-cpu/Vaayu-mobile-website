import React, { useEffect } from 'react';

// The page logic is in legacy.js; it starts once this markup is on screen.
export default function DriverRegistration() {
  useEffect(() => { import('./legacy.js'); }, []);
  return (
    <>
<header className="bar"><span className="logo">Vaayu</span>
<select id="lang" aria-label="Language"><option value="en">English</option><option value="hi">हिन्दी</option><option value="te">తెలుగు</option></select>
<button id="mute" className="ghost" type="button"></button></header>
<main id="app"></main>
    </>
  );
}
