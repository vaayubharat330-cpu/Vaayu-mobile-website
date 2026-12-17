import React from 'react';
import ReactDOM from 'react-dom/client';
import '../../lib/vendor.js';
import '../../styles/tailwind.css';
import './page.css';
import '../../styles/brand.css';
import '../../styles/brand-v2.css';
import '../../lib/delivery-proof.js';
import './core.jsx';
import { EnterprisePortalApp } from './components/EnterprisePortalApp.jsx';

ReactDOM.createRoot(document.getElementById('merchant-root')).render(<EnterprisePortalApp />);
