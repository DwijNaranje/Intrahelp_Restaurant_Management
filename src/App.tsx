import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { DineStoreProvider } from './context/DineStoreContext';
import { ToastContainer } from './components/ToastContainer';
import { LandingPage } from './pages/LandingPage';
import { RestaurantMenuPage } from './pages/RestaurantMenuPage';
import { OrderTrackingPage } from './pages/OrderTrackingPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { KitchenDisplayPage } from './pages/KitchenDisplayPage';
import { CounterPosPage } from './pages/CounterPosPage';

const ScrollToTop: React.FC = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);
  return null;
};

export default function App() {
  return (
    <DineStoreProvider>
      <BrowserRouter>
        <ScrollToTop />
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/r/spice-garden" element={<RestaurantMenuPage />} />
          <Route path="/r/*" element={<Navigate to="/r/spice-garden" replace />} />
          <Route path="/track" element={<OrderTrackingPage />} />
          <Route path="/track/:orderId" element={<OrderTrackingPage />} />
          <Route path="/kitchen" element={<KitchenDisplayPage />} />
          <Route path="/counter" element={<CounterPosPage />} />
          <Route path="/admin" element={<AdminDashboardPage initialAuthMode="signin" />} />
          <Route path="/admin/login" element={<AdminDashboardPage initialAuthMode="signin" />} />
          <Route path="/admin/signup" element={<AdminDashboardPage initialAuthMode="signup" />} />
          <Route
            path="/admin/reset-password"
            element={<AdminDashboardPage initialAuthMode="reset" />}
          />
          <Route path="/admin/*" element={<Navigate to="/admin" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <ToastContainer />
      </BrowserRouter>
    </DineStoreProvider>
  );
}
