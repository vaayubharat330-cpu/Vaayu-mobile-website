import React, { useEffect } from 'react';

// The page logic is in legacy.js; it starts once this markup is on screen.
export default function LegalConsole() {
  useEffect(() => { import('./legacy.js'); }, []);
  return (
    <>
<header className="bar"><span className="logo">Vaayu</span><span className="sub">Legal team · driver verification</span><span id="who" className="who"></span><button id="signout" className="ghost" hidden>Sign out</button></header>
<main id="app"></main>
    </>
  );
}
