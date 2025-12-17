import { BrowserRouter as Router, Routes, Route, useLocation, Navigate } from "react-router-dom";
import Navbar from "./components/Navbar";
import Login from "./pages/Login";
import Register from "./pages/Register";
import RegisterUnified from "./pages/RegisterUnified";
import UserSignup from "./pages/UserSignup";
import CoachSignup from "./pages/CoachSignup";
import CoachPaymentSuccess from "./pages/CoachPaymentSuccess";
import UserPaymentSuccess from "./pages/UserPaymentSuccess";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import Home from "./pages/Home";
import Ground from "./pages/Ground";
import BrowseSituation from "./pages/BrowseSituation";
import AdminDashboard from "./pages/AdminDashboard";
import CoachDashboard from "./pages/CoachDashboard";
import ProtectedRoute from "./components/ProtectedRoute";
import RoleBasedRoute from "./components/RoleBasedRoute";
import RoleBasedRedirect from "./components/RoleBasedRedirect";
import GuestRoute from "./components/GuestRoute";
import { AuthProvider } from "./context/AuthContext";
import { SocketProvider } from "./context/SocketContext";

function AppWrapper() {
  const location = useLocation();

  // login, player-register, register, user-signup, coach-signup, forgot-password, reset-password aur payment-success par navbar hide
  const hideNavbar = ["/login", "/register", "/user-signup", "/coach-signup", "/forgot-password", "/reset-password", "/coach-payment-success", "/user-payment-success"].includes(location.pathname);

  return (
    <>
      {!hideNavbar && <Navbar />}
      <Routes>
        {/* Guest only routes */}
        <Route
          path="/login"
          element={
            <GuestRoute>
              <Login />
            </GuestRoute>
          }
        />
        <Route
          path="/register"
          element={
            <GuestRoute>
              <RegisterUnified />
            </GuestRoute>
          }
        />

        {/* Keep old routes for backward compatibility */}
        <Route
          path="/user-signup"
          element={
            <GuestRoute>
              <UserSignup />
            </GuestRoute>
          }
        />

        <Route
          path="/coach-signup"
          element={
            <GuestRoute>
              <CoachSignup />
            </GuestRoute>
          }
        />

        <Route
          path="/coach-payment-success"
          element={<CoachPaymentSuccess />}
        />

        <Route
          path="/user-payment-success"
          element={<UserPaymentSuccess />}
        />

        <Route
          path="/forgot-password"
          element={
            <GuestRoute>
              <ForgotPassword />
            </GuestRoute>
          }
        />

        <Route
          path="/reset-password"
          element={
            <GuestRoute>
              <ResetPassword />
            </GuestRoute>
          }
        />

        {/* Protected routes */}
        <Route
          path="/home"
          element={
            <ProtectedRoute>
              <Home />
            </ProtectedRoute>
          }
        />
        <Route
          path="/ground"
          element={
            <ProtectedRoute>
              <Ground />
            </ProtectedRoute>
          }
        />
        <Route
          path="/browse"
          element={
            <ProtectedRoute>
              <BrowseSituation />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <RoleBasedRoute allowedRoles={['admin']} fallbackRoute="/">
              <AdminDashboard />
            </RoleBasedRoute>
          }
        />
        <Route
          path="/coach"
          element={
            <RoleBasedRoute allowedRoles={['coach']} fallbackRoute="/">
              <CoachDashboard />
            </RoleBasedRoute>
          }
        />

        {/* Root route - redirects to appropriate dashboard based on role */}
        <Route
          path="/"
          element={<RoleBasedRedirect />}
        />

        {/* Default route - only for truly unknown routes */}
        <Route
          path="*"
          element={<Navigate to="/home" replace />}
        />
      </Routes>
    </>
  );
}

function App() {
  return (
    <AuthProvider>
      <SocketProvider>
        <Router>
          <AppWrapper />
        </Router>
      </SocketProvider>
    </AuthProvider>
  );
}

export default App;
