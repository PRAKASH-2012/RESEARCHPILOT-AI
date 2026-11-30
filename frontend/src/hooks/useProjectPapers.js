import { useCallback, useEffect, useState } from "react";
import api, { getApiError } from "../services/api";

export function useProjectPapers(projectId, { limit = 100 } = {}) {
  const [papers, setPapers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!projectId) {
      setPapers([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get("/papers", { params: { project_id: projectId, limit } });
      setPapers(data.items || []);
    } catch (err) {
      setError(getApiError(err, "Could not load papers for this project."));
      setPapers([]);
    } finally {
      setLoading(false);
    }
  }, [projectId, limit]);

  useEffect(() => {
    load();
  }, [load]);

  return { papers, loading, error, reload: load };
}

export async function fetchBlobUrl(path) {
  const response = await api.get(path, { responseType: "blob" });
  return URL.createObjectURL(new Blob([response.data], { type: response.headers["content-type"] }));
}
