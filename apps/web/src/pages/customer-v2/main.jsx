import React from 'react';
import ReactDOM from 'react-dom/client';
import '../../lib/vendor.js';
import '../../styles/tailwind.css';
import './page.css';
import '../../styles/brand.css';
import '../../styles/brand-v2.css';
import '../../lib/delivery-proof.js';
import './core.jsx';
import { container } from './core.jsx';
import { CustomerApp } from './components/CustomerApp.jsx';

if (window.ReactDOM && typeof ReactDOM.createRoot === 'function') {
      const root = ReactDOM.createRoot(container);
      root.render(<CustomerApp />);
    } else if (window.ReactDOM && typeof ReactDOM.render === 'function') {
      ReactDOM.render(<CustomerApp />, container);
    }
