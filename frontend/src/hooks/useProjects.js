import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import api, { getApiError } from "../services/api";

export default function useProjects(paramKey = "project", autoSelect = true) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState(searchParams.get(paramKey) || "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get("/research", { params: { limit: 100 } });
      const items = data.items || [];
      setProjects(items);
      setProjectId((current) => {
        if (current && items.some((item) => item.id === current)) return current;
        return autoSelect ? items[0]?.id || "" : current;
      });
    } catch (err) {
      setError(getApiError(err, "Could not load research projects."));
    } finally {
      setLoading(false);
    }
  }, [autoSelect]);

  useEffect(() => {
    load();
  }, [load]);

  const chooseProject = useCallback(
    (value) => {
      setProjectId(value);
      const next = new URLSearchParams(searchParams);
      if (value) next.set(paramKey, value);
      else next.delete(paramKey);
      setSearchParams(next, { replace: true });
    },
    [paramKey, searchParams, setSearchParams],
  );

  return { projects, projectId, chooseProject, loading, error, reload: load };
}
