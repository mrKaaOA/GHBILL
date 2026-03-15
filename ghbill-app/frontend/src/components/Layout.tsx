import { Link, useNavigate } from "react-router-dom";
import { useMe, useLogout } from "../hooks/useAuth";
import CopyAddress from "./CopyAddress";

export default function Layout({ children }: { children: React.ReactNode }) {
  const { data: me } = useMe();
  const logout = useLogout();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout.mutateAsync();
    navigate("/login");
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white border-b border-gray-200 px-6 py-3 flex items-center justify-between">
        <Link to="/" className="text-xl font-semibold text-gray-900">
          GHBill
        </Link>
        <div className="flex items-center gap-4">
          {me ? (
            <>
              <Link to="/dashboard" className="text-sm text-gray-600 hover:text-gray-900">
                Dashboard
              </Link>
              {me.isAdmin && (
                <Link to="/admin" className="text-sm text-gray-600 hover:text-gray-900">
                  Admin
                </Link>
              )}
              <CopyAddress address={me.address} truncate />
              <button
                onClick={handleLogout}
                className="text-sm text-red-500 hover:text-red-700"
              >
                Logout
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="text-sm text-gray-600 hover:text-gray-900">
                Login
              </Link>
              <Link
                to="/register"
                className="text-sm bg-green-600 text-white px-3 py-1.5 rounded-md hover:bg-green-700"
              >
                Register
              </Link>
            </>
          )}
        </div>
      </nav>
      <main className="max-w-5xl mx-auto px-4 py-8">{children}</main>
    </div>
  );
}
