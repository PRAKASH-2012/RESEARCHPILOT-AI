import { Component } from "react";
import { Route, Routes } from "react-router-dom";
import { useAuth } from "./context/AuthContext";
import Layout from "./components/Layout";
import LoadingAnimation from "./components/LoadingAnimation";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Workspace from "./pages/Workspace";
import Library from "./pages/Library";
import Analysis from "./pages/Analysis";
import Insights from "./pages/Insights";
import Reports from "./pages/Reports";
import Schedule from "./pages/Schedule";
import Settings from "./pages/Settings";
import NotFound from "./pages/NotFound";

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center p-6">
          <div className="glass-strong max-w-lg p-8 text-center">
            <p className="eyebrow">Interface error</p>
            <h1 className="mt-2 font-display text-xl font-semibold text-white">Something broke in the UI</h1>
            <p className="mt-3 text-sm leading-6 text-white/45">{String(this.state.error.message || this.state.error)}</p>
            <button type="button" onClick={() => window.location.reload()} className="btn-gold mt-6">
              Reload application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ProtectedApp() {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingAnimation label="Restoring session" full />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Login />;
  }

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/workspace" element={<Workspace />} />
        <Route path="/library" element={<Library />} />
        <Route path="/analysis" element={<Analysis />} />
        <Route path="/insights" element={<Insights />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/schedule" element={<Schedule />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/login" element={<Dashboard />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Layout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ProtectedApp />
    </ErrorBoundary>
  );
}
