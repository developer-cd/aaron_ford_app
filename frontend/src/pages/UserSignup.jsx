import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { User, Mail, Lock } from "lucide-react";
import api from "../api/axios";
import { useAuth } from "../context/AuthContext";

export default function UserSignup() {
  const navigate = useNavigate();
  const { login } = useAuth();

  const [formData, setFormData] = useState({
    username: "",
    email: "",
    password: "",
    confirmPassword: "",
  });

  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage("");

    if (formData.password !== formData.confirmPassword) {
      setMessage("❌ Passwords do not match!");
      return;
    }

    if (formData.password.length < 6) {
      setMessage("❌ Password must be at least 6 characters long!");
      return;
    }

    setLoading(true);

    try {
      const payload = {
        username: formData.username.trim(),
        email: formData.email.trim() || undefined, // Email is optional
        password: formData.password,
      };

      const res = await api.post("/auth/register/user", payload);

      if (res.data.success) {
        setMessage("✅ " + res.data.message);

        // Auto-login the user
        if (res.data.accessToken && res.data.refreshToken && res.data.user) {
          login(res.data.user, res.data.accessToken, res.data.refreshToken);

          setTimeout(() => {
            navigate("/home");
          }, 1500);
        } else {
          setTimeout(() => {
            navigate("/login");
          }, 1500);
        }
      } else {
        setMessage("❌ " + (res.data.message || "Registration failed"));
      }
    } catch (err) {
      setMessage(
        "❌ " + (err.response?.data?.message || "User registration failed")
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex items-center justify-center bg-gray-100 px-4 py-10 min-h-screen">
      <div className="w-full max-w-6xl bg-white shadow-2xl rounded-3xl overflow-hidden grid md:grid-cols-2">
        {/* Left side - Image / Info */}
        <div className="relative hidden md:block">
          <img
            src="https://img.freepik.com/free-vector/gradient-softball-background_23-2150742153.jpg?semt=ais_hybrid&w=740&q=80"
            alt="Baseball"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-black/30" />
          <div className="absolute bottom-8 left-6 right-6 text-white">
            <p className="text-sm uppercase tracking-widest mb-2">
              Player Platform
            </p>
            <h2 className="text-3xl font-bold mb-3">
              Start playing and improving your defensive skills
            </h2>
            <p className="text-sm text-gray-100">
              Practice defensive positioning, learn from scenarios, and track
              your progress—all for free.
            </p>
          </div>
          <div className="absolute top-6 left-6 flex items-center gap-2 text-white">
            <div className="w-10 h-10 bg-white/20 rounded-lg flex items-center justify-center">
              ⚾
            </div>
            <div>
              <h2 className="font-bold">FieldIQ Players</h2>
              <p className="text-xs">Free Player Registration</p>
            </div>
          </div>
        </div>

        {/* Right side - Form */}
        <div className="p-8 md:p-10 flex flex-col justify-center">
          <div className="max-w-md mx-auto w-full">
            <h2 className="text-3xl font-bold text-gray-900 mb-2 text-center">
              Player Signup
            </h2>
            <p className="text-gray-600 mb-6 text-center">
              Create your free account and start playing the game. No payment required.
            </p>

            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Username */}
              <div className="flex items-center border rounded-lg px-3 border-gray-300">
                <User className="text-gray-400" size={20} />
                <input
                  type="text"
                  name="username"
                  value={formData.username}
                  onChange={handleChange}
                  placeholder="Username"
                  className="w-full px-3 py-2 focus:outline-none"
                  required
                />
              </div>

              {/* Email (Optional) */}
              <div className="flex items-center border rounded-lg px-3 border-gray-300">
                <Mail className="text-gray-400" size={20} />
                <input
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleChange}
                  placeholder="Email Address (optional)"
                  className="w-full px-3 py-2 focus:outline-none"
                />
              </div>

              {/* Password & Confirm */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex items-center border rounded-lg px-3 border-gray-300">
                  <Lock className="text-gray-400" size={20} />
                  <input
                    type="password"
                    name="password"
                    value={formData.password}
                    onChange={handleChange}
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
                    value={formData.confirmPassword}
                    onChange={handleChange}
                    placeholder="Confirm Password"
                    className="w-full px-3 py-2 focus:outline-none"
                    required
                    minLength={6}
                  />
                </div>
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={loading}
                className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-3 rounded-lg transition-all"
              >
                {loading ? "Creating Account..." : "Create Free Account"}
              </button>
            </form>

            {message && (
              <p className="mt-4 text-center text-sm font-medium text-red-600">
                {message}
              </p>
            )}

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
  );
}


