import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { User, Mail, Lock, Building2, Users, ArrowLeft } from "lucide-react";
import api from "../api/axios";
import { useAuth } from "../context/AuthContext";
import Register from "./Register"; // Import team registration component

export default function RegisterUnified() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");

  // If token exists, show team registration form (coach's link)
  if (token) {
    return <Register />;
  }

  const [step, setStep] = useState(1); // 1: Select type, 2: User form, 3: Coach form
  const [userType, setUserType] = useState(null); // 'user' or 'coach'

  // User form data
  const [userFormData, setUserFormData] = useState({
    username: "",
    email: "",
    password: "",
    confirmPassword: "",
  });

  // Coach form data
  const [coachFormData, setCoachFormData] = useState({
    username: "",
    email: "",
    password: "",
    confirmPassword: "",
    organizationName: "",
    accountType: "individual",
  });

  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  // Handle user type selection
  const handleTypeSelection = (type) => {
    setUserType(type);
    setStep(type === 'user' ? 2 : 3);
    setMessage("");
  };

  // Handle user form submission
  const handleUserSubmit = async (e) => {
    e.preventDefault();
    setMessage("");

    if (userFormData.password !== userFormData.confirmPassword) {
      setMessage("❌ Passwords do not match!");
      return;
    }

    if (userFormData.password.length < 6) {
      setMessage("❌ Password must be at least 6 characters long!");
      return;
    }

    setLoading(true);

    try {
      const payload = {
        username: userFormData.username.trim(),
        email: userFormData.email.trim() || undefined,
        password: userFormData.password,
      };

      const res = await api.post("/auth/register/user", payload);

      if (res.data.success) {
        // Check if payment is required (for free users - $20/month subscription)
        if (res.data.requiresPayment && res.data.checkoutUrl) {
          setMessage("✅ Account created. Redirecting to secure payment...");
          // Redirect to Stripe checkout
          window.location.href = res.data.checkoutUrl;
          return;
        }

        // If no payment required (shouldn't happen for free users, but handle it)
        setMessage("✅ " + res.data.message);

        if (res.data.accessToken && res.data.refreshToken && res.data.user) {
          login(res.data.user, res.data.accessToken, res.data.refreshToken);
          setTimeout(() => {
            navigate("/home");
          }, 1500);
        }
      }
    } catch (err) {
      setMessage("❌ " + (err.response?.data?.message || "User registration failed"));
    } finally {
      setLoading(false);
    }
  };

  // Handle coach form submission
  const handleCoachSubmit = async (e) => {
    e.preventDefault();
    setMessage("");

    if (coachFormData.password !== coachFormData.confirmPassword) {
      setMessage("❌ Passwords do not match!");
      return;
    }

    if (coachFormData.password.length < 6) {
      setMessage("❌ Password must be at least 6 characters long!");
      return;
    }

    setLoading(true);

    try {
      const payload = {
        username: coachFormData.username.trim(),
        email: coachFormData.email.trim(),
        password: coachFormData.password,
        organizationName: coachFormData.organizationName.trim(),
        accountType: coachFormData.accountType,
      };

      const res = await api.post("/auth/register/coach", payload);

      if (res.data.success && res.data.checkoutUrl) {
        setMessage("✅ Redirecting to secure payment...");
        window.location.href = res.data.checkoutUrl;
      } else {
        setMessage("❌ Unexpected response from server");
      }
    } catch (err) {
      setMessage("❌ " + (err.response?.data?.message || "Coach registration failed"));
    } finally {
      setLoading(false);
    }
  };

  // Step 1: Select user type
  if (step === 1) {
    return (
      <div className="flex items-center justify-center bg-gray-100 px-4 py-10 min-h-screen">
        <div className="w-full max-w-4xl bg-white shadow-2xl rounded-3xl overflow-hidden">
          <div className="grid md:grid-cols-2">
            {/* Left side - Image */}
            <div className="relative hidden md:block">
              <img
                src="https://img.freepik.com/free-vector/gradient-softball-background_23-2150742153.jpg?semt=ais_hybrid&w=740&q=80"
                alt="Baseball"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-black/30" />
              <div className="absolute bottom-8 left-6 right-6 text-white">
                <p className="text-sm uppercase tracking-widest mb-2">Welcome</p>
                <h2 className="text-3xl font-bold mb-3">Join Baseball Training Platform</h2>
                <p className="text-sm text-gray-100">
                  Choose your account type to get started
                </p>
              </div>
            </div>

            {/* Right side - Selection */}
            <div className="p-10 flex flex-col justify-center">
              <div className="w-full max-w-md mx-auto">
                <h2 className="text-3xl font-bold text-gray-900 mb-2 text-center">
                  Create Account
                </h2>
                <p className="text-gray-600 mb-8 text-center">
                  Select how you want to use the platform
                </p>

                <div className="space-y-4">
                  {/* User Option */}
                  <button
                    onClick={() => handleTypeSelection('user')}
                    className="w-full p-6 border-2 border-gray-200 rounded-xl hover:border-green-500 hover:bg-green-50 transition-all text-left group"
                  >
                    <div className="flex items-start gap-4">
                      <div className="w-12 h-12 rounded-lg bg-blue-100 group-hover:bg-blue-200 flex items-center justify-center transition">
                        <User className="w-6 h-6 text-blue-600" />
                      </div>
                      <div className="flex-1">
                        <h3 className="font-bold text-gray-900 mb-1">Player Account</h3>
                        <p className="text-sm text-gray-600 mb-2">
                          Free account to play and practice defensive positioning
                        </p>
                        <div className="flex items-center gap-4 text-xs text-gray-500">
                          <span>✓ $20/month</span>
                          <span>✓ Play games</span>
                          <span>✓ Full access</span>
                        </div>
                      </div>
                    </div>
                  </button>

                  {/* Coach Option */}
                  <button
                    onClick={() => handleTypeSelection('coach')}
                    className="w-full p-6 border-2 border-gray-200 rounded-xl hover:border-green-500 hover:bg-green-50 transition-all text-left group"
                  >
                    <div className="flex items-start gap-4">
                      <div className="w-12 h-12 rounded-lg bg-green-100 group-hover:bg-green-200 flex items-center justify-center transition">
                        <Users className="w-6 h-6 text-green-600" />
                      </div>
                      <div className="flex-1">
                        <h3 className="font-bold text-gray-900 mb-1">Coach Account</h3>
                        <p className="text-sm text-gray-600 mb-2">
                          Create teams, manage players, and track their progress
                        </p>
                        <div className="flex items-center gap-4 text-xs text-gray-500">
                          <span>✓ $299/month</span>
                          <span>✓ Create teams</span>
                          <span>✓ Track players</span>
                        </div>
                      </div>
                    </div>
                  </button>
                </div>

                <p className="mt-6 text-center text-gray-600">
                  Already have an account?{" "}
                  <a
                    href="/login"
                    className="text-green-600 font-semibold hover:underline"
                  >
                    Login here
                  </a>
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Step 2: User Registration Form
  if (step === 2) {
    return (
      <div className="flex items-center justify-center bg-gray-100 px-4 py-10 min-h-screen">
        <div className="w-full max-w-6xl bg-white shadow-2xl rounded-3xl overflow-hidden grid md:grid-cols-2">
          {/* Left side */}
          <div className="relative hidden md:block">
            <img
              src="https://img.freepik.com/free-vector/gradient-softball-background_23-2150742153.jpg?semt=ais_hybrid&w=740&q=80"
              alt="Baseball"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-black/30" />
            <div className="absolute bottom-8 left-6 right-6 text-white">
              <p className="text-sm uppercase tracking-widest mb-2">Player Platform</p>
              <h2 className="text-3xl font-bold mb-3">Start playing for free</h2>
              <p className="text-sm text-gray-100">
                Practice defensive positioning and improve your skills
              </p>
            </div>
          </div>

          {/* Right side - Form */}
          <div className="p-8 md:p-10 flex flex-col justify-center">
            <div className="max-w-md mx-auto w-full">
              <button
                onClick={() => setStep(1)}
                className="flex items-center gap-2 text-gray-600 hover:text-gray-900 mb-4"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>

              <h2 className="text-3xl font-bold text-gray-900 mb-2">Player Signup</h2>
              <p className="text-gray-600 mb-6">
                Create your account. Subscription: $20/month.
              </p>

              <form onSubmit={handleUserSubmit} className="space-y-5">
                <div className="flex items-center border rounded-lg px-3 border-gray-300">
                  <User className="text-gray-400" size={20} />
                  <input
                    type="text"
                    name="username"
                    value={userFormData.username}
                    onChange={(e) => setUserFormData({ ...userFormData, username: e.target.value })}
                    placeholder="Username"
                    className="w-full px-3 py-2 focus:outline-none"
                    required
                  />
                </div>

                <div className="flex items-center border rounded-lg px-3 border-gray-300">
                  <Mail className="text-gray-400" size={20} />
                  <input
                    type="email"
                    name="email"
                    value={userFormData.email}
                    onChange={(e) => setUserFormData({ ...userFormData, email: e.target.value })}
                    placeholder="Email Address (optional)"
                    className="w-full px-3 py-2 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="flex items-center border rounded-lg px-3 border-gray-300">
                    <Lock className="text-gray-400" size={20} />
                    <input
                      type="password"
                      name="password"
                      value={userFormData.password}
                      onChange={(e) => setUserFormData({ ...userFormData, password: e.target.value })}
                      placeholder="Password (min 6 characters)"
                      className="w-full px-3 py-2 focus:outline-none"
                      required
                      minLength={6}
                    />
                  </div>
                  <div className="flex items-center border rounded-lg px-3 border-gray-300">
                    <Lock className="text-gray-400" size={20} />
                    <input
                      type="password"
                      name="confirmPassword"
                      value={userFormData.confirmPassword}
                      onChange={(e) => setUserFormData({ ...userFormData, confirmPassword: e.target.value })}
                      placeholder="Confirm Password"
                      className="w-full px-3 py-2 focus:outline-none"
                      required
                      minLength={6}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-3 rounded-lg transition-all"
                >
                  {loading ? "Creating Account..." : "Create Account & Subscribe"}
                </button>
              </form>

              {message && (
                <p className="mt-4 text-center text-sm font-medium text-red-600">
                  {message}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Step 3: Coach Registration Form
  if (step === 3) {
    return (
      <div className="flex items-center justify-center bg-gray-100 px-4 py-10 min-h-screen">
        <div className="w-full max-w-6xl bg-white shadow-2xl rounded-3xl overflow-hidden grid md:grid-cols-2">
          {/* Left side */}
          <div className="relative hidden md:block">
            <img
              src="https://img.freepik.com/free-vector/gradient-softball-background_23-2150742153.jpg?semt=ais_hybrid&w=740&q=80"
              alt="Baseball"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-black/30" />
            <div className="absolute bottom-8 left-6 right-6 text-white">
              <p className="text-sm uppercase tracking-widest mb-2">Coach Platform</p>
              <h2 className="text-3xl font-bold mb-3">Build and manage teams</h2>
              <p className="text-sm text-gray-100">
                Create teams, invite players, and track progress
              </p>
            </div>
          </div>

          {/* Right side - Form */}
          <div className="p-8 md:p-10 flex flex-col justify-center">
            <div className="max-w-md mx-auto w-full">
              <button
                onClick={() => setStep(1)}
                className="flex items-center gap-2 text-gray-600 hover:text-gray-900 mb-4"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>

              <h2 className="text-3xl font-bold text-gray-900 mb-2">Coach Signup</h2>
              <p className="text-gray-600 mb-6">
                Create your coach account to set up teams and manage players.
              </p>

              <form onSubmit={handleCoachSubmit} className="space-y-5">
                <div className="flex items-center border rounded-lg px-3 border-gray-300">
                  <User className="text-gray-400" size={20} />
                  <input
                    type="text"
                    name="username"
                    value={coachFormData.username}
                    onChange={(e) => setCoachFormData({ ...coachFormData, username: e.target.value })}
                    placeholder="Coach Username"
                    className="w-full px-3 py-2 focus:outline-none"
                    required
                  />
                </div>

                <div className="flex items-center border rounded-lg px-3 border-gray-300">
                  <Mail className="text-gray-400" size={20} />
                  <input
                    type="email"
                    name="email"
                    value={coachFormData.email}
                    onChange={(e) => setCoachFormData({ ...coachFormData, email: e.target.value })}
                    placeholder="Coach Email Address"
                    className="w-full px-3 py-2 focus:outline-none"
                    required
                  />
                </div>

                <div className="flex items-center border rounded-lg px-3 border-gray-300">
                  <Building2 className="text-gray-400" size={20} />
                  <input
                    type="text"
                    name="organizationName"
                    value={coachFormData.organizationName}
                    onChange={(e) => setCoachFormData({ ...coachFormData, organizationName: e.target.value })}
                    placeholder="Organization / Team Name (optional)"
                    className="w-full px-3 py-2 focus:outline-none"
                  />
                </div>

                <div className="border rounded-lg px-4 py-3 border-gray-300">
                  <p className="text-sm font-medium text-gray-700 mb-2 flex items-center gap-2">
                    <Users size={16} className="text-gray-500" />
                    Account Type
                  </p>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => setCoachFormData({ ...coachFormData, accountType: "individual" })}
                      className={`flex-1 px-3 py-2 rounded-lg border text-sm ${
                        coachFormData.accountType === "individual"
                          ? "bg-green-600 text-white border-green-600"
                          : "bg-gray-50 text-gray-700 border-gray-300"
                      }`}
                    >
                      Individual Team
                    </button>
                    <button
                      type="button"
                      onClick={() => setCoachFormData({ ...coachFormData, accountType: "organization" })}
                      className={`flex-1 px-3 py-2 rounded-lg border text-sm ${
                        coachFormData.accountType === "organization"
                          ? "bg-green-600 text-white border-green-600"
                          : "bg-gray-50 text-gray-700 border-gray-300"
                      }`}
                    >
                      Organization
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="flex items-center border rounded-lg px-3 border-gray-300">
                    <Lock className="text-gray-400" size={20} />
                    <input
                      type="password"
                      name="password"
                      value={coachFormData.password}
                      onChange={(e) => setCoachFormData({ ...coachFormData, password: e.target.value })}
                      placeholder="Password (min 6 characters)"
                      className="w-full px-3 py-2 focus:outline-none"
                      required
                      minLength={6}
                    />
                  </div>
                  <div className="flex items-center border rounded-lg px-3 border-gray-300">
                    <Lock className="text-gray-400" size={20} />
                    <input
                      type="password"
                      name="confirmPassword"
                      value={coachFormData.confirmPassword}
                      onChange={(e) => setCoachFormData({ ...coachFormData, confirmPassword: e.target.value })}
                      placeholder="Confirm Password"
                      className="w-full px-3 py-2 focus:outline-none"
                      required
                      minLength={6}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-3 rounded-lg transition-all"
                >
                  {loading ? "Creating Coach Account..." : "Create Coach Account"}
                </button>
              </form>

              {message && (
                <p className="mt-4 text-center text-sm font-medium text-red-600">
                  {message}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }
}

