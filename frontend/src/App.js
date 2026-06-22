import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import toast from 'react-hot-toast';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import ErrorBoundary from './components/common/ErrorBoundary';
import CookieBanner from './components/common/CookieBanner';

// Layout (always loaded — small, needed immediately)
import Navbar from './components/layout/Navbar';
import Footer from './components/layout/Footer';

// Lazy-loaded pages
const Home             = lazy(() => import('./components/pages/Home'));
const LiveMatches      = lazy(() => import('./components/pages/LiveMatches'));
const MatchDetail      = lazy(() => import('./components/pages/MatchDetail'));
const Leagues          = lazy(() => import('./components/pages/Leagues'));
const LeagueDetail     = lazy(() => import('./components/pages/LeagueDetail'));
const TeamDetail       = lazy(() => import('./components/pages/TeamDetail'));
const PlayerDetail     = lazy(() => import('./components/pages/PlayerDetail'));
const Standings        = lazy(() => import('./components/pages/Standings'));
const Login            = lazy(() => import('./components/pages/Login'));
const Register         = lazy(() => import('./components/pages/Register'));
const ForgotPassword   = lazy(() => import('./components/pages/ForgotPassword'));
const ResetPassword    = lazy(() => import('./components/pages/ResetPassword'));
const Profile          = lazy(() => import('./components/pages/Profile'));
const Favorites        = lazy(() => import('./components/pages/Favorites'));
const Notifications    = lazy(() => import('./components/pages/Notifications'));
const PlayerComparison = lazy(() => import('./components/pages/PlayerComparison'));
const ManagerDashboard = lazy(() => import('./components/pages/ManagerDashboard'));
const PredictionAccuracy = lazy(() => import('./components/pages/PredictionAccuracy'));
const AIPerformance    = lazy(() => import('./components/pages/AIPerformance'));
const Pricing          = lazy(() => import('./components/pages/Pricing'));
const News             = lazy(() => import('./components/pages/News'));
const H2HHistory       = lazy(() => import('./components/pages/H2HHistory'));
const PowerRankings    = lazy(() => import('./components/pages/PowerRankings'));
const TopScorers       = lazy(() => import('./components/pages/TopScorers'));
const PredictionsBoard = lazy(() => import('./components/pages/PredictionsBoard'));
const MatchCalendar    = lazy(() => import('./components/pages/MatchCalendar'));
const Onboarding       = lazy(() => import('./components/pages/Onboarding'));
const TermsOfService   = lazy(() => import('./components/pages/TermsOfService'));
const PrivacyPolicy    = lazy(() => import('./components/pages/PrivacyPolicy'));
const NotFound         = lazy(() => import('./components/pages/NotFound'));

// Admin
const AdminDashboard   = lazy(() => import('./components/admin/AdminDashboard'));
const AdminUsers       = lazy(() => import('./components/admin/AdminUsers'));
const AdminAIMetrics   = lazy(() => import('./components/admin/AdminAIMetrics'));

// Page-level loading fallback
function PageLoader() {
  return (
    <div style={{
      minHeight: '60vh', display: 'flex', alignItems: 'center',
      justifyContent: 'center', color: '#475569', fontSize: '0.9rem', gap: 12,
    }}>
      <div style={{
        width: 22, height: 22, border: '3px solid #334155',
        borderTopColor: '#2563eb', borderRadius: '50%',
        animation: 'spin 0.8s linear infinite',
      }} />
      Loading…
    </div>
  );
}

function ProtectedRoute({ children, adminOnly = false }) {
  const { isAuthenticated, isAdmin, loading } = useAuth();
  if (loading) return <PageLoader />;
  if (!isAuthenticated) return <Navigate to="/login" />;
  if (adminOnly && !isAdmin) return <Navigate to="/" />;
  return children;
}

// Listens for backend 403 "upgrade required" responses and routes the user to pricing.
function UpgradeListener() {
  const navigate = useNavigate();
  useEffect(() => {
    let last = 0;
    const handler = (e) => {
      const now = Date.now();
      if (now - last < 3000) return; // debounce duplicate gate hits
      last = now;
      toast.error(e.detail?.upgrade_message || 'Upgrade your plan to use this feature.');
      navigate('/pricing');
    };
    window.addEventListener('plan:upgrade-required', handler);
    return () => window.removeEventListener('plan:upgrade-required', handler);
  }, [navigate]);
  return null;
}

function AppRoutes() {
  return (
    <div className="app">
      <UpgradeListener />
      <Navbar />
      <main className="main-content">
        <ErrorBoundary>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              {/* Public */}
              <Route path="/"                      element={<Home />} />
              <Route path="/live"                  element={<LiveMatches />} />
              <Route path="/calendar"              element={<MatchCalendar />} />
              <Route path="/match/:id"             element={<MatchDetail />} />
              <Route path="/leagues"               element={<Leagues />} />
              <Route path="/league/:id"            element={<LeagueDetail />} />
              <Route path="/team/:id"              element={<TeamDetail />} />
              <Route path="/player/:id"            element={<PlayerDetail />} />
              <Route path="/standings/:leagueId"   element={<Standings />} />
              <Route path="/login"                 element={<Login />} />
              <Route path="/register"              element={<Register />} />
              <Route path="/forgot-password"       element={<ForgotPassword />} />
              <Route path="/reset-password"        element={<ResetPassword />} />
              <Route path="/terms"                 element={<TermsOfService />} />
              <Route path="/privacy"               element={<PrivacyPolicy />} />

              {/* Tools */}
              <Route path="/compare"                       element={<PlayerComparison />} />
              <Route path="/accuracy"                      element={<PredictionAccuracy />} />
              <Route path="/ai-performance"                element={<AIPerformance />} />
              <Route path="/pricing"                       element={<Pricing />} />
              <Route path="/news"                          element={<News />} />
              <Route path="/h2h/:team1/:team2"             element={<H2HHistory />} />
              <Route path="/power-rankings"                element={<PowerRankings />} />
              <Route path="/power-rankings/:leagueId"      element={<PowerRankings />} />
              <Route path="/scorers"                       element={<TopScorers />} />
              <Route path="/predictions-board"             element={<PredictionsBoard />} />

              {/* Protected */}
              <Route path="/profile"       element={<ProtectedRoute><Profile /></ProtectedRoute>} />
              <Route path="/favorites"     element={<ProtectedRoute><Favorites /></ProtectedRoute>} />
              <Route path="/notifications" element={<ProtectedRoute><Notifications /></ProtectedRoute>} />
              <Route path="/manager"       element={<ProtectedRoute><ManagerDashboard /></ProtectedRoute>} />
              <Route path="/onboarding"    element={<ProtectedRoute><Onboarding /></ProtectedRoute>} />

              {/* Admin */}
              <Route path="/admin"             element={<ProtectedRoute adminOnly><AdminDashboard /></ProtectedRoute>} />
              <Route path="/admin/users"       element={<ProtectedRoute adminOnly><AdminUsers /></ProtectedRoute>} />
              <Route path="/admin/ai-metrics"  element={<ProtectedRoute adminOnly><AdminAIMetrics /></ProtectedRoute>} />

              {/* 404 */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>
      <Footer />
    </div>
  );
}

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Router>
          <AppRoutes />
          <Toaster position="top-right" toastOptions={{ style: { background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' } }} />
          <CookieBanner />
        </Router>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
