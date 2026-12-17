import React from 'react';


export function PPToggle({ value, onChange, disabled }) {
      return (
        <button type="button" disabled={disabled} onClick={() => onChange(!value)}
          className={`relative w-12 h-6 rounded-full transition disabled:opacity-60 ${value ? 'bg-emerald-500' : 'bg-slate-700'}`}>
          <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${value ? 'left-6' : 'left-0.5'}`}></span>
        </button>
      );
    }
