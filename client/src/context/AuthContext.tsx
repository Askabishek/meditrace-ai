import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  apiRequest,
  getStoredLocalToken,
  setApiTokenResolver,
  setStoredLocalToken,
} from '../lib/api';
import {
  getFirebaseClientAuth,
  googleProvider,
  isFirebaseClientConfigured,
} from '../lib/firebase';
import type { AppCapabilities, UserProfile } from '../types/api';

interface AuthContextValue {
  user: UserProfile | null;
  capabilities: AppCapabilities | null;
  loading: boolean;
  firebaseClientReady: boolean;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  updateUserProfile: (
    patch: Partial<Pick<UserProfile, 'displayName' | 'dateOfBirth' | 'bloodType' | 'emergencyContact'>>
  ) => Promise<void>;
  refreshCapabilities: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [capabilities, setCapabilities] = useState<AppCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const firebaseClientReady = isFirebaseClientConfigured();

  const refreshCapabilities = useCallback(async () => {
    try {
      const res = await apiRequest<{ capabilities: AppCapabilities }>('/config/status');
      setCapabilities(res.capabilities);
    } catch {
      // Ignore transient config errors
    }
  }, []);

  useEffect(() => {
    void refreshCapabilities();

    const fbAuth = getFirebaseClientAuth();
    if (fbAuth) {
      setApiTokenResolver(async () => {
        const current = fbAuth.currentUser;
        return current ? current.getIdToken() : null;
      });

      const unsub = onAuthStateChanged(fbAuth, async (fbUser) => {
        if (!fbUser) {
          setUser(null);
          setLoading(false);
          return;
        }
        try {
          const res = await apiRequest<{
            profile: UserProfile;
            capabilities: AppCapabilities;
          }>('/auth/session', { method: 'POST' });
          setUser(res.profile);
          setCapabilities(res.capabilities);
        } catch (err) {
          console.error('Failed to sync Firebase session:', err);
          setUser(null);
        } finally {
          setLoading(false);
        }
      });

      return () => unsub();
    }

    // Local Dev Mode session restore
    setApiTokenResolver(async () => getStoredLocalToken());

    const token = getStoredLocalToken();
    if (!token) {
      setLoading(false);
      return;
    }

    apiRequest<{ profile: UserProfile; capabilities: AppCapabilities }>('/auth/me')
      .then((res) => {
        setUser(res.profile);
        setCapabilities(res.capabilities);
      })
      .catch(() => {
        setStoredLocalToken(null);
        setUser(null);
      })
      .finally(() => {
        setLoading(false);
      });
  }, [refreshCapabilities]);

  const loginWithEmail = async (email: string, password: string) => {
    const fbAuth = getFirebaseClientAuth();
    if (fbAuth) {
      const cred = await signInWithEmailAndPassword(fbAuth, email, password);
      const token = await cred.user.getIdToken();
      setApiTokenResolver(async () => token);
      const res = await apiRequest<{ profile: UserProfile; capabilities: AppCapabilities }>(
        '/auth/session',
        { method: 'POST' }
      );
      setUser(res.profile);
      setCapabilities(res.capabilities);
      return;
    }

    const res = await apiRequest<{
      token: string;
      profile: UserProfile;
      capabilities: AppCapabilities;
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setStoredLocalToken(res.token);
    setUser(res.profile);
    setCapabilities(res.capabilities);
  };

  const registerWithEmail = async (
    email: string,
    password: string,
    displayName: string
  ) => {
    const fbAuth = getFirebaseClientAuth();
    if (fbAuth) {
      const cred = await createUserWithEmailAndPassword(fbAuth, email, password);
      await updateProfile(cred.user, { displayName });
      const token = await cred.user.getIdToken(true);
      setApiTokenResolver(async () => token);
      const res = await apiRequest<{ profile: UserProfile; capabilities: AppCapabilities }>(
        '/auth/session',
        { method: 'POST' }
      );
      setUser(res.profile);
      setCapabilities(res.capabilities);
      return;
    }

    const res = await apiRequest<{
      token: string;
      profile: UserProfile;
      capabilities: AppCapabilities;
    }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, displayName }),
    });
    setStoredLocalToken(res.token);
    setUser(res.profile);
    setCapabilities(res.capabilities);
  };

  const loginWithGoogle = async () => {
    const fbAuth = getFirebaseClientAuth();
    if (!fbAuth) {
      throw new Error(
        'Google Sign-In requires Firebase Web SDK keys (VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID) in .env. Use Email/Password registration in Local Dev Mode or configure Firebase.'
      );
    }
    const cred = await signInWithPopup(fbAuth, googleProvider);
    const token = await cred.user.getIdToken();
    setApiTokenResolver(async () => token);
    const res = await apiRequest<{ profile: UserProfile; capabilities: AppCapabilities }>(
      '/auth/session',
      { method: 'POST' }
    );
    setUser(res.profile);
    setCapabilities(res.capabilities);
  };

  const logout = async () => {
    const fbAuth = getFirebaseClientAuth();
    if (fbAuth) {
      await signOut(fbAuth);
    }
    setStoredLocalToken(null);
    setUser(null);
  };

  const updateUserProfile = async (
    patch: Partial<Pick<UserProfile, 'displayName' | 'dateOfBirth' | 'bloodType' | 'emergencyContact'>>
  ) => {
    const res = await apiRequest<{ profile: UserProfile }>('/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    setUser(res.profile);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        capabilities,
        loading,
        firebaseClientReady,
        loginWithEmail,
        registerWithEmail,
        loginWithGoogle,
        logout,
        updateUserProfile,
        refreshCapabilities,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
