import axios from "axios";
import { clearAuth, getToken } from "./auth";

const baseURL = import.meta.env.VITE_API_URL || "/api";

const api = axios.create({
  baseURL,
  timeout: 180000,
  headers: { Accept: "application/json" },
});

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = error.config?.url || "";
    if (error.response?.status === 401 && !url.includes("/auth/login") && !url.includes("/auth/demo")) {
      clearAuth();
      window.dispatchEvent(new Event("rp:unauthorized"));
    }
    return Promise.reject(error);
  },
);

export function getApiError(error, fallback = "Something went wrong. Please try again.") {
  if (!error) return fallback;
  if (error.code === "ECONNABORTED") {
    return "The request timed out. The backend may still be working — refresh in a moment.";
  }
  if (!error.response) {
    return "Cannot reach the ResearchPilot backend. Make sure FastAPI is running on http://localhost:8000.";
  }
  const detail = error.response.data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => item?.msg || item?.message || String(item))
      .filter(Boolean)
      .join(" · ");
  }
  if (error.response.data?.message) return error.response.data.message;
  if (error.response.status === 401) return "Your session expired. Please sign in again.";
  if (error.response.status === 403) return "You do not have access to this resource.";
  if (error.response.status === 404) return "The requested resource was not found.";
  if (error.response.status >= 500) return "The server hit an error. Check the backend logs for details.";
  return fallback;
}

export async function downloadFile(path, filename) {
  const response = await api.get(path, { responseType: "blob" });
  const blob = new Blob([response.data], { type: response.headers["content-type"] || "application/octet-stream" });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 1500);
  return response;
}

export default api;
