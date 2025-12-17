import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import api from "../api/axios";

export default function UserPaymentSuccess() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const sessionId = searchParams.get("session_id");
  const { user, login } = useAuth();
  const [paymentType, setPaymentType] = useState("signup"); // 'signup' or 'renewal'

  useEffect(() => {
    const isRenewal = searchParams.get("renewal") === "true";
    setPaymentType(isRenewal ? "renewal" : "signup");

    if (user && user.role === "user") {
      // User is logged in - renewal payment
      // Redirect to user dashboard after 3 seconds
      const timer = setTimeout(() => {
        navigate("/home", { replace: true });
      }, 3000);
      return () => clearTimeout(timer);
    } else {
      // Signup payment - redirect to login
      const timer = setTimeout(() => {
        navigate("/login", { replace: true });
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [navigate, user, searchParams]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-green-50 to-blue-50 px-4">
      <div className="max-w-md w-full bg-white rounded-3xl shadow-2xl p-8 text-center">
        <div className="flex justify-center mb-4">
          <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center">
            <CheckCircle2 className="w-10 h-10 text-green-600" />
          </div>
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-3">
          Payment Successful 🎉
        </h1>
        {paymentType === "signup" ? (
          <>
            <p className="text-gray-600 mb-2">
              Thank you! Your subscription is now active.
            </p>
            <p className="text-gray-600 mb-6">
              You can now log in using the username and password you used during
              signup.
            </p>
          </>
        ) : (
          <>
            <p className="text-gray-600 mb-2">
              Thank you! Your subscription has been renewed successfully.
            </p>
            <p className="text-gray-600 mb-6">
              Redirecting you to your dashboard...
            </p>
          </>
        )}
        {sessionId && (
          <p className="text-xs text-gray-400 mb-4">
            Reference ID: <span className="font-mono break-all">{sessionId}</span>
          </p>
        )}
        <p className="text-sm text-gray-500">
          {paymentType === "signup"
            ? "Redirecting you to the login page in a few seconds..."
            : "Redirecting you to your dashboard..."}
        </p>
        <button
          onClick={() =>
            paymentType === "signup"
              ? navigate("/login", { replace: true })
              : navigate("/home", { replace: true })
          }
          className="mt-6 w-full bg-green-600 hover:bg-green-700 text-white font-semibold py-2 rounded-lg transition"
        >
          {paymentType === "signup" ? "Go to Login now" : "Go to Dashboard now"}
        </button>
      </div>
    </div>
  );
}

