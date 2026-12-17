import React from 'react';
import ReactDOM from 'react-dom/client';
import '../../lib/vendor.js';
import '../../styles/tailwind.css';
import './page.css';
import '../../styles/brand.css';
import '../../lib/delivery-proof.js';
import './core.jsx';
import { AdminApp } from './components/AdminApp.jsx';

ReactDOM.createRoot(document.getElementById('admin-root')).render(<AdminApp />);
