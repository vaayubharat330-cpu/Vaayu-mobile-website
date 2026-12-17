import React from 'react';
import { LangSwitch } from './LangSwitch.jsx';

export function TopBar({ onLogo, onBusiness, businessBusy, showSwitch = true, children }) {
      return (
        <header className="v2-top" data-testid="top-bar">
          <div className="v2-top-in">
            <button type="button" className="v2-logo" onClick={onLogo} aria-label="Vaayu home" data-testid="top-bar-logo">
              <img className="full" src="/brand/logo.png" alt="Vaayu Fleet Services" />
              <img className="mono" src="/brand/monogram.png" alt="Vaayu" />
            </button>
            {showSwitch && (
              <div className="v2-switch" role="tablist" data-testid="mode-switch">
                <button type="button" role="tab" aria-selected="true" className="on" data-testid="mode-customer"><i className="fa-regular fa-user"></i>Customer</button>
                <button type="button" role="tab" aria-selected="false" disabled={businessBusy} onClick={onBusiness || (() => { window.location.href = '/for-business'; })} data-testid="mode-business"><i className="fa-solid fa-briefcase"></i>{businessBusy ? 'Opening…' : 'Business'}</button>
              </div>
            )}
            <LangSwitch />
            <div className="v2-top-actions">{children}</div>
          </div>
        </header>
      );
    }
