import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Activity } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 text-slate-700 gap-3">
        <div className="w-11 h-11 rounded-xl bg-[#0B1F3A] text-teal-400 flex items-center justify-center shadow-sm">
          <Activity className="w-6 h-6 animate-pulse" />
        </div>
        <p className="text-sm font-medium text-slate-600">Securing your MediTrace session...</p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <>{children}</>;
}
