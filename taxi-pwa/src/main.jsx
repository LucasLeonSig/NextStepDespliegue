import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import 'aws-amplify/auth/enable-oauth-listener';
import './auth/amplifyConfig.js';
import './index.css';
import App from './App.jsx';
import { UserProvider } from './context/UserContext.jsx';
import { TripRealtimeProvider } from './context/TripRealtimeContext.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <UserProvider>
        <TripRealtimeProvider>
          <App />
        </TripRealtimeProvider>
      </UserProvider>
    </BrowserRouter>
  </StrictMode>,
);
