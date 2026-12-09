import { useEffect } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom'

import ChatWidget from './components/ChatWidget'
import ProtectedRoute from './components/ProtectedRoute'
import PublicOnlyRoute from './components/PublicOnlyRoute'
import Shell from './layout/Shell'
import AboutPage from './pages/AboutPage'
import FlightsPage from './pages/FlightsPage'
import ForgotPasswordPage from './pages/ForgotPasswordPage'
import HolidaysPage from './pages/HolidaysPage'
import HomePage from './pages/HomePage'
import LoginPage from './pages/LoginPage'
import MyTripsPage from './pages/MyTripsPage'
import OffersPage from './pages/OffersPage'
import PersonalInfoPage from './pages/PersonalInfoPage'
import PlanPage from './pages/PlanPage'
import ResetPasswordPage from './pages/ResetPasswordPage'
import SignupPage from './pages/SignupPage'
import StaysPage from './pages/StaysPage'
import SupportPage from './pages/SupportPage'
import TripDetailsPage from './pages/TripDetailsPage'

function LegacyRunRedirect() {
  const { runId } = useParams<{ runId: string }>()
  return <Navigate to={runId ? `/trips/${runId}` : '/my-trips'} replace />
}

function ScrollToTop() {
  const { pathname } = useLocation()

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return null
}

function ShellLayout() {
  return (
    <Shell>
      <Outlet />
    </Shell>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route element={<ShellLayout />}>
          <Route path="/flights" element={<FlightsPage />} />
          <Route path="/stays" element={<StaysPage />} />
          <Route path="/holidays" element={<HolidaysPage />} />
          <Route path="/offers" element={<OffersPage />} />
          <Route path="/plan" element={<PlanPage />} />
          <Route
            path="/my-trips"
            element={
              <ProtectedRoute>
                <MyTripsPage />
              </ProtectedRoute>
            }
          />
          <Route path="/support" element={<SupportPage />} />
          <Route
            path="/trips/:runId"
            element={
              <ProtectedRoute>
                <TripDetailsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/runs/:runId"
            element={
              <ProtectedRoute>
                <LegacyRunRedirect />
              </ProtectedRoute>
            }
          />
          <Route
            path="/personal-info"
            element={
              <ProtectedRoute>
                <PersonalInfoPage />
              </ProtectedRoute>
            }
          />
          <Route path="/about" element={<AboutPage />} />
          <Route
            path="/login"
            element={
              <PublicOnlyRoute>
                <LoginPage />
              </PublicOnlyRoute>
            }
          />
          <Route
            path="/signup"
            element={
              <PublicOnlyRoute>
                <SignupPage />
              </PublicOnlyRoute>
            }
          />
          <Route
            path="/forgot-password"
            element={
              <PublicOnlyRoute>
                <ForgotPasswordPage />
              </PublicOnlyRoute>
            }
          />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route
            path="*"
            element={
              <div className="theme-surface-strong grid gap-2 rounded-3xl border p-6">
                <div className="display text-2xl font-bold text-[color:var(--page-text)]">Page not found</div>
                <div className="text-sm text-[color:var(--body-muted)]">Try Home, Flights, or Stays from the top navigation.</div>
              </div>
            }
          />
        </Route>
      </Routes>
      <ChatWidget />
    </BrowserRouter>
  )
}
