import React, { useState } from 'react';
import {
  BookOpen,
  Lock,
  Mail,
  ShieldCheck,
  ArrowRight,
  AlertCircle,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useApp } from '../context/AppContext';

export function SignInPage() {
  const { loginWithSupabase, isLoading } = useApp();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg('Please enter both your email and password.');
      return;
    }

    setIsSubmitting(true);
    const result = await loginWithSupabase(email, password);
    setIsSubmitting(false);

    if (!result.success) {
      setErrorMsg(result.error || 'Invalid credentials or user not found.');
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f6f3] flex flex-col justify-center items-center px-4 py-12 antialiased">
      <div className="w-full max-w-md">
        {/* Header Branding */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-xl bg-gradient-to-br from-[#163e2c] to-[#235d42] text-[#f7f9f7] mb-4 shadow-md">
            <BookOpen size={26} />
          </div>
          <span className="font-mono-fig text-[11px] uppercase tracking-widest text-[#163e2c] font-bold block mb-1">
            JNTUGV College of Engineering
          </span>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#111815] tracking-tight">
            Hostel Mess Ledger
          </h1>
          <p className="text-xs sm:text-sm text-[#55605b] mt-1.5 max-w-xs mx-auto">
            Ingredient register, daily stock accounting &amp; expenditure tracking
          </p>
        </div>

        {/* Main Sign In Card */}
        <div className="bg-white border border-[#e4e1d8] border-t-4 border-t-[#163e2c] rounded-2xl shadow-[0_14px_40px_rgba(17,24,21,0.07)] overflow-hidden">
          <div className="p-6 sm:p-8">
            <div className="mb-6 pb-3.5 border-b border-[#ece9e1]">
              <h2 className="font-serif text-lg font-bold text-[#111815]">
                Sign In to Mess Ledger
              </h2>
              <p className="text-xs text-[#55605b] mt-0.5">
                Enter your authorized credentials to access stock and register logs.
              </p>
            </div>

            {/* Error Message */}
            {errorMsg && (
              <div className="mb-5 p-3 rounded-lg bg-[#faeaea] border border-[#f0c2c2] text-[#942426] text-xs flex items-start gap-2 animate-in fade-in">
                <AlertCircle size={16} className="shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleSignIn} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#55605b]">
                    <Mail size={15} />
                  </div>
                  <input
                    id="signin-email-input"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@college.edu"
                    required
                    autoFocus
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-[#fcfcfb] border border-[#d6d3c9] rounded-lg focus:outline-none focus:bg-white focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-all"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-[#111815]">
                    Password
                  </label>
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#55605b]">
                    <Lock size={15} />
                  </div>
                  <input
                    id="signin-password-input"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    className="w-full pl-10 pr-10 py-2.5 text-sm bg-[#fcfcfb] border border-[#d6d3c9] rounded-lg focus:outline-none focus:bg-white focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-[#55605b] hover:text-[#111815] cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <button
                id="signin-submit-btn"
                type="submit"
                disabled={isSubmitting || isLoading}
                className="w-full mt-2 py-2.5 px-4 bg-[#163e2c] hover:bg-[#0f2c1f] text-white text-sm font-semibold rounded-lg shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {isSubmitting ? (
                  <span>Signing in...</span>
                ) : (
                  <>
                    <span>Sign In to Register</span>
                    <ArrowRight size={15} />
                  </>
                )}
              </button>
            </form>

            <div className="mt-6 pt-4 border-t border-[#ece9e1] text-center">
              <p className="text-[11.5px] text-[#55605b]">
                Don't have an account? Contact the <span className="font-semibold text-[#111815]">System Administrator</span> to request authorized access.
              </p>
            </div>
          </div>
        </div>

        {/* Security & Access Information */}
        <div className="mt-6 text-center text-xs text-[#55605b] flex items-center justify-center gap-1.5">
          <ShieldCheck size={14} className="text-[#163e2c]" />
          <span>Role-Based Access Control • Managed by Administration</span>
        </div>
      </div>
    </div>
  );
}
