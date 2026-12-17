import React from 'react';
import ReactDOM from 'react-dom/client';
import '../../lib/vendor.js';
import '../../styles/tailwind.css';
import './page.css';
import '../../styles/brand.css';
import '../../styles/brand-v2.css';
import './core.jsx';
import { PublicTrackApp } from './components/PublicTrackApp.jsx';

ReactDOM.createRoot(document.getElementById('public-track-root')).render(<PublicTrackApp />);
